// robots.txt as the readers of provider pages obey it: the parser (RFC 9309), the two modes, the gate every reader goes through, and
// the option that selects the mode. Fake fetches only: no provider page and no real robots.txt is requested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { parseRobots, decide, patternMatches, classifyAnswer, verdict, tokenOf, pathOf, VETO_TOKENS, RFC9309, STRICT } from './lib/robots.mjs';
import { createRobotsGate, robotsModeFromArgs, isRobotsBlocked, RobotsBlockedError, isRobotsUnreadable, RobotsUnreadableError } from './lib/robots-gate.mjs';
import { createPublicFetch } from './lib/public-fetch.mjs';
import { READ_HEADERS } from './lib/page-text.mjs';
import { USER_AGENT as SOURCE_CHECK_UA } from './lib/check-sources.mjs';
import { USER_AGENT as REVERIFY_UA, fetchDocs } from './lib/reverify-fetch.mjs';
import { readText, entriesFor } from './lib/quotes-add.mjs';
import { verifyEntries, buildReport as buildQuotesReport, reportErrors } from './lib/quotes-report-data.mjs';
import { judge as judgeWatch, buildReport as buildWatchReport, renderIssue, parseState, plan } from './lib/source-watch.mjs';
import { readPage } from './lib/read-page.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The children whose output is compared as text run without colour: with FORCE_COLOR set in the shell, their console
// output would carry ANSI codes and the comparisons would fail.
const PLAIN_ENV = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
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
  for (const mode of MODES) {
    assert.deepEqual(at({ status: 503, body: '' }, mode), { allowed: false, unread: true, detail: 'robots.txt answered HTTP 503' }, `503 is unread, not person_only (${mode})`);
    assert.deepEqual(at({ status: 500, body: '' }, mode), { allowed: false, unread: true, detail: 'robots.txt answered HTTP 500' }, `500 (${mode})`);
    assert.deepEqual(at({ status: 302, body: '' }, mode), { allowed: false, detail: 'robots.txt answered HTTP 302' }, `a 3xx with no location is person_only (${mode})`);
    for (const status of [401, 403, 429]) assert.equal(at({ status, body: '' }, mode).unread, undefined, `${status} is never unread (${mode})`);
  }
  const html = { status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body>Disallow: /docs</body></html>' };
  assert.equal(at(html, RFC9309).allowed, true, 'an HTML page has no rules in rfc9309 mode');
  assert.deepEqual(at(html, STRICT), { allowed: false, detail: 'robots.txt is an HTML page' });
  assert.deepEqual(at({ ...html, contentType: '' }, STRICT), { allowed: false, detail: 'robots.txt is an HTML page' }, 'recognised by its body too');
  for (const none of [{ error: 'timeout' }, { error: 'ECONNRESET' }, null]) {
    for (const mode of MODES) assert.deepEqual([at(none, mode).allowed, at(none, mode).unread], [false, true], `${JSON.stringify(none)} ${mode}`);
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

test('a robots.txt sent as gzip is read, and its rules apply; one that cannot be decoded is not read', async () => {
  const headers = { 'content-type': 'text/plain', 'content-encoding': 'gzip' };
  const gateFor = (body) => {
    const t = fakeTransport({ 'https://a.example/robots.txt': { status: 200, headers, body }, 'https://a.example/docs': { status: 200, body: 'page' }, 'https://a.example/private': { status: 200, body: 'secret' } });
    return { t, gate: createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: t.fetchImpl }) };
  };
  const good = gateFor(gzipSync('User-agent: *\nDisallow: /private\n'));
  assert.equal((await good.gate.fetch('https://a.example/docs')).status, 200);
  await assert.rejects(good.gate.fetch('https://a.example/private'), isRobotsBlocked);
  assert.deepEqual(good.t.requested, ['https://a.example/robots.txt', 'https://a.example/docs']);
  const broken = gateFor('not gzip');
  await assert.rejects(broken.gate.fetch('https://a.example/docs'), isRobotsUnreadable);
  assert.deepEqual(broken.t.requested, ['https://a.example/robots.txt']);
});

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
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8', env: { ...PLAIN_ENV, CI: 'true', GITHUB_ACTIONS: 'true' } });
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
  const run = (script, args) => spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 20000, env: PLAIN_ENV });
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

// ---- matching piece by piece: the same results as the regular expression it replaces, with no regular expression from the pattern ----

// The comparison this module made before, kept here only as the reference the piecewise comparison must agree with, on short
// patterns written by this test.
const normalizeRef = (s) => String(s).replace(/%[0-9a-fA-F]{2}/g, (m) => m.toUpperCase()).replace(/[^\x00-\x7F]/gu, (c) => encodeURIComponent(c));
function regexMatches(pattern, path) {
  const p = normalizeRef(pattern);
  const anchored = p.endsWith('$');
  const source = (anchored ? p.slice(0, -1) : p).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`).test(normalizeRef(path));
}

test('matching: **, a trailing *, *$, $ in the middle, an anchored last piece seen earlier, pieces that could overlap, regex characters', () => {
  const cases = [
    ['/a**b', '/axyzb', true], ['/a**b', '/a', false], ['/**', '/', true], ['/a***', '/a', true],
    ['/docs*', '/docs', true], ['/docs*', '/doc', false], ['/docs/*', '/docs/x/y', true],
    ['/*$', '/anything', true], ['*$', '/x', true], ['/x*$', '/x', true], ['$', '', true], ['$', '/', false], ['/$', '/', true], ['/$', '/a', false],
    ['/a$b', '/a$b', true], ['/a$b', '/a', false], ['/a$b', '/a$bc', true], ['/a$b$', '/a$b', true], ['/a$b$', '/a$bc', false], ['/$$', '/$', true],
    ['/*.pdf$', '/a.pdf/b.pdf', true], ['/*.pdf$', '/a.pdf/b.html', false], ['/x*ab$', '/xab', true], ['/ab*b$', '/ab', false], ['/ab*b$', '/abb', true],
    ['/*aba*aba', '/ababa', false], ['/*aba*aba', '/abaaba', true], ['/*ab*ba$', '/aba', false], ['/*ab*ba$', '/abba', true], ['/a*a*a$', '/aa', false], ['/a*a*a$', '/aaa', true],
    ['/a.b', '/axb', false], ['/a.b', '/a.b', true], ['/(x)+?', '/(x)+?', true], ['/(x)+?', '/xx', false], ['/[a]', '/a', false], ['/[a]', '/[a]', true],
    ['/^x', '/^x', true], ['/a|b', '/b', false], ['/a|b', '/a|b', true], ['/{1}', '/{1}', true], ['/a\\b', '/a\\b', true], ['/a\\b', '/ab', false], ['/a+', '/aa', false],
    ['/a*b', '/a\nb', false], ['/a*', '/a\nb', true], ['/a*$', '/a\nb', false], ['/a\nb', '/a\nb', true],
    ['/a*b*', '/a\nb', false], ['/a*b*c', '/ab\nc', false], ['/a*b*c', '/ab\rc', false], ['/a*b*c', '/a\nab\nc', false], ['/a*b*', '/ab\n', true],
  ];
  for (const [pattern, path, expected] of cases) {
    assert.equal(patternMatches(pattern, path), expected, `${JSON.stringify(pattern)} on ${JSON.stringify(path)}`);
    assert.equal(regexMatches(pattern, path), expected, `the reference agrees: ${JSON.stringify(pattern)} on ${JSON.stringify(path)}`);
  }
  // Every short pattern and path over an alphabet of separators, regular-expression characters, encodings and line breaks.
  const alphabet = ['a', 'b', '/', '*', '$', '.', '?', '+', '(', ')', '[', ']', '^', '|', '\\', '{', '}', '\n', '\r', '%2f', '%2F', 'é', ' '];
  let seed = 1195;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; };
  const word = (max) => Array.from({ length: next() % (max + 1) }, () => alphabet[next() % alphabet.length]).join('');
  for (let i = 0; i < 20000; i += 1) {
    const pattern = word(7);
    const path = next() % 3 ? word(10) : pattern.replace(/\*/g, () => word(3)).replace(/\$$/, '');
    assert.equal(patternMatches(pattern, path), regexMatches(pattern, path), `${JSON.stringify(pattern)} on ${JSON.stringify(path)}`);
  }
});

test('parser: a comment runs from the first # to the end of the line, also when the line has a U+2028 after it', () => {
  const parsed = parseRobots('User-agent: * # all\nDisallow: /a # x y # z\nAllow: /b#c\n');
  assert.deepEqual(parsed.groups[0].rules, [{ allow: false, path: '/a' }, { allow: true, path: '/b' }]);
  assert.deepEqual(parseRobots('User-agent: A\nUser-agent: a\nUser-agent: B\nUser-agent: A\nDisallow: /\n').groups[0].agents, ['a', 'b'], 'a name named twice is listed once');
});

// ---- hostile robots.txt: the work grows with the size of the file, whatever it holds ----

// A synchronous loop cannot be cut by the test runner's own timeout, so each case runs in a child process with a time limit that is
// generous for a slow runner: linear work on the largest file a reader accepts takes a small fraction of it.
const HOSTILE_LIMIT_MS = 30000;
const ROBOTS_URL = pathToFileURL(join(ROOT, 'scripts/lib/robots.mjs')).href;
function bounded(body) {
  const code = `import(${JSON.stringify(ROBOTS_URL)}).then((m) => { ${body} })`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: PLAIN_ENV, timeout: HOSTILE_LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 });
  assert.equal(r.signal, null, `the child was killed after ${HOSTILE_LIMIT_MS} ms: the work grows faster than the input`);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
// Shared by the children: the two hostile patterns, and a path that almost matches them.
const HOSTILE = `
  const stars = '/a' + '*'.repeat(4000) + 'b';
  const spaced = '/' + 'a*'.repeat(2000) + 'b';
  const almost = '/' + 'a'.repeat(4000);
  const judge = (body, path, mode) => m.verdict(m.classifyAnswer({ status: 200, contentType: 'text/plain', body }, mode), { token: 'free-llm-api-hub-quote-reader', mode, path });
`;

test('hostile: a pattern of many consecutive *, and one of many * with letters between them, against a path that almost matches', () => {
  assert.equal(bounded(`${HOSTILE}
    console.log([m.patternMatches(stars, almost), m.patternMatches(stars, almost + 'b'), m.patternMatches(spaced, almost), m.patternMatches(spaced, almost + 'b'),
      m.patternMatches(stars + '$', almost + 'bc'), m.patternMatches(spaced + '$', almost + 'b')].join(' '));`), 'false true false true false true');
});

test('hostile: the same patterns in an Allow, a Disallow and the path of a Content-Signal', () => {
  assert.equal(bounded(`${HOSTILE}
    const out = [];
    for (const mode of ['rfc9309', 'strict']) {
      out.push(judge('User-agent: *\\nDisallow: ' + stars + '\\nDisallow: ' + spaced + '\\n', almost, mode).allowed);
      out.push(judge('User-agent: *\\nDisallow: /\\nAllow: ' + stars + '\\nAllow: ' + spaced + '\\n', almost, mode).allowed);
    }
    out.push(judge('User-agent: *\\nContent-Signal: ' + stars + ' ai-input=no\\nContent-Signal: ' + spaced + ' ai-input=no\\n', almost, 'strict').allowed);
    out.push(judge('User-agent: *\\nContent-Signal: ' + spaced + ' ai-input=no\\n', almost + 'b', 'strict').allowed);
    console.log(out.join(' '));`), 'true false true false true false');
});

test('hostile: a robots.txt of MAX_ROBOTS_BYTES made of such rules', () => {
  assert.equal(bounded(`${HOSTILE}
    const lines = ['User-agent: *'];
    let size = lines[0].length + 1; let i = 0;
    const kinds = ['Disallow: ', 'Allow: ', 'Content-Signal: '];
    for (;;) {
      const kind = kinds[i % 3];
      const line = kind + '/' + 'a*'.repeat(20 + (i % 7)) + (kind === 'Allow: ' ? 'c' : 'b') + (kind === 'Content-Signal: ' ? ' ai-input=no' : '');
      if (size + line.length + 1 > m.MAX_ROBOTS_BYTES) break;
      lines.push(line); size += line.length + 1; i += 1;
    }
    const body = lines.join('\\n') + '\\n';
    const path = '/' + 'a'.repeat(300);
    console.log(body.length <= m.MAX_ROBOTS_BYTES, judge(body, path, 'rfc9309').allowed, judge(body, path, 'strict').allowed, judge(body, path + 'b', 'rfc9309').allowed, judge(body, path + 'c', 'strict').allowed);`), 'true true true false true');
});

test('hostile: a robots.txt of MAX_ROBOTS_BYTES made of user-agent lines, every name different', () => {
  assert.equal(bounded(`${HOSTILE}
    const name = (n) => { let s = ''; for (let k = 0; k < 4; k += 1) { s += String.fromCharCode(97 + (n % 26)); n = Math.floor(n / 26); } return s; };
    const lines = []; let size = 0;
    for (let n = 0; ; n += 1) { const line = 'user-agent: ' + name(n) + '\\n'; if (size + line.length > m.MAX_ROBOTS_BYTES - 20) break; lines.push(line); size += line.length; }
    const body = lines.join('') + 'Disallow: /x\\n';
    const parsed = m.parseRobots(body);
    console.log(parsed.groups.length, parsed.groups[0].agents.length === lines.length, judge(body, '/x', 'strict').allowed, judge(body, '/y', 'strict').allowed);`), '1 true true true');
});

test('hostile: one line of # with a U+2028 at its end, as large as MAX_ROBOTS_BYTES', () => {
  assert.equal(bounded(`${HOSTILE}
    const body = '#'.repeat(m.MAX_ROBOTS_BYTES - 3) + '\\u2028';
    const parsed = m.parseRobots(body);
    console.log(Buffer.byteLength(body) === m.MAX_ROBOTS_BYTES, parsed.groups.length, judge(body, '/x', 'strict').allowed);`), 'true 0 true');
});

// ---- robots.txt that does not answer, or answers 5xx: not requested, not person_only, a page that could not be read ----

const timeoutError = () => new DOMException('documentation request exceeded 15000ms deadline', 'TimeoutError');
const UNREAD = [
  [{ status: 500 }, 'robots.txt answered HTTP 500'],
  [{ status: 503 }, 'robots.txt answered HTTP 503'],
  [timeoutError(), 'robots.txt could not be read (timeout)'],
  [new Error('getaddrinfo ENOTFOUND a.example'), 'robots.txt could not be read (getaddrinfo ENOTFOUND a.example)'],
  [new Error('ECONNRESET'), 'robots.txt could not be read (ECONNRESET)'],
];
const isUnread = (detail, url) => (e) => e instanceof RobotsUnreadableError && isRobotsUnreadable(e) && !isRobotsBlocked(e) && !('status' in e)
  && e.message === detail && e.detail === detail && (url === undefined || e.url === url);

test('the gate: a robots.txt that does not answer or answers 5xx is a second error, with no status, in both modes; asked once per origin', async () => {
  for (const mode of MODES) {
    for (const [robots, detail] of UNREAD) {
      const site = fakeSite({ 'https://a.example': robots });
      const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: site.fetchImpl });
      await assert.rejects(gate.fetch('https://a.example/docs'), isUnread(detail, 'https://a.example/docs'), `${mode} ${detail}`);
      await assert.rejects(gate.fetch('https://a.example/other'), isUnread(detail), `${mode} ${detail}: the same answer for the next page`);
      assert.deepEqual(site.calls.map((c) => c.url), ['https://a.example/robots.txt'], `${mode} ${detail}: only robots.txt, and once`);
      const v = await gate.check('https://a.example/docs');
      assert.deepEqual(v, { allowed: false, unread: true, detail });
    }
  }
});

test('the gate: 401, 403, 429 and an HTML robots.txt are unchanged in both modes', async () => {
  const html = { status: 200, contentType: 'text/html', body: '<html><body></body></html>' };
  for (const [robots, strict, rfc] of [[{ status: 401 }, 'robots.txt answered HTTP 401', null], [{ status: 403 }, 'robots.txt answered HTTP 403', null], [{ status: 429 }, 'robots.txt answered HTTP 429', null], [html, 'robots.txt is an HTML page', null]]) {
    for (const [mode, detail] of [[STRICT, strict], [RFC9309, rfc]]) {
      const site = fakeSite({ 'https://a.example': robots });
      const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: site.fetchImpl });
      if (detail) await assert.rejects(gate.fetch('https://a.example/docs'), (e) => isRobotsBlocked(e) && !isRobotsUnreadable(e) && e.detail === detail, `${mode} ${detail}`);
      else assert.equal((await gate.fetch('https://a.example/docs')).status, 200, `${mode}: no rules`);
    }
  }
});

test('the gate: an answer that came and cannot be used stays person_only, unless it is a 5xx; a refused redirect of robots.txt is no answer', async () => {
  const MAX = 512 * 1024;
  const cases = [
    [{ status: 200, headers: { 'content-length': String(MAX + 1) } }, 'blocked', 'robots.txt answered HTTP 200 with a body that is too large'],
    [{ status: 200, headers: { 'content-type': 'text/plain' }, body: 'x'.repeat(MAX + 1) }, 'blocked', 'robots.txt answered HTTP 200 with a body that is too large'],
    [{ status: 200, headers: { 'content-encoding': 'br' } }, 'blocked', 'robots.txt answered HTTP 200 with a body that has an unsupported Content-Encoding'],
    [{ status: 404, headers: { 'content-encoding': 'br' } }, 'blocked', 'robots.txt answered HTTP 404 with a body that has an unsupported Content-Encoding'],
    [{ status: 503, headers: { 'content-encoding': 'gzip' } }, 'unread', 'robots.txt answered HTTP 503'],
    [{ status: 502, headers: { 'content-length': String(MAX + 1) } }, 'unread', 'robots.txt answered HTTP 502'],
    [{ status: 302 }, 'blocked', 'robots.txt answered HTTP 302'],
    [{ status: 301, headers: { location: 'https://127.0.0.1/robots.txt' } }, 'unread', null],
    [{ status: 302, headers: { location: '/loop' } }, 'unread', 'robots.txt could not be read (documentation request exceeded 5 redirects)'],
  ];
  for (const mode of MODES) {
    for (const [route, kind, detail] of cases) {
      const t = fakeTransport({ 'https://a.example/robots.txt': route, 'https://a.example/loop': { status: 302, headers: { location: '/robots.txt' } }, 'https://a.example/docs': { status: 200, body: 'page' } });
      const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: t.fetchImpl });
      const what = `${mode} ${JSON.stringify(route)}`;
      if (kind === 'blocked') await assert.rejects(gate.fetch('https://a.example/docs'), (e) => isRobotsBlocked(e) && e.detail === detail, what);
      else await assert.rejects(gate.fetch('https://a.example/docs'), (e) => isRobotsUnreadable(e) && !('status' in e) && (detail === null ? /^robots\.txt could not be read \(/.test(e.detail) : e.detail === detail), what);
      assert.deepEqual(t.requested.filter((u) => u === 'https://a.example/docs'), [], `${what}: the page is not requested`);
    }
  }
});

test('the gate: an abort by the caller\'s own signal stays an abort', async () => {
  for (const mode of MODES) {
    const ctrl = new AbortController();
    const fetchImpl = (url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
    const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl, signal: ctrl.signal });
    const pending = gate.fetch('https://a.example/docs');
    ctrl.abort();
    await assert.rejects(pending, (e) => e.name === 'AbortError' && !isRobotsBlocked(e) && !isRobotsUnreadable(e), mode);
  }
});

test('a redirect to a host whose robots.txt answers 503 is not followed, and the page is a page that could not be read', async () => {
  for (const mode of MODES) {
    const t = fakeTransport({
      'https://a.example/robots.txt': { status: 404 },
      'https://a.example/start': { status: 301, headers: { location: 'https://b.example/docs' } },
      'https://b.example/robots.txt': { status: 503 },
      'https://b.example/docs': { status: 200, body: 'page' },
    });
    const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: t.fetchImpl });
    await assert.rejects(gate.fetch('https://a.example/start'), isUnread('robots.txt answered HTTP 503', 'https://b.example/docs'), mode);
    assert.deepEqual(t.requested, ['https://a.example/robots.txt', 'https://a.example/start', 'https://b.example/robots.txt']);
  }
});

// ---- each reader, with that error: what it gives today for a page it cannot read ----

/** A fake fetch whose robots.txt for every origin is `robots` (a status, or an error to throw); a page answers 200 in English. */
const sitesWith = (robots, pages = []) => async (url, options = {}) => {
  const u = new URL(url);
  if (u.pathname === '/robots.txt') {
    if (robots instanceof Error) throw robots;
    return new Response('', { status: robots.status });
  }
  pages.push(url);
  if (u.pathname === '/start' && options.beforeHop) await options.beforeHop(new URL('https://b.example/docs'));
  return new Response(`<html lang="en"><body><p>${'We do not train on your prompts. '.repeat(20)}</p></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
};
// The shared readPage (scripts/lib/read-page.mjs) is what scripts/verify-quotes.mjs and scripts/source-watch.mjs call:
// the same gate rejection, read through the real function instead of a copy of its catch.
const ENTRY = { id: 'acme.sentence', slug: 'acme', kind: 'sentence', text: 'We do not train on your prompts.', source_url: 'https://acme.example/terms', lang: 'en', read_on: '2026-11-01', page_sha256: 'x'.repeat(64) };

test('verify-quotes: unreachable, with its report and schema as they are, in both modes', async () => {
  for (const mode of MODES) {
    for (const [robots, detail] of UNREAD) {
      const pages = [];
      const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode, fetchImpl: sitesWith(robots, pages) });
      const reading = await readPage(gate, ENTRY.source_url);
      assert.deepEqual(reading, { error: detail });
      const results = await verifyEntries([ENTRY], async () => reading);
      assert.deepEqual(results.map((r) => r.result), ['unreachable'], `${mode} ${detail}`);
      const report = buildQuotesReport({ ranAt: '2026-12-01T00:00:00Z', results, entries: [ENTRY], previous: null });
      assert.equal(report.results[0].detail, undefined, 'no reason is recorded for unreachable');
      assert.deepEqual(reportErrors(report, { entries: [ENTRY] }), []);
      assert.deepEqual(pages, [], 'the page is not requested');
    }
  }
});

test('source-watch: a fetch error with the reason, flagged on the second run in a row, which reopens the issue', async () => {
  for (const [robots, detail] of UNREAD) {
    const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: sitesWith(robots) });
    const pages = new Map([[`en\0${ENTRY.source_url}`, await readPage(gate, ENTRY.source_url)]]);
    const rows = await judgeWatch([ENTRY], pages);
    assert.deepEqual(rows.map((r) => [r.status, r.reason, r.http]), [['fetch_error', `error: ${detail}`, undefined]], detail);
    const first = buildWatchReport(rows, null, { ranAt: '2026-12-07T06:00:00Z' });
    assert.equal(first.results[0].flagged, false, `${detail}: not flagged on the first run`);
    assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, first), { edit: 9, reopen: false, close: false });
    const second = buildWatchReport(rows, parseState(renderIssue(first)), { ranAt: '2026-12-14T06:00:00Z' });
    assert.deepEqual([second.results[0].flagged, second.results[0].runs_in_a_row], [true, 2], `${detail}: flagged on the second`);
    assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, second), { edit: 9, reopen: true, close: false }, 'reopened as any flagged fetch error');
  }
  const gate = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: sitesWith({ status: 404 }) });
  const hop = sitesWith({ status: 503 });
  const redirected = createRobotsGate({ userAgent: READ_HEADERS['User-Agent'], mode: RFC9309, fetchImpl: async (url, options) => (url.startsWith('https://b.example/') ? hop(url, options) : sitesWith({ status: 404 })(url, options)) });
  assert.equal((await readPage(gate, 'https://a.example/start')).status, 200);
  assert.deepEqual(await readPage(redirected, 'https://a.example/start'), { error: 'robots.txt answered HTTP 503' }, 'a redirect to a host whose robots.txt answers 503');
});

test('quotes:add: "could not read", and it writes nothing', async () => {
  for (const [robots, detail] of UNREAD) {
    const pages = [];
    const fetchImpl = sitesWith(robots, pages);
    const page = await readText(ENTRY.source_url, fetchImpl);
    assert.deepEqual(page, { ok: false, why: `could not read ${ENTRY.source_url}: ${detail}` });
    const { entries, problems } = await entriesFor('acme', { source: ENTRY.source_url, quote: 'We do not train on your prompts.', note: '' }, (u) => readText(u, fetchImpl), { today: '2026-12-01' });
    assert.deepEqual(entries, []);
    assert.match(problems[0], new RegExp(`could not read https://acme\\.example/terms: ${detail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.deepEqual(pages, []);
  }
});

test('reverify: "fetch error: …", not person_only', async () => {
  for (const [robots, detail] of UNREAD) {
    const pages = [];
    const result = await fetchDocs({ slug: 'acme', docs_url: 'https://acme.example/docs' }, { fetchImpl: sitesWith(robots, pages) });
    assert.deepEqual(result, { status: `fetch error: ${detail}`, text: '' });
    assert.deepEqual(pages, []);
  }
  const pages = [];
  const hop = async (url, options) => (url.startsWith('https://b.example/') ? sitesWith({ status: 503 })(url, options) : sitesWith({ status: 404 }, pages)(url, options));
  assert.deepEqual(await fetchDocs({ slug: 'acme', docs_url: 'https://a.example/start' }, { fetchImpl: hop }), { status: 'fetch error: robots.txt answered HTTP 503', text: '' }, 'after a redirect');
});
