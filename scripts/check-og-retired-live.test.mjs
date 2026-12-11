// check-og-retired-live.mjs against a local fixture site: a retired provider whose OG image still answers 200 is a
// warning that keeps the exit code 0, an error with --error, and a 404 passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import { checkOrigin, parseArgs, retiredSlugs } from './check-og-retired-live.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts/check-og-retired-live.mjs');
const REDIRECTS = { redirects: { '/p/gone': '/not-free/#removed', '/p/fixed': '/not-free/#removed', '/compare/a-vs-b/': '/compare/' } };

function site(live = new Set(['gone'])) {
  const seen = [];
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    seen.push(req.url);
    const m = /^\/og\/p\/([a-z0-9-]+)\.png$/.exec(path);
    if (m && live.has(m[1])) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end('png'); }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('nope');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, origin: `http://127.0.0.1:${server.address().port}` })));
}

const run = (args) => new Promise((resolve) => execFile(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' },
  (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));

test('the retired slugs are the /p/<slug> sources of data/redirects.json, sorted', () => {
  assert.deepEqual(retiredSlugs(REDIRECTS), ['fixed', 'gone']);
  assert.deepEqual(retiredSlugs({}), []);
  const real = retiredSlugs(JSON.parse(readFileSync(join(ROOT, 'data/redirects.json'), 'utf8')));
  assert.ok(real.length > 0, 'data/redirects.json has retired providers');
  for (const s of real) assert.match(s, /^[a-z0-9][a-z0-9-]*$/);
});

test('a retired OG image that answers 200 is a warning by default and an error with --error; a 404 passes', async () => {
  const s = await site();
  const file = join(makeTmpDir('og-retired-'), 'redirects.json');
  writeFileSync(file, JSON.stringify(REDIRECTS));
  try {
    const warn = await run(['--origin', s.origin, '--redirects', file]);
    assert.equal(warn.code, 0, warn.stderr + warn.stdout);
    assert.match(warn.stdout, /^::warning title=Retired provider OG image::http:\/\/127\.0\.0\.1:\d+\/og\/p\/gone\.png answers 200/m);
    assert.doesNotMatch(warn.stdout, /::(warning|error)[^\n]*fixed\.png/, 'a 404 is not reported');
    assert.match(warn.stdout, /1 of 2 retired provider OG image\(s\) still answer 200/);

    const strict = await run(['--origin', s.origin, '--redirects', file, '--error']);
    assert.equal(strict.code, 1);
    assert.match(strict.stdout, /^::error title=Retired provider OG image::/m);

    const s2 = await site(new Set());
    try {
      const clean = await run(['--origin', s2.origin, '--redirects', file, '--error']);
      assert.equal(clean.code, 0, clean.stdout);
      assert.doesNotMatch(clean.stdout, /::(warning|error)/);
    } finally { s2.server.close(); }

    assert.equal((await run(['--origin', 'not-a-url'])).code, 2);
    assert.ok(s.seen.every((u) => /[?&]deploy=/.test(u)), 'every request goes past the edge cache');
  } finally { s.server.close(); }
});

test('a network error is no answer, not a 200', async () => {
  const results = await checkOrigin('https://x.test', ['gone'], { fetchFn: async () => { throw new Error('down'); } });
  assert.deepEqual(results, [{ slug: 'gone', path: '/og/p/gone.png', status: 0 }]);
  assert.equal(parseArgs(['--origin', 'https://x.test/']).origin, 'https://x.test');
  assert.throws(() => parseArgs(['--origin', 'https://x.test/path']), /--origin/);
});
