import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { collectSources, checkOne, checkSources, formatReport, waybackSnapshot, isDead, sourceGate, USER_AGENT } from './lib/check-sources.mjs';
import { createPublicFetch } from './lib/public-fetch.mjs';

const response = (status, body = '') => new Response(body, { status });
const abort = () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
const entry = (url, source = 'fixture') => ({ url, sources: [source] });
// Transport tests that are not about robots.txt: a gate that lets every page through (robots.txt itself is tested further down).
const allowAll = { check: async () => ({ allowed: true }), beforeHop: async () => {} };
const isRobots = (url) => String(url).endsWith('/robots.txt');

const streamResponse = ({ status = 200, headers = {}, chunks = [], end = true } = {}) => {
  const response = new PassThrough();
  response.statusCode = status;
  response.headers = headers;
  queueMicrotask(() => {
    for (const chunk of chunks) response.write(chunk);
    if (end) response.end();
  });
  return response;
};

test('collectSources: provider docs and external docs/sources links are collected once, internal links ignored', () => {
  const providers = [
    { slug: 'alpha', docs_url: 'https://alpha.example/docs.' },
    { slug: 'beta', docs_url: 'https://alpha.example/docs.' },
    { slug: 'none', docs_url: null },
  ];
  const md = '[lead](https://source.example/list) and <https://auto.example/a>, plus https://bare.example/b. Internal [docs](api.md) stay out.';
  assert.deepEqual(collectSources(providers, md), [
    { url: 'https://alpha.example/docs', sources: ['data/providers.json:alpha', 'data/providers.json:beta'] },
    { url: 'https://source.example/list', sources: ['docs/sources.md'] },
    { url: 'https://auto.example/a', sources: ['docs/sources.md'] },
    { url: 'https://bare.example/b', sources: ['docs/sources.md'] },
  ]);
});

// Dropping any of these evidence fields must leave a missing URL in the sweep.
for (const [field, evidence, sourcePath] of [
  ['free_limits', { source: 'https://limits.example/free' }, 'free_limits.source'],
  ['data_policy', { source: 'https://privacy.example/free' }, 'data_policy.source'],
  ['no_expiry', { source: 'https://terms.example/credit' }, 'no_expiry.source'],
  ['model_tier_source', { url: 'https://ratings.example/snapshot' }, 'model_tier_source.url'],
]) {
  test(`collectSources: includes ${sourcePath} with its field attribution`, () => {
    const providers = [{
      slug: 'alpha',
      docs_url: 'https://alpha.example/docs',
      openai_base_url: 'https://api.alpha.example/v1',
      [field]: evidence,
    }];
    assert.deepEqual(collectSources(providers, ''), [
      entry('https://alpha.example/docs', 'data/providers.json:alpha'),
      entry(evidence.source ?? evidence.url, `data/providers.json:alpha.${sourcePath}`),
    ]);
  });
}

test('collectSources: shared evidence is checked once and keeps every field and provider attribution', () => {
  const providers = [
    {
      slug: 'alpha', docs_url: 'https://shared.example/terms',
      free_limits: { source: 'https://shared.example/terms' },
      data_policy: { source: 'https://shared.example/terms' },
      no_expiry: { source: 'https://shared.example/terms' },
      model_tier_source: { url: 'https://shared.example/terms' },
    },
    { slug: 'beta', docs_url: '', data_policy: { source: 'https://shared.example/terms' } },
    { slug: 'empty', docs_url: null, free_limits: null, data_policy: null, no_expiry: null, model_tier_source: null },
  ];
  const md = '[terms](https://shared.example/terms) and <https://shared.example/terms>';
  assert.deepEqual(collectSources(providers, md), [{
    url: 'https://shared.example/terms',
    sources: [
      'data/providers.json:alpha',
      'data/providers.json:alpha.free_limits.source',
      'data/providers.json:alpha.data_policy.source',
      'data/providers.json:alpha.no_expiry.source',
      'data/providers.json:alpha.model_tier_source.url',
      'data/providers.json:beta.data_policy.source',
      'docs/sources.md',
    ],
  }]);
});

test('checkSources: a dead expiry evidence link reaches the report even when docs_url is live', async () => {
  const entries = collectSources([{
    slug: 'trial',
    docs_url: 'https://trial.example/docs',
    no_expiry: { source: 'https://trial.example/terms' },
  }], '');
  const results = await checkSources(entries, {
    fetchImpl: async (url) => {
      if (url === 'https://trial.example/docs') return response(200);
      if (url === 'https://trial.example/terms') return response(404);
      return response(200, '{"archived_snapshots":{}}');
    },
    sleepImpl: async () => {},
  });
  assert.deepEqual(results.filter((r) => !r.ok).map((r) => [r.url, r.status]), [
    ['https://trial.example/terms', 404],
  ]);
  assert.match(formatReport(results), /HTTP 404 \| data\/providers\.json:trial\.no_expiry\.source \| https:\/\/trial\.example\/terms/);
});

test('checkSources: a live link uses one bounded request with the descriptive User-Agent and no Wayback call', async () => {
  const calls = [];
  const results = await checkSources([entry('https://live.example')], {
    fetchImpl: async (url, options) => { calls.push([url, options.method, options.headers['User-Agent']]); return response(200); },
    sleepImpl: async () => {},
  });
  assert.deepEqual(results.map((r) => [r.url, r.ok, r.status]), [['https://live.example', true, 200]]);
  assert.deepEqual(calls, [['https://live.example/robots.txt', undefined, USER_AGENT], ['https://live.example', undefined, USER_AGENT]], 'robots.txt first, with the same user-agent');
  assert.match(formatReport(results), /no dead or unreachable sources/);
});

test('checkSources: a 404 is dead after one source request, and Wayback is asked once', async () => {
  const calls = [];
  const results = await checkSources([entry('https://dead.example', 'data/providers.json:dead')], {
    fetchImpl: async (url, options) => {
      calls.push([url, options.method]);
      if (url === 'https://dead.example') return response(404);
      return response(200, '{"archived_snapshots":{}}');
    },
    sleepImpl: async () => {},
  });
  assert.equal(results[0].ok, false);
  assert.equal(results[0].error, 'HTTP 404');
  assert.equal(results[0].wayback, null);
  assert.deepEqual(calls.filter(([url]) => !isRobots(url)), [
    ['https://dead.example', undefined],
    ['https://archive.org/wayback/available?url=https%3A%2F%2Fdead.example', undefined],
  ]);
  assert.match(formatReport(results), /\| HTTP 404 \| data\/providers\.json:dead \| https:\/\/dead\.example \| - \|/);
});

test('checkSources: a timeout is reported as unreachable before Wayback is checked', async () => {
  const calls = [];
  const results = await checkSources([entry('https://slow.example')], {
    fetchImpl: async (url, options) => {
      calls.push([url, options.method]);
      if (url === 'https://slow.example') abort();
      return response(200, '{"archived_snapshots":{}}');
    },
    sleepImpl: async () => {},
  });
  assert.equal(results[0].ok, false);
  assert.equal(results[0].error, 'timeout');
  assert.deepEqual(calls.filter(([url]) => !isRobots(url)).map(([, method]) => method), [undefined, undefined]);
  assert.match(formatReport(results), /\| timeout \|/);
});

test('checkSources: a 404 with an available Wayback snapshot prints the snapshot', async () => {
  const snapshot = 'https://web.archive.org/web/20261001000000/https://dead.example';
  const results = await checkSources([entry('https://dead.example')], {
    fetchImpl: async (url) => url === 'https://dead.example'
      ? response(404)
      : response(200, JSON.stringify({ archived_snapshots: { closest: { available: true, url: snapshot } } })),
    sleepImpl: async () => {},
  });
  assert.equal(results[0].wayback, snapshot);
  assert.match(formatReport(results), new RegExp(snapshot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('checkSources: every network request after the first is paced', async () => {
  const calls = [];
  const sleeps = [];
  const results = await checkSources([entry('https://one.example'), entry('https://two.example')], {
    fetchImpl: async (url, options) => {
      calls.push([url, options.method]);
      return response(200);
    },
    sleepImpl: async (ms) => { sleeps.push(ms); },
  });
  assert.deepEqual(results.map((r) => [r.ok, r.status]), [[true, 200], [true, 200]]);
  assert.deepEqual(calls, [
    ['https://one.example/robots.txt', undefined],
    ['https://one.example', undefined],
    ['https://two.example/robots.txt', undefined],
    ['https://two.example', undefined],
  ]);
  assert.deepEqual(sleeps, [500, 500, 500], 'one 500 ms gap before each request after the first, robots.txt included');
});

test('checkOne uses one bounded GET and cancels the response body it does not inspect', async () => {
  let options;
  let cancelled = false;
  const result = await checkOne('https://docs.example.com', {
    timeoutMs: 1234,
    maxBytes: 17,
    robots: allowAll,
    fetchImpl: async (_url, received) => {
      options = received;
      return {
        ok: true,
        status: 200,
        body: { cancel: async () => { cancelled = true; } },
      };
    },
  });

  assert.deepEqual(result, { url: 'https://docs.example.com', ok: true, status: 200 });
  assert.equal(options.timeoutMs, 1234);
  assert.equal(options.maxBytes, 17);
  assert.equal(options.method, undefined);
  assert.equal(options.redirect, undefined);
  assert.equal(cancelled, true);
});

test('the default checker rejects a private target without consulting native fetch', async () => {
  const originalFetch = globalThis.fetch;
  let nativeFetchCalled = false;
  globalThis.fetch = async () => {
    nativeFetchCalled = true;
    throw new Error('native fetch must not be used');
  };
  try {
    const result = await checkOne('https://127.0.0.1/admin');
    assert.equal(result.ok, false);
    assert.match(result.error, /non-public IP address/);
    assert.equal(nativeFetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('redirect DNS is revalidated by the checker transport before the second socket', async () => {
  const hosts = [];
  const requestImpl = (url, options, callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => {
      options.lookup(url.hostname, {}, (error) => {
        if (error) { request.emit('error', error); return; }
        callback(streamResponse({
          status: 302,
          headers: { location: 'https://redirect.example/internal' },
          end: false,
        }));
      });
    });
    request.destroy = (error) => { if (error) queueMicrotask(() => request.emit('error', error)); };
    return request;
  };
  const fetchImpl = createPublicFetch({
    requestImpl,
    resolver: (hostname, _options, callback) => {
      hosts.push(hostname);
      callback(null, [{ address: hostname === 'redirect.example' ? '10.0.0.7' : '93.184.216.34', family: 4 }]);
    },
    agent: {},
  });

  const result = await checkOne('https://docs.example.com/start', { fetchImpl, robots: allowAll });
  assert.equal(result.ok, false);
  assert.match(result.error, /DNS resolved redirect\.example to non-public address 10\.0\.0\.7/);
  assert.deepEqual(hosts, ['docs.example.com', 'redirect.example']);
});

test('Wayback parsing stops at its byte cap and cancels the oversized body', async () => {
  let cancelled = false;
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('1234'));
        controller.enqueue(new TextEncoder().encode('56'));
      },
      cancel() { cancelled = true; },
    }),
  });

  assert.equal(await waybackSnapshot('https://dead.example', { fetchImpl, maxBytes: 5 }), null);
  assert.equal(cancelled, true);
});

test('external cancellation stops the source sweep instead of continuing to Wayback', async () => {
  const controller = new AbortController();
  let requests = 0;
  const fetchImpl = async (_url, { signal }) => {
    requests++;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      controller.abort(new DOMException('stop sweep', 'AbortError'));
    });
  };

  await assert.rejects(
    checkSources([entry('https://one.example'), entry('https://two.example')], {
      fetchImpl,
      signal: controller.signal,
      sleepImpl: async () => {},
    }),
    (error) => error?.name === 'AbortError'
  );
  assert.equal(requests, 1);
});

test('checkOne: a 2xx answer that is too large or compressed is reachable, a 4xx one is not', async () => {
  const failWith = (name, status) => async () => { const e = new Error(name); e.name = name; e.status = status; throw e; };
  for (const name of ['ResponseTooLargeError', 'UnsupportedContentEncodingError']) {
    assert.deepEqual(await checkOne('https://docs.example.com/big', { fetchImpl: failWith(name, 200), robots: allowAll }), { url: 'https://docs.example.com/big', ok: true, status: 200 });
    const bad = await checkOne('https://docs.example.com/big', { fetchImpl: failWith(name, 404), robots: allowAll });
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 404);
  }
  const noStatus = await checkOne('https://docs.example.com/big', { fetchImpl: failWith('ResponseTooLargeError', undefined), robots: allowAll });
  assert.equal(noStatus.ok, false, 'without a status the answer is not proven reachable');
});

// ---- robots.txt: strict by default, RFC 9309 only when the command line asks for it ----
const sweep = async (robots, robotsMode) => {
  const calls = [];
  const results = await checkSources([entry('https://guarded.example/docs', 'data/providers.json:g')], {
    fetchImpl: async (url) => {
      calls.push(url);
      if (url === 'https://guarded.example/robots.txt') return new Response(robots.body ?? '', { status: robots.status ?? 200, headers: { 'content-type': robots.contentType ?? 'text/plain' } });
      if (url === 'https://guarded.example/docs') return response(200);
      return response(200, '{"archived_snapshots":{}}');
    },
    sleepImpl: async () => {},
    ...(robotsMode ? { robotsMode } : {}),
  });
  return { results, calls };
};

test('checkSources: a source robots.txt does not let it request is person_only, not a broken link, and Wayback is not asked', async () => {
  for (const robots of [{ status: 401 }, { status: 403 }, { status: 429 }, { contentType: 'text/html', body: '<html></html>' }, { body: 'User-agent: claudebot\nDisallow: /\n' }, { body: 'User-agent: *\nContent-Signal: ai-input=no\n' }]) {
    const { results, calls } = await sweep(robots);
    assert.equal(results[0].status, 'person_only', JSON.stringify(robots));
    assert.equal(results[0].ok, false);
    assert.equal(typeof results[0].detail, 'string');
    assert.equal(isDead(results[0]), false);
    assert.equal(results[0].wayback, undefined, 'the Wayback Machine is not asked');
    assert.deepEqual(calls, ['https://guarded.example/robots.txt'], 'the page itself is not requested');
    const report = formatReport(results);
    assert.match(report, /no dead or unreachable sources found/);
    assert.match(report, /\| person_only \| data\/providers\.json:g \| https:\/\/guarded\.example\/docs \| robots\.txt/);
  }
});

test('checkSources: strict with no option; --robots=rfc9309 reads a 403, a 429 or an HTML robots.txt as no rules', async () => {
  for (const robots of [{ status: 403 }, { status: 429 }, { contentType: 'text/html', body: '<html></html>' }, { body: 'User-agent: claudebot\nDisallow: /\n' }]) {
    assert.equal((await sweep(robots)).results[0].status, 'person_only', `strict by default: ${JSON.stringify(robots)}`);
    const lenient = await sweep(robots, 'rfc9309');
    assert.deepEqual([lenient.results[0].ok, lenient.results[0].status], [true, 200], `rfc9309: ${JSON.stringify(robots)}`);
    assert.deepEqual(lenient.calls, ['https://guarded.example/robots.txt', 'https://guarded.example/docs']);
  }
  const own = await sweep({ body: 'User-agent: *\nAllow: /\n\nUser-agent: free-llm-api-hub-source-check\nDisallow: /docs\n' }, 'rfc9309');
  assert.equal(own.results[0].detail, 'robots.txt disallows this path for free-llm-api-hub-source-check');
});

// robots.txt that does not answer or answers 5xx: the page is not requested, and the source is unreachable (dead), with the Wayback question.
const timeoutError = () => new DOMException('documentation request exceeded 15000ms deadline', 'TimeoutError');
const UNREAD = [
  [{ status: 500 }, 'robots.txt answered HTTP 500'],
  [{ status: 503 }, 'robots.txt answered HTTP 503'],
  [timeoutError(), 'robots.txt could not be read (timeout)'],
  [new Error('getaddrinfo ENOTFOUND guarded.example'), 'robots.txt could not be read (getaddrinfo ENOTFOUND guarded.example)'],
];
const unreadSweep = async (robots, robotsMode, { redirect = false } = {}) => {
  const calls = [];
  const answer = (r) => { if (r instanceof Error) throw r; return new Response('', { status: r.status }); };
  const results = await checkSources([entry('https://guarded.example/docs', 'data/providers.json:g')], {
    fetchImpl: async (url, options = {}) => {
      calls.push(url);
      if (redirect) {
        if (url === 'https://guarded.example/robots.txt') return response(404);
        if (url === 'https://moved.example/robots.txt') return answer(robots);
        if (url === 'https://guarded.example/docs') { await options.beforeHop(new URL('https://moved.example/docs')); return response(200); }
      } else if (url === 'https://guarded.example/robots.txt') return answer(robots);
      if (url.startsWith('https://archive.org/')) return response(200, '{"archived_snapshots":{"closest":{"available":true,"status":"200","url":"https://web.archive.org/web/2026/https://guarded.example/docs"}}}');
      throw new Error(`not expected: ${url}`);
    },
    sleepImpl: async () => {},
    ...(robotsMode ? { robotsMode } : {}),
  });
  return { results, calls };
};

test('checkSources: a robots.txt that does not answer or answers 5xx makes the source unreachable, in both modes, with the Wayback question', async () => {
  for (const mode of [undefined, 'rfc9309']) {
    for (const [robots, detail] of UNREAD) {
      for (const redirect of [false, true]) {
        const what = `${mode || 'strict'} ${detail}${redirect ? ' after a redirect' : ''}`;
        const { results, calls } = await unreadSweep(robots, mode, { redirect });
        assert.deepEqual([results[0].ok, results[0].status, results[0].error], [false, 0, detail], what);
        assert.equal(isDead(results[0]), true, `${what}: dead`);
        assert.equal(results[0].wayback, 'https://web.archive.org/web/2026/https://guarded.example/docs', `${what}: the Wayback Machine is asked`);
        const page = redirect ? 'https://moved.example/docs' : 'https://guarded.example/docs';
        assert.deepEqual(calls.filter((c) => c === page), [], `${what}: the page is not requested`);
        const report = formatReport(results);
        assert.match(report, /1 dead or unreachable source/, what);
        assert.doesNotMatch(report, /person_only/, what);
      }
    }
  }
});

test('isDead and checkOne: an unread robots.txt is never taken for a 2xx, a 404 or a person_only source', async () => {
  for (const [robots, detail] of UNREAD) {
    for (const mode of ['strict', 'rfc9309']) {
      const fetchImpl = async (url) => { if (url.endsWith('/robots.txt')) { if (robots instanceof Error) throw robots; return new Response('', { status: robots.status }); } return response(200); };
      const result = await checkOne('https://guarded.example/docs', { fetchImpl, robots: sourceGate({ fetchImpl, mode }) });
      assert.deepEqual(result, { url: 'https://guarded.example/docs', ok: false, status: 0, error: detail }, `${mode} ${detail}`);
      assert.equal(isDead(result), true);
    }
  }
});

test('checkSources: a robots.txt too large or with an unsupported encoding stays person_only; a 5xx with an unsupported encoding does not', async () => {
  const failing = (name, status) => Object.assign(new Error(name), { name, status });
  for (const mode of [undefined, 'rfc9309']) {
    for (const [error, personOnly] of [[failing('ResponseTooLargeError', 200), true], [failing('UnsupportedContentEncodingError', 200), true], [failing('UnsupportedContentEncodingError', 503), false], [failing('ResponseTooLargeError', 500), false]]) {
      const calls = [];
      const results = await checkSources([entry('https://guarded.example/docs')], {
        fetchImpl: async (url) => { calls.push(url); if (url.endsWith('/robots.txt')) throw error; return response(200, '{"archived_snapshots":{}}'); },
        sleepImpl: async () => {},
        ...(mode ? { robotsMode: mode } : {}),
      });
      const what = `${mode || 'strict'} ${error.name} ${error.status}`;
      assert.equal(results[0].status, personOnly ? 'person_only' : 0, what);
      assert.equal(isDead(results[0]), !personOnly, what);
      if (!personOnly) assert.equal(results[0].error, `robots.txt answered HTTP ${error.status}`, what);
      assert.deepEqual(calls.filter((c) => c === 'https://guarded.example/docs'), [], `${what}: the page is not requested`);
    }
  }
});

test('checkSources: one robots.txt request per origin in a sweep', async () => {
  const calls = [];
  await checkSources([entry('https://one.example/a'), entry('https://one.example/b'), entry('https://one.example/c')], {
    fetchImpl: async (url) => { calls.push(url); return response(200); },
    sleepImpl: async () => {},
  });
  assert.deepEqual(calls, ['https://one.example/robots.txt', 'https://one.example/a', 'https://one.example/b', 'https://one.example/c']);
});
