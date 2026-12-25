import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';

const SCRIPT = fileURLToPath(new URL('./fetch-models.mjs', import.meta.url));
const SYNTHETIC_KEY = 'sk-SYNTHETIC1234567890z';

// A tree with only the script, the modules it imports and the dataset, so a run can write without touching the checkout.
function scriptCopy() {
  const root = makeTmpDir('flah-fetch-models-copy-');
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(root, 'data'));
  for (const name of [
    'scripts/fetch-models.mjs', 'scripts/_serialize.mjs', 'scripts/lib/key-hosts.mjs', 'scripts/lib/provider-output-safety.mjs', 'scripts/lib/bounded-read.mjs', 'data/providers.json',
  ]) cpSync(new URL(`../${name}`, import.meta.url), join(root, name));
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
