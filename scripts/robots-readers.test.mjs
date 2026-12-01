// robots.txt as the readers of provider pages obey it: the parser (RFC 9309), the two modes, the gate every reader goes through, and
// the option that selects the mode. Fake fetches only: no provider page and no real robots.txt is requested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseRobots, decide, patternMatches, classifyAnswer, verdict, tokenOf, pathOf, VETO_TOKENS, RFC9309, STRICT } from './lib/robots.mjs';
import { createRobotsGate, robotsModeFromArgs, isRobotsBlocked, RobotsBlockedError } from './lib/robots-gate.mjs';
import { createPublicFetch } from './lib/public-fetch.mjs';
import { READ_HEADERS } from './lib/page-text.mjs';
import { USER_AGENT as SOURCE_CHECK_UA } from './lib/check-sources.mjs';
import { USER_AGENT as REVERIFY_UA } from './lib/reverify-fetch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'free-llm-api-hub-quote-reader';
const MODES = [RFC9309, STRICT];

/** The verdict for one robots.txt body (a 2xx text/plain answer) and one path. */
const judge = (body, path, mode, token = TOKEN) => verdict(classifyAnswer({ status: 200, contentType: 'text/plain', body }, mode), { token, mode, path });
const allowed = (body, path, mode, token) => judge(body, path, mode, token).allowed;

test('each reader matches the product name it sends', () => {
  assert.equal(tokenOf(READ_HEADERS['User-Agent']), 'free-llm-api-hub-quote-reader');
  assert.equal(tokenOf(SOURCE_CHECK_UA), 'free-llm-api-hub-source-check');
  assert.equal(REVERIFY_UA, 'free-llm-api-hub-reverify/1.0 (+https://github.com/pacocartones/free-llm-api-hub)');
  assert.equal(tokenOf(REVERIFY_UA), 'free-llm-api-hub-reverify');
  assert.throws(() => tokenOf('(no product)'), /product name/);
  assert.equal(pathOf('https://a.example/x/y?q=1#frag'), '/x/y?q=1');
  assert.equal(pathOf('https://a.example'), '/');
});

test('parser: consecutive user-agent lines share a group, a user-agent after a rule opens the next, comments and unknown lines are ignored', () => {
  const parsed = parseRobots('﻿# comment\nAllow: /before-any-group\nUser-agent: A\nuser-agent: B # two names\nDisallow: /x\nSitemap: https://a.example/s.xml\nCrawl-delay: 5\nnot a record\nUser-agent: C\nAllow: /y\n');
  assert.deepEqual(parsed.groups.map((g) => g.agents), [['a', 'b'], ['c']]);
  assert.deepEqual(parsed.groups[0].rules, [{ allow: false, path: '/x' }]);
  assert.deepEqual(parsed.groups[1].rules, [{ allow: true, path: '/y' }]);
  assert.equal(parsed.looseSignals.length, 0);
});

test('parser: Content-Signal lines stay with their group; one outside any group applies to *', () => {
  const parsed = parseRobots('Content-Signal: ai-input=no\nUser-agent: *\nContent-Signal: search=yes, ai-train=no\nUser-agent: other\nContent-Signal: /docs/ ai-input=no\n');
  assert.deepEqual(parsed.looseSignals, [{ path: null, values: { 'ai-input': 'no' } }]);
  assert.deepEqual(parsed.groups[0].signals, [{ path: null, values: { search: 'yes', 'ai-train': 'no' } }]);
  assert.deepEqual(parsed.groups[1].signals, [{ path: '/docs/', values: { 'ai-input': 'no' } }]);
});

test('matching: the longest rule wins, a tie allows, * and $ patterns, an empty Disallow allows everything', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /docs\nAllow: /docs/free\n').groups[0].rules;
  assert.equal(decide(rules, '/docs/free/tier').allowed, true, 'the longer Allow wins');
  assert.equal(decide(rules, '/docs/paid').allowed, false);
  assert.equal(decide(rules, '/other').allowed, true, 'no matching rule allows');
  const tie = parseRobots('User-agent: *\nDisallow: /page\nAllow: /page\n').groups[0].rules;
  assert.equal(decide(tie, '/page').allowed, true, 'a tie allows');
  assert.equal(decide(parseRobots('User-agent: *\nDisallow:\n').groups[0].rules, '/anything').allowed, true, 'an empty Disallow allows');
  assert.equal(decide(parseRobots('User-agent: *\nDisallow: /\n').groups[0].rules, '/robots.txt').allowed, true, 'robots.txt itself is always allowed');
  assert.equal(patternMatches('/*.pdf$', '/files/terms.pdf'), true);
  assert.equal(patternMatches('/*.pdf$', '/files/terms.pdf?x=1'), false);
  assert.equal(patternMatches('/fish*', '/fish.html'), true);
  assert.equal(patternMatches('/*?plan=', '/pricing?plan=free'), true, 'the query is matched too');
  assert.equal(patternMatches('/caf%c3%a9', '/caf%C3%A9'), true, 'percent-encodings compare in upper case');
  assert.equal(patternMatches('/café', '/caf%C3%A9'), true, 'a raw UTF-8 pattern matches the encoded path');
  const star = parseRobots('User-agent: *\nDisallow: /*/private$\n').groups[0].rules;
  assert.equal(decide(star, '/a/private').allowed, false);
  assert.equal(decide(star, '/a/private/x').allowed, true);
});

test('the group that names the token wins over *; several groups that name it are merged; matching ignores case', () => {
  for (const mode of MODES) {
    assert.equal(allowed('User-agent: *\nDisallow: /\n\nUser-agent: Free-LLM-API-Hub-Quote-Reader\nAllow: /\n', '/docs', mode), true, mode);
    const own = 'User-agent: *\nAllow: /\n\nUser-agent: free-llm-api-hub-quote-reader\nDisallow: /docs\n';
    assert.deepEqual(judge(own, '/docs', mode), { allowed: false, detail: `robots.txt disallows this path for ${TOKEN}` }, `* allows while the named group disallows (${mode})`);
    const merged = 'User-agent: free-llm-api-hub-quote-reader\nDisallow: /a\n\nUser-agent: other\nDisallow: /\n\nUser-agent: free-llm-api-hub-quote-reader\nDisallow: /b\n';
    assert.equal(allowed(merged, '/a', mode), false); assert.equal(allowed(merged, '/b', mode), false); assert.equal(allowed(merged, '/c', mode), true);
    assert.deepEqual(judge('User-agent: *\nDisallow: /private\n', '/private/x', mode), { allowed: false, detail: 'robots.txt disallows this path for *' }, `a * rule is obeyed (${mode})`);
    assert.equal(allowed('User-agent: googlebot\nDisallow: /\n', '/x', mode), true, 'a group of another crawler does not apply');
  }
});

test('the answer for /robots.txt: the same statuses, an HTML page and no answer, in each mode', () => {
  const at = (answer, mode) => verdict(classifyAnswer(answer, mode), { token: TOKEN, mode, path: '/docs' });
  const expected = {
    // status: [rfc9309 allowed, strict allowed]
    401: [true, false], 403: [true, false], 404: [true, true], 410: [true, true], 429: [true, false], 400: [true, false], 451: [true, false],
    500: [false, false], 503: [false, false], 302: [false, false],
  };
  for (const [status, [rfc, strict]] of Object.entries(expected)) {
    assert.equal(at({ status: Number(status), body: '' }, RFC9309).allowed, rfc, `${status} rfc9309`);
    assert.equal(at({ status: Number(status), body: '' }, STRICT).allowed, strict, `${status} strict`);
  }
  assert.deepEqual(at({ status: 403, body: '' }, STRICT), { allowed: false, detail: 'robots.txt answered HTTP 403' });
  assert.deepEqual(at({ status: 503, body: '' }, RFC9309), { allowed: false, detail: 'robots.txt answered HTTP 503' });
  const html = { status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body>Disallow: /docs</body></html>' };
  assert.equal(at(html, RFC9309).allowed, true, 'an HTML page has no rules in rfc9309 mode');
  assert.deepEqual(at(html, STRICT), { allowed: false, detail: 'robots.txt is an HTML page' });
  assert.deepEqual(at({ ...html, contentType: '' }, STRICT), { allowed: false, detail: 'robots.txt is an HTML page' }, 'recognised by its body too');
  for (const none of [{ error: 'timeout' }, { error: 'ECONNRESET' }, null]) {
    for (const mode of MODES) assert.equal(at(none, mode).allowed, false, `${JSON.stringify(none)} ${mode}`);
  }
  assert.match(at({ error: 'timeout' }, STRICT).detail, /could not be read \(timeout\)/);
  assert.throws(() => classifyAnswer({ status: 200 }, 'lenient'), /unknown robots mode/);
});

test('strict: a group that names each of the six tokens and disallows the path is a veto; rfc9309 ignores it; the * fallback never vetoes', () => {
  assert.deepEqual(VETO_TOKENS, ['claude-user', 'claude-web', 'anthropic-ai', 'claudebot', 'curl', 'python-requests']);
  for (const name of VETO_TOKENS) {
    const body = `User-agent: *\nAllow: /\n\nUser-agent: ${name.toUpperCase()}\nDisallow: /docs\n`;
    assert.deepEqual(judge(body, '/docs/page', STRICT), { allowed: false, detail: `robots.txt has a group that names ${name} and disallows this path` }, name);
    assert.equal(allowed(body, '/docs/page', RFC9309), true, `${name} is not the reader's token`);
    assert.equal(allowed(body, '/other', STRICT), true, `${name}: only the path it disallows`);
  }
  assert.equal(allowed('User-agent: claudebot\nAllow: /\n', '/docs', STRICT), true, 'a named group that allows is no veto');
  assert.equal(allowed('User-agent: *\nDisallow: /\nUser-agent: free-llm-api-hub-quote-reader\nAllow: /\n', '/docs', STRICT), true, 'the * group is not read as the group of claudebot');
});

test('strict: ClaudeBot does not count when a group names claude-user and allows the path', () => {
  const both = 'User-agent: ClaudeBot\nDisallow: /\n\nUser-agent: Claude-User\nAllow: /\n';
  assert.equal(allowed(both, '/docs', STRICT), true);
  const userDisallows = 'User-agent: ClaudeBot\nDisallow: /\n\nUser-agent: Claude-User\nDisallow: /docs\n';
  assert.match(judge(userDisallows, '/docs', STRICT).detail, /names claude-user/);
  assert.equal(allowed(userDisallows, '/blog', STRICT), true, 'claude-user allows /blog, so claudebot does not count there');
  assert.match(judge('User-agent: ClaudeBot\nDisallow: /\n', '/docs', STRICT).detail, /names claudebot/, 'without a claude-user group ClaudeBot counts');
  assert.match(judge('User-agent: ClaudeBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n', '/docs', STRICT).detail, /names claudebot/, 'claude-user through * does not count');
});

test('ai-input=no: a veto in strict mode in the * group, the reader\'s own group, a group of the six names or outside any group; ignored in other groups and in rfc9309', () => {
  const cases = [
    ['User-agent: *\nContent-Signal: search=yes, ai-input=no\nAllow: /\n', true, '*'],
    ['Content-Signal: ai-input=no\nUser-agent: *\nAllow: /\n', true, '*'],
    ['User-agent: free-llm-api-hub-quote-reader\nContent-Signal: ai-input=no\nAllow: /\n', true, TOKEN],
    ['User-agent: claude-user\nContent-Signal: ai-input=no\nAllow: /\n', true, 'claude-user'],
    ['User-agent: python-requests\nContent-Signal: ai-input=no\n', true, 'python-requests'],
    ['User-agent: googlebot\nContent-Signal: ai-input=no\n\nUser-agent: *\nAllow: /\n', false, 'googlebot'],
    ['User-agent: *\nContent-Signal: ai-input=yes, ai-train=no\n', false, 'yes'],
  ];
  for (const [body, vetoed, where] of cases) {
    const v = judge(body, '/docs', STRICT);
    assert.equal(v.allowed, !vetoed, `strict ${where}`);
    if (vetoed) assert.equal(v.detail, `robots.txt Content-Signal says ai-input=no for this path (group of ${where})`);
    assert.equal(allowed(body, '/docs', RFC9309), true, `rfc9309 ${where}`);
  }
  const scoped = 'User-agent: *\nContent-Signal: /private/ ai-input=no\n';
  assert.equal(allowed(scoped, '/private/a', STRICT), false);
  assert.equal(allowed(scoped, '/docs', STRICT), true, 'a signal for another path does not apply');
});

// ---- the gate: one robots.txt per origin and run, the same user-agent, the hook on every redirect hop ----

const textResponse = (status, body = '', contentType = 'text/plain') => new Response(body, { status, headers: { 'content-type': contentType } });

/** A fake fetch: robots.txt bodies by origin, every other URL answers 200 "page". */
function fakeSite(robotsByOrigin) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    const u = new URL(url);
    if (u.pathname === '/robots.txt') {
      const r = robotsByOrigin[u.origin];
      if (r instanceof Error) throw r;
      if (!r) return textResponse(404);
      return textResponse(r.status ?? 200, r.body ?? '', r.contentType ?? 'text/plain');
    }
    return textResponse(200, 'page', 'text/html');
  };
  return { calls, fetchImpl };
}

test('the gate asks for /robots.txt once per origin and run, with the user-agent the reader reads pages with', async () => {
  const site = fakeSite({ 'https://a.example': { body: 'User-agent: *\nDisallow: /private\n' } });
  const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: STRICT, fetchImpl: site.fetchImpl });
  const results = await Promise.all(['https://a.example/one', 'https://a.example/two?x=1', 'https://a.example/private/3'].map((u) => gate.check(u)));
  assert.deepEqual(results.map((r) => r.allowed), [true, true, false]);
  await gate.check('https://a.example/four');
  await gate.check('https://b.example/one');
  const robots = site.calls.filter((c) => c.url.endsWith('/robots.txt'));
  assert.deepEqual(robots.map((c) => c.url), ['https://a.example/robots.txt', 'https://b.example/robots.txt']);
  for (const c of robots) {
    assert.equal(c.options.headers['User-Agent'], READ_HEADERS['User-Agent']);
    assert.equal(c.options.maxBytes, 512 * 1024);
    assert.ok(c.options.timeoutMs > 0);
  }
});

test('the gate: a page that may not be requested is not requested, and says which rule applies', async () => {
  for (const [mode, robots, detail] of [
    [STRICT, { status: 403 }, 'robots.txt answered HTTP 403'],
    [STRICT, { body: 'User-agent: ClaudeBot\nDisallow: /\n' }, 'robots.txt has a group that names claudebot and disallows this path'],
    [RFC9309, { status: 503 }, 'robots.txt answered HTTP 503'],
    [RFC9309, new Error('ECONNRESET'), 'robots.txt could not be read (ECONNRESET)'],
  ]) {
    const site = fakeSite({ 'https://a.example': robots });
    const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: site.fetchImpl });
    await assert.rejects(gate.fetch('https://a.example/docs'), (e) => isRobotsBlocked(e) && e.detail === detail && e.url === 'https://a.example/docs', `${mode} ${detail}`);
    assert.deepEqual(site.calls.map((c) => c.url), ['https://a.example/robots.txt'], 'only robots.txt was requested');
  }
  const site = fakeSite({ 'https://a.example': { status: 403 } });
  const lenient = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: site.fetchImpl });
  const res = await lenient.fetch('https://a.example/docs', { headers: { A: '1' } });
  assert.equal(res.status, 200, 'rfc9309: a 403 robots.txt means no rules');
  assert.equal(typeof site.calls[1].options.beforeHop, 'function', 'the page is requested with the hook');
  assert.throws(() => createRobotsGate({ userAgent: 'x', mode: 'lenient' }), /unknown robots mode/);
  await assert.rejects(lenient.check('http://a.example/docs'), /HTTPS/, 'an address public-fetch would refuse fails the same way');
});

// A fake HTTPS transport for public-fetch: answers by host and path, so redirects really go through the hook.
function fakeTransport(routes) {
  const requested = [];
  const requestImpl = (url, options, callback) => {
    const request = new EventEmitter();
    request.end = () => queueMicrotask(() => {
      options.lookup(url.hostname, {}, (error) => {
        if (error) { request.emit('error', error); return; }
        requested.push(url.href);
        const route = routes[url.href] || { status: 404 };
        const response = new PassThrough();
        response.statusCode = route.status;
        response.headers = route.headers || {};
        queueMicrotask(() => { if (route.body) response.write(route.body); response.end(); });
        callback(response);
      });
    });
    request.destroy = (error) => { if (error) queueMicrotask(() => request.emit('error', error)); };
    return request;
  };
  const fetchImpl = createPublicFetch({ requestImpl, resolver: (_h, _o, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }]), agent: {} });
  return { requested, fetchImpl };
}

test('a redirect into a disallowed path is not followed', async () => {
  const t = fakeTransport({
    'https://a.example/robots.txt': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nDisallow: /private\n' },
    'https://a.example/start': { status: 302, headers: { location: '/private/page' } },
    'https://a.example/private/page': { status: 200, body: 'secret' },
  });
  const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: t.fetchImpl });
  await assert.rejects(gate.fetch('https://a.example/start'), (e) => e instanceof RobotsBlockedError && e.url === 'https://a.example/private/page' && /for \*/.test(e.detail));
  assert.deepEqual(t.requested, ['https://a.example/robots.txt', 'https://a.example/start']);
});

test('a redirect to a second host whose robots.txt vetoes the path is not followed', async () => {
  const t = fakeTransport({
    'https://a.example/robots.txt': { status: 404 },
    'https://a.example/start': { status: 301, headers: { location: 'https://b.example/docs' } },
    'https://b.example/robots.txt': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n\nUser-agent: anthropic-ai\nDisallow: /docs\n' },
    'https://b.example/docs': { status: 200, body: 'page' },
  });
  const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: STRICT, fetchImpl: t.fetchImpl });
  await assert.rejects(gate.fetch('https://a.example/start'), (e) => isRobotsBlocked(e) && /names anthropic-ai/.test(e.detail));
  assert.deepEqual(t.requested, ['https://a.example/robots.txt', 'https://a.example/start', 'https://b.example/robots.txt']);
  // The same chain in rfc9309 mode: anthropic-ai is not this reader's token, so the redirect is followed.
  const t2 = fakeTransport({
    'https://a.example/start': { status: 301, headers: { location: 'https://b.example/docs' } },
    'https://b.example/robots.txt': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-agent: anthropic-ai\nDisallow: /docs\n' },
    'https://b.example/docs': { status: 200, body: 'page' },
  });
  const lenient = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: t2.fetchImpl });
  assert.equal(await (await lenient.fetch('https://a.example/start')).text(), 'page');
});

test('public-fetch without the hook follows redirects as before; with it, the hook sees every hop before it is requested', async () => {
  const routes = {
    'https://a.example/start': { status: 302, headers: { location: '/next' } },
    'https://a.example/next': { status: 200, body: 'done' },
  };
  const plain = fakeTransport(routes);
  const res = await plain.fetchImpl('https://a.example/start');
  assert.equal(res.status, 200); assert.equal(res.redirected, true); assert.equal(res.url, 'https://a.example/next');
  assert.equal(await res.text(), 'done');
  assert.deepEqual(plain.requested, ['https://a.example/start', 'https://a.example/next']);
  const hooked = fakeTransport(routes);
  const hops = [];
  const res2 = await hooked.fetchImpl('https://a.example/start', { beforeHop: async (url, info) => { hops.push([url.href, info.redirects, hooked.requested.length]); } });
  assert.equal(await res2.text(), 'done');
  assert.deepEqual(hops, [['https://a.example/start', 0, 0], ['https://a.example/next', 1, 1]]);
  await assert.rejects(hooked.fetchImpl('https://a.example/start', { beforeHop: 'yes' }), /beforeHop must be a function/);
});

// ---- the option: --robots=rfc9309 on verify-quotes and check-sources, and nothing else ----

test('the mode: strict without the option, rfc9309 only with --robots=rfc9309, any other value refused', () => {
  assert.equal(robotsModeFromArgs([]), STRICT);
  assert.equal(robotsModeFromArgs(['--only', 'x']), STRICT);
  assert.equal(robotsModeFromArgs(['--robots=rfc9309']), RFC9309);
  for (const bad of ['--robots=strict', '--robots=RFC9309', '--robots', '--robots=', '--robots=rfc9309x']) assert.throws(() => robotsModeFromArgs([bad]), /only accepted value is --robots=rfc9309/, bad);
});

test('neither CI nor GITHUB_ACTIONS selects a mode: the readers are strict without the option', () => {
  const code = "import('./scripts/lib/robots-gate.mjs').then((m) => console.log(m.robotsModeFromArgs([]), m.robotsModeFromArgs(['--robots=rfc9309'])))";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CI: 'true', GITHUB_ACTIONS: 'true' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'strict rfc9309');
  for (const file of ['scripts/lib/robots.mjs', 'scripts/lib/robots-gate.mjs', 'scripts/verify-quotes.mjs', 'scripts/check-sources.mjs', 'scripts/lib/check-sources.mjs']) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    assert.doesNotMatch(src, /process\.env\.(CI|GITHUB_ACTIONS)|env\.CI\b/, `${file} reads no CI variable`);
  }
  for (const file of ['scripts/verify-quotes.mjs', 'scripts/check-sources.mjs']) {
    assert.match(readFileSync(join(ROOT, file), 'utf8'), /robotsModeFromArgs\(/, `${file} takes its mode from the command line`);
  }
  assert.match(readFileSync(join(ROOT, 'scripts/source-watch.mjs'), 'utf8'), /mode: RFC9309/, 'source-watch follows RFC 9309');
  assert.match(readFileSync(join(ROOT, 'scripts/lib/quotes-add.mjs'), 'utf8'), /READ_HEADERS\['User-Agent'\], STRICT\)/, 'quotes:add is strict');
  assert.match(readFileSync(join(ROOT, 'scripts/lib/reverify-fetch.mjs'), 'utf8'), /USER_AGENT, STRICT\)/, 'reverify is strict');
});

test('the commands: an unknown value is refused before any page is read; quotes:add and reverify do not take the option', () => {
  const run = (script, args) => spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  for (const script of ['scripts/verify-quotes.mjs', 'scripts/check-sources.mjs']) {
    for (const bad of ['--robots=strict', '--robots']) {
      const r = run(script, [bad]);
      assert.equal(r.status, 2, `${script} ${bad}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /only accepted value is --robots=rfc9309/);
    }
  }
  const q = run('scripts/quotes-add.mjs', ['some-slug', '--robots=rfc9309']);
  assert.equal(q.status, 2); assert.match(q.stderr, /usage/);
  const v = run('scripts/reverify.mjs', ['--robots=rfc9309']);
  assert.equal(v.status, 2); assert.match(v.stderr, /does not take --robots/);
});
