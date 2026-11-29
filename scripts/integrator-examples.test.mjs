// The runnable examples of docs/integrators.md (docs/examples/integrators/) must keep working, with no network.
// A tiny HTTP server in this test serves a local snapshot of providers.json and status.json (status.json is made by
// the real generator, lib/status.mjs, and checked against data/status.schema.json). It sends an ETag and answers
// If-None-Match with 304, so each example runs twice: the first run fetches, the second must send the ETag back,
// get 304 and print the same lines from its cache. Every request must carry an identifiable User-Agent.
// The TypeScript example runs with Node's type stripping (no build step); the Python one runs only where python3
// exists, and the test says so when it is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { makeTmpDir } from './lib/tmp.mjs';
import { statusPayload } from './lib/status.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXAMPLES = join(ROOT, 'docs/examples/integrators');
const TS_EXAMPLE = join(EXAMPLES, 'free-now.ts');
const PY_EXAMPLE = join(EXAMPLES, 'free_now.py');

const BASE = {
  dataset: 'free-llm-api-hub', version: '2.14.2', generated: '2026-11-27', license: 'MIT',
  homepage: 'https://freellmapihub.com/', docs: 'https://freellmapihub.com/api/',
};
// One provider per case: free now with a known card answer, free now with card_required not stated, a free tier the
// last probe reported gone, and an entry nobody has verified. Listed out of slug order on purpose.
const PROVIDERS = [
  { slug: 'beta', name: 'Beta', verified: true, last_verified: '2026-11-10', card_required: null, phone_required: null, commercial_ok: null, commercial_ok_condition: 'Only for users outside the EEA.', probe_status: null },
  { slug: 'alpha', name: 'Alpha', verified: true, last_verified: '2026-11-20', card_required: false, phone_required: false, commercial_ok: true, probe_status: 'ok' },
  { slug: 'gamma', name: 'Gamma', verified: true, last_verified: '2026-11-01', card_required: true, phone_required: null, commercial_ok: false, probe_status: 'tier-ended' },
  { slug: 'delta', name: 'Delta', verified: false, last_verified: null, card_required: null, phone_required: null, commercial_ok: null, probe_status: null },
];
const EXPECTED = ['alpha\t2026-11-20\tfalse', 'beta\t2026-11-10\tnot stated'];

const FILES = {
  'providers.json': JSON.stringify({ ...BASE, count: PROVIDERS.length, providers: PROVIDERS }),
  'status.json': JSON.stringify(statusPayload({
    base: { ...BASE }, asOf: BASE.generated, providers: PROVIDERS, changes: [],
    schemaUrl: 'https://freellmapihub.com/api/v1/status.schema.json',
  })),
};
const etagOf = (body) => `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;

// Serves FILES under /api/v1/ and records every request.
function serve() {
  const requests = [];
  const server = createServer((req, res) => {
    const name = req.url.replace(/^\/api\/v1\//, '');
    const body = Object.hasOwn(FILES, name) ? FILES[name] : null;
    const etag = body && etagOf(body);
    const notModified = body !== null && req.headers['if-none-match'] === etag;
    requests.push({ name, userAgent: req.headers['user-agent'] || '', ifNoneMatch: req.headers['if-none-match'] || null, status: body === null ? 404 : notModified ? 304 : 200 });
    if (body === null) { res.writeHead(404).end(); return; }
    if (notModified) { res.writeHead(304, { ETag: etag }).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ETag: etag }).end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, requests, base: `http://127.0.0.1:${server.address().port}/api/v1` })));
}

// Asynchronous on purpose: the server answers on this process's event loop, which spawnSync would block.
function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: makeTmpDir('flah-integrator-cwd-'), env: { ...process.env, ...env } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}
const lines = (out) => out.replace(/\r\n/g, '\n').split('\n').filter(Boolean);

// Runs one example twice against a fresh server and cache; returns the requests of each run.
async function runTwice(cmd, args, files) {
  const { server, requests, base } = await serve();
  try {
    const env = { FLAH_API_BASE: base, FLAH_CACHE_DIR: makeTmpDir('flah-integrator-cache-') };
    const first = await run(cmd, args, env);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(lines(first.stdout), EXPECTED);
    const firstRequests = requests.splice(0);
    const second = await run(cmd, args, env);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(lines(second.stdout), EXPECTED, 'the second run prints the same lines from its cache');
    const secondRequests = requests.splice(0);
    assert.deepEqual(firstRequests.map((r) => [r.name, r.status, r.ifNoneMatch]), files.map((f) => [f, 200, null]));
    assert.deepEqual(secondRequests.map((r) => [r.name, r.status, r.ifNoneMatch]), files.map((f) => [f, 304, etagOf(FILES[f])]), 'the second run sends If-None-Match and gets 304');
    for (const r of [...firstRequests, ...secondRequests]) {
      assert.match(r.userAgent, /^example-router\/1\.0 \(\+https:\/\//, `${r.name}: the example names itself in User-Agent`);
    }
    return lines(first.stdout);
  } finally {
    server.close();
  }
}

test('the local status.json is what the real generator makes, and is valid against data/status.schema.json', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  const validate = ajv.compile(JSON.parse(readFileSync(join(ROOT, 'data/status.schema.json'), 'utf8')));
  const status = JSON.parse(FILES['status.json']);
  assert.ok(validate(status), JSON.stringify(validate.errors));
  assert.deepEqual(Object.entries(status.providers).map(([slug, s]) => [slug, s.free_now]), [['alpha', true], ['beta', true], ['delta', null], ['gamma', false]]);
});

test('the local providers.json uses only fields of the provider schema', () => {
  const known = Object.keys(JSON.parse(readFileSync(join(ROOT, 'data/schema.json'), 'utf8')).$defs.provider.properties);
  for (const p of PROVIDERS) for (const k of Object.keys(p)) assert.ok(known.includes(k), `${p.slug}.${k} is not a provider field`);
});

test('TypeScript example: conditional GET on status.json, then a lookup in providers.json', async () => {
  assert.deepEqual(await runTwice(process.execPath, [TS_EXAMPLE], ['status.json', 'providers.json']), EXPECTED);
});

const python = (() => {
  const r = spawnSync('python3', ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === '3' ? 'python3' : null;
})();
const pythonSkip = python ? false
  : process.platform === 'linux' && process.env.CI ? false // CI's Linux job has python3: a missing one fails below instead of skipping
  : 'python3 is not on PATH, so the Python example was not run (CI runs it on Linux)';

test('Python example: conditional GET on providers.json, free_now by the rule of lib/status.mjs', { skip: pythonSkip }, async () => {
  assert.ok(python, 'python3 is required on the Linux CI job');
  assert.deepEqual(await runTwice(python, ['-I', PY_EXAMPLE], ['providers.json']), EXPECTED);
});
