import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { INDEXNOW_KEY, INDEXNOW_ENDPOINT, URL_CAP, changedUrls, describeStatus, indexNowBody, ownUrl, parseSitemap } from './lib/indexnow.mjs';
import { submit } from './indexnow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const S = 'https://freellmapihub.com';
const sm = (entries) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map(([l, d]) => `  <url><loc>${l}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
const quiet = () => {};

test('the key is 32 hex characters, the form IndexNow accepts', () => {
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
});

test('parseSitemap reads loc and lastmod, and unescapes entities', () => {
  const m = parseSitemap(sm([[`${S}/`, '2026-11-24'], [`${S}/p/a?x=1&amp;y=2`, ''], [`${S}/p/b`, '2026-11-01']]));
  assert.deepEqual([...m], [[`${S}/`, '2026-11-24'], [`${S}/p/a?x=1&y=2`, ''], [`${S}/p/b`, '2026-11-01']]);
  assert.equal(parseSitemap('').size, 0);
  assert.equal(parseSitemap('<html>not a sitemap</html>').size, 0);
});

test('changedUrls: new and re-dated URLs, newest first, other hosts and removals left out, capped', () => {
  const prev = new Map([[`${S}/a`, '2026-11-01'], [`${S}/b`, '2026-11-01'], [`${S}/gone`, '2026-10-01']]);
  const next = new Map([[`${S}/a`, '2026-11-01'], [`${S}/b`, '2026-11-20'], [`${S}/c`, '2026-11-24'], [`${S}/d`, '2026-11-24'], ['https://evil.example/x', '2026-11-24'], [`http://freellmapihub.com/e`, '2026-11-24']]);
  assert.deepEqual(changedUrls(prev, next), { urls: [`${S}/c`, `${S}/d`, `${S}/b`], total: 3, truncated: false });
  assert.deepEqual(changedUrls(prev, next, { cap: 2 }), { urls: [`${S}/c`, `${S}/d`], total: 3, truncated: true });
  assert.deepEqual(changedUrls(next, next).urls, [], 'an unchanged sitemap announces nothing (the daily scheduled deploy)');
  assert.ok(URL_CAP > 0 && URL_CAP <= 10000, 'within the protocol limit');
});

test('indexNowBody: host, key, key location and only own URLs', () => {
  assert.deepEqual(indexNowBody([`${S}/a`, 'https://other.example/b']), {
    host: 'freellmapihub.com', key: INDEXNOW_KEY, keyLocation: `${S}/${INDEXNOW_KEY}.txt`, urlList: [`${S}/a`],
  });
  assert.match(describeStatus(403), /key/);
  assert.equal(describeStatus(500), 'HTTP 500');
});

// A fake fetch keyed by URL: a value is [status, body], an Error is thrown.
const fakeFetch = (routes, calls = []) => async (url, init = {}) => {
  calls.push({ url, init });
  const r = routes[url];
  if (r instanceof Error) throw r;
  if (!r) return new Response('', { status: 404 });
  return new Response(r[1], { status: r[0] });
};

test('submit: checks the live key file, then POSTs JSON to the IndexNow endpoint; never throws', async () => {
  const urls = [`${S}/p/a`, 'https://other.example/x'];
  const calls = [];
  const ok = fakeFetch({ [`${S}/${INDEXNOW_KEY}.txt`]: [200, `${INDEXNOW_KEY}\n`], [INDEXNOW_ENDPOINT]: [200, ''] }, calls);
  assert.equal(await submit(urls, { fetchFn: ok, log: quiet }), 200);
  const post = calls.find((c) => c.url === INDEXNOW_ENDPOINT);
  assert.equal(post.init.method, 'POST');
  assert.match(post.init.headers['content-type'], /^application\/json/);
  assert.deepEqual(JSON.parse(post.init.body).urlList, [`${S}/p/a`]);
  assert.ok(post.init.signal, 'the request has a timeout signal');

  const noKey = [];
  assert.equal(await submit(urls, { fetchFn: fakeFetch({}, noKey), log: quiet }), null, 'no key file live, nothing sent');
  assert.ok(!noKey.some((c) => c.url === INDEXNOW_ENDPOINT));
  const failing = fakeFetch({ [`${S}/${INDEXNOW_KEY}.txt`]: [200, INDEXNOW_KEY], [INDEXNOW_ENDPOINT]: new Error('network down') });
  assert.equal(await submit(urls, { fetchFn: failing, log: quiet }), null);
  assert.equal(await submit([], { fetchFn: () => { throw new Error('must not fetch'); }, log: quiet }), null);
  assert.equal(await submit('not an array', { fetchFn: () => { throw new Error('must not fetch'); }, log: quiet }), null);
});

test('the CLI always exits 0, even with bad input', () => {
  const run = (args, env = {}) => execFileSync(process.execPath, [join(ROOT, 'scripts/indexnow.mjs'), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
  assert.match(run(['--submit'], { INDEXNOW_URLS: 'not json' }), /not a JSON array/);
  assert.match(run(['--submit'], { INDEXNOW_URLS: '[]' }), /nothing to submit/);
  assert.match(run([]), /usage/);
});

test('web-watch.yml: submit runs after the live sitemaps are read, best effort, with no secret and no expression in a run line', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/web-watch.yml'), 'utf8').replace(/\r\n/g, '\n');
  const submitAt = wf.indexOf('run: node scripts/indexnow.mjs --submit');
  assert.ok(submitAt > wf.indexOf('id: indexnow'), 'the URLs are computed before they are submitted');
  const step = wf.slice(wf.lastIndexOf('- name:', submitAt), submitAt);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /timeout-minutes: \d+/);
  assert.match(step, /INDEXNOW_URLS: \$\{\{ steps\.indexnow\.outputs\.urls \}\}/);
  assert.doesNotMatch(step, /secrets\./, 'no secret is used');
  assert.doesNotMatch(wf, /indexnow\.mjs --plan/, 'the plan mode is gone');
  for (const m of wf.matchAll(/uses: ([^\s@]+)@(\S+)/g)) assert.match(m[2], /^[0-9a-f]{40}$/, `${m[1]} is pinned by SHA`);
});
