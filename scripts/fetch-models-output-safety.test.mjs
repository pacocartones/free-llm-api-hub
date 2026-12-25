import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';

const SCRIPT = fileURLToPath(new URL('./fetch-models.mjs', import.meta.url));
const SYNTHETIC_KEY = 'sk-SYNTHETIC1234567890z';

// A tree with the script, scripts/lib and the dataset, so a run can write without touching the checkout.
function scriptCopy() {
  const root = makeTmpDir('flah-fetch-models-copy-');
  for (const name of ['scripts/fetch-models.mjs', 'scripts/_serialize.mjs', 'scripts/lib', 'data/providers.json'])
    cpSync(new URL(`../${name}`, import.meta.url), join(root, name), { recursive: true });
  return { script: join(root, 'scripts', 'fetch-models.mjs'), dataFile: join(root, 'data', 'providers.json') };
}

function runWithResponse(modelIds, syntheticKey = SYNTHETIC_KEY, rawKeyedBody = null, command = [SCRIPT]) {
  const root = makeTmpDir('flah-provider-output-');
  const divert = join(root, 'divert.mjs');
  writeFileSync(divert, `
globalThis.fetch = async (url, options = {}) => {
  if (options.headers && options.headers.Authorization && ${JSON.stringify(rawKeyedBody)} !== null) {
    return new Response(${JSON.stringify(rawKeyedBody)}, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  let body;
  if (options.headers && options.headers.Authorization) {
    body = { data: ${JSON.stringify(modelIds)}.map((id) => ({ id })) };
  } else if (String(url).includes('pollinations')) {
    body = [];
  } else if (String(url).includes('ollama.com')) {
    body = { models: [] };
  } else {
    body = { data: [] };
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
`);
  return spawnSync(process.execPath, ['--import', pathToFileURL(divert).href, ...command], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GROQ_API_KEY: syntheticKey },
  });
}

test('fetch-models rejects fragments that sampling reorders into a configured credential before stdout', () => {
  const prefix = SYNTHETIC_KEY.slice(0, -1);
  const suffix = SYNTHETIC_KEY.slice(-1);
  const run = runWithResponse([suffix, prefix]);
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, new RegExp(`${prefix}|${suffix}, ${prefix}`));
  assert.match(run.stderr, /Unsafe provider response metadata was rejected/);
});

test('fetch-models validates the complete log payload including its fixed text', () => {
  const run = runWithResponse(['alphaz'], 'modelsalphaz');
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /alphaz/);
  assert.match(run.stderr, /Unsafe provider response metadata was rejected/);
});

test('fetch-models fails closed when a configured credential is too short to scan safely', () => {
  const run = runWithResponse(['alpha'], 'modelsalpha');
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /alpha/);
  assert.match(run.stderr, /Unsafe provider response metadata was rejected/);
});

test('fetch-models never echoes a credential reflected in an invalid JSON response', () => {
  const run = runWithResponse([], SYNTHETIC_KEY, SYNTHETIC_KEY);
  assert.equal(run.status, 0);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /sk-SYNTHET/);
  assert.match(run.stdout, /fetch failed \(invalid JSON\), left unchanged/);
});

test('fetch-models still reports an ordinary sampled model list', () => {
  const run = runWithResponse(['vendor/beta', 'vendor/alpha']);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /groq: 2 models — vendor\/alpha, vendor\/beta/);
});

test('fetch-models --write changes only models_free: the release stamp stays', () => {
  const { script, dataFile } = scriptCopy();
  const expected = JSON.parse(readFileSync(dataFile, 'utf8'));
  expected.providers.find((p) => p.slug === 'groq').models_free = ['vendor/alpha', 'vendor/beta'];
  const run = runWithResponse(['vendor/beta', 'vendor/alpha'], SYNTHETIC_KEY, null, [script, '--write']);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(readFileSync(dataFile, 'utf8')), expected);
});

// A second --import that wraps the stub of runWithResponse: every request fails, or only those without a key.
const DOWN = ['--import', 'data:text/javascript,globalThis.fetch=async()=>{throw new Error("down")}'];
const PUBLIC_DOWN = ['--import', 'data:text/javascript,const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(!o?.headers?.Authorization)throw new Error("down");return f(u,o)}'];

test('fetch-models exits 1 and writes nothing when no catalogue could be read', () => {
  const { script, dataFile } = scriptCopy();
  const before = readFileSync(dataFile, 'utf8');
  const run = runWithResponse(['vendor/alpha'], SYNTHETIC_KEY, null, [...DOWN, script, '--write']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /Could not read 6 of 6 catalogues: .*groq/);
  assert.doesNotMatch(run.stdout, /No changes/);
  assert.equal(readFileSync(dataFile, 'utf8'), before);
});

test('fetch-models writes what it could read and names the catalogues it could not', () => {
  const { script, dataFile } = scriptCopy();
  const run = runWithResponse(['vendor/alpha'], SYNTHETIC_KEY, null, [...PUBLIC_DOWN, script, '--write']);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Could not read 5 of 6 catalogues: openrouter, /);
  assert.deepEqual(JSON.parse(readFileSync(dataFile, 'utf8')).providers.find((p) => p.slug === 'groq').models_free, ['vendor/alpha']);
});

test('fetch-models skips the OpenRouter aliases that only redirect to another listed model', () => {
  const OPENROUTER = ['--import', `data:text/javascript,const f=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).includes('openrouter.ai')?Response.json({data:[{id:'~vendor/latest:free'},{id:'vendor/alpha:free'}]}):f(u,o)`];
  const run = runWithResponse(['vendor/alpha'], SYNTHETIC_KEY, null, [...OPENROUTER, SCRIPT]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /✓ openrouter: 1 models — vendor\/alpha:free\n/);
});

test('fetch-models leaves out the ModelScope ids served by an external API provider and keeps the rated model', () => {
  const { script, dataFile } = scriptCopy();
  const { model } = JSON.parse(readFileSync(dataFile, 'utf8')).providers.find((p) => p.slug === 'modelscope').model_tier_source;
  // Nine publishers sort before the rated one, and the largest has only external ids: without the rules, neither check holds.
  const ids = ['a/one:auto', 'a/two:DashScope', ...[...'bcdefghi'].map((v) => `a${v}/one`), model];
  const MODELSCOPE = ['--import', `data:text/javascript,const f=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).includes('modelscope')?Response.json({data:${JSON.stringify(ids)}.map(id=>({id}))}):f(u,o)`];
  const run = runWithResponse(['vendor/alpha'], SYNTHETIC_KEY, null, [...MODELSCOPE, script, '--write']);
  assert.equal(run.status, 0, run.stderr);
  const list = JSON.parse(readFileSync(dataFile, 'utf8')).providers.find((p) => p.slug === 'modelscope').models_free;
  assert.equal(list.length, 8);
  assert.ok(list.includes(model), list.join(', '));
  assert.deepEqual(list.filter((id) => id.includes(':')), []);
});

test('fetch-models takes from the NVIDIA catalogue only the models checked as free', () => {
  const NVIDIA = ['--import', `data:text/javascript,const f=globalThis.fetch;globalThis.fetch=async(u,o)=>String(u).includes('nvidia')?Response.json({data:[{id:'bigcode/starcoder2-15b'},{id:'poolside/laguna-xs-2.1'}]}):f(u,o)`];
  const run = runWithResponse(['vendor/alpha'], SYNTHETIC_KEY, null, [...NVIDIA, SCRIPT]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /✓ nvidia-nim: 1 models — poolside\/laguna-xs-2\.1\n/);
});

test('fetch-models refuses a keyed extractor whose env var drifted from the dataset', () => {
  const { script, dataFile } = scriptCopy();
  writeFileSync(dataFile, readFileSync(dataFile, 'utf8').replace(
    '"env_key": "GROQ_API_KEY"', '"env_key": "OTHER_API_KEY"',
  ));
  const run = spawnSync(process.execPath, [script, '--self-test'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
  });
  assert.notEqual(run.status, 0);
  assert.match(`${run.stdout}${run.stderr}`, /groq.*GROQ_API_KEY.*OTHER_API_KEY/);
});

test('fetch-models validates the complete final summary before stdout', () => {
  const key = '1providerswouldchangeRerunwithwritetoapply';
  const run = runWithResponse(['vendor/alpha'], key);
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /1 provider\(s\) would change/);
  assert.match(run.stderr, /Unsafe provider response metadata was rejected/);
});
