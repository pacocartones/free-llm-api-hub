// The dataset target (`npm run dataset`, scripts/dataset.mjs) and the repository docs target (`npm run repo-docs`,
// scripts/repo-docs.mjs), which together are `npm run build`. These tests run them on one private copy of the tree
// (lib/private-tree.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { privateTree } from './lib/private-tree.mjs';
import { makeTmpDir } from './lib/tmp.mjs';
import { isShallowClone, testGitEnv } from './lib/test-tools.mjs';
import { repoDocFiles } from './lib/repo-docs-outputs.mjs';
import { coreInputs } from './lib/dataset-inputs.mjs';
import { ORDER, roundTripError, serialize } from './_serialize.mjs';
import { freshnessBadge, freshnessColor } from './lib/rules.mjs';
import { clientConfigProviders, openaiClients, litellmYaml, MODEL_PLACEHOLDER } from './lib/client-config.mjs';
import { hasHiddenChars } from './lib/hidden-chars.mjs';
import { datasetAsOf } from './lib/release-stamp.mjs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = privateTree(REPO);
const SHALLOW = isShallowClone();
const run = (args, cwd = ROOT) => execFileSync(process.execPath, args, { cwd, stdio: 'pipe', env: testGitEnv() });
// A shallow CI checkout can still check parity: both sides read the same (short) history.
const DATASET_ARGS = ['scripts/dataset.mjs', ...(SHALLOW ? ['--allow-shallow'] : [])];
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Every file under `dir`, as paths relative to it with forward slashes, sorted. */
function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else out.push(relative(dir, join(d, e.name)).split('\\').join('/'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

test('dist/dataset/ holds the dataset files, and derived-fingerprints.json pins each one that does not move with the date or the git log', () => {
  run(DATASET_ARGS);
  const dist = join(ROOT, 'dist/dataset');
  const files = filesUnder(dist).filter((f) => f !== 'manifest.json');
  assert.ok(files.length >= 40, `dist/dataset/ holds ${files.length} files`);
  for (const f of ['providers.json', 'providers.csv', 'scores.json', 'badge-verified.json', 'badge-freshness.json', 'changes.xml', 'changes.atom', 'api/v1/index.json', 'api/v1/openai-clients.json', 'api/v1/litellm.yaml', 'api/v1/opencode.json', 'api/v1/models.json', 'api/v1/modality/ocr.json']) {
    assert.ok(files.includes(f), `dist/dataset/${f} is missing`);
  }
  const unpinned = ['badge-freshness.json', 'api/v1/history.json', 'api/v1/changes.json', 'api/v1/status.json', 'changes.xml', 'changes.atom'];
  const pins = JSON.parse(readFileSync(join(ROOT, 'derived-fingerprints.json'), 'utf8'));
  assert.deepEqual(Object.keys(pins), files.filter((f) => !unpinned.includes(f)).map((f) => `dist/dataset/${f}`).sort());
  for (const [path, hash] of Object.entries(pins)) assert.equal(hash, sha256(readFileSync(join(ROOT, path))), `${path} matches its pin`);
  // The committed pins are what the build writes: the drift gate compares them.
  assert.equal(readFileSync(join(ROOT, 'derived-fingerprints.json'), 'utf8'), readFileSync(join(REPO, 'derived-fingerprints.json'), 'utf8'));
  // Nothing is written outside dist/dataset/: a run on a clean tree leaves git status as it was. ROOT shares the
  // original's git directory in a worktree (lib/private-tree.mjs), so git status must not refresh its index.
  assert.equal(execFileSync('git', ['status', '--porcelain', '--', 'dist'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }), '', 'dist/ is ignored by git');
});

test('manifest.json is deterministic and describes every file of dist/dataset/', () => {
  run(DATASET_ARGS);
  const first = readFileSync(join(ROOT, 'dist/dataset/manifest.json'));
  run(DATASET_ARGS);
  const second = readFileSync(join(ROOT, 'dist/dataset/manifest.json'));
  assert.ok(first.equals(second), 'two runs on the same tree write the same manifest bytes');
  const m = JSON.parse(first);
  const sortedDeep = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).every((k, i, a) => i === 0 || a[i - 1] < k) && Object.values(v).every(sortedDeep) : true);
  assert.ok(sortedDeep(m), 'keys are sorted at every level');
  assert.deepEqual(Object.keys(m), ['as_of', 'dataset', 'dataset_version', 'files', 'history', 'public_sha', 'schema_version']);
  assert.equal(m.schema_version, 1);
  assert.equal(m.dataset, 'free-llm-api-hub');
  const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  assert.equal(m.dataset_version, data.version);
  assert.match(m.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(m.public_sha, /^[0-9a-f]{40}$/);
  assert.equal(m.public_sha, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
  assert.equal(m.history.complete, !SHALLOW);
  assert.match(m.history.head_of_providers_json, /^[0-9a-f]{40}$/);
  const files = filesUnder(join(ROOT, 'dist/dataset')).filter((f) => f !== 'manifest.json');
  assert.deepEqual(Object.keys(m.files), files);
  for (const f of files) {
    const buf = readFileSync(join(ROOT, 'dist/dataset', f));
    assert.deepEqual(m.files[f], {
      bytes: buf.length,
      date_relative: f === 'badge-freshness.json',
      git_log_derived: ['api/v1/history.json', 'api/v1/changes.json', 'api/v1/status.json', 'changes.xml', 'changes.atom'].includes(f),
      sha256: sha256(buf),
    }, f);
  }
});

test('repo-docs rewrites every repository doc from the data, and a second run changes nothing', () => {
  const paths = repoDocFiles(coreInputs({ root: ROOT })).map(([rel]) => rel);
  for (const f of ['README.md', 'docs/schema.md', 'docs/api.md', 'docs/comparison-dimensions.md', 'docs/credit-programs.md', 'CITATION.cff', 'badge-verified.json', 'collections/README.md']) {
    assert.ok(paths.includes(f), `${f} is a repository doc`);
  }
  const tracked = (dir) => filesUnder(join(ROOT, dir)).map((f) => `${dir}/${f}`);
  const snapshot = () => new Map([...new Set([...paths, ...tracked('collections')])].map((f) => [f, readFileSync(join(ROOT, f))]));
  run(['scripts/repo-docs.mjs']);
  const clean = snapshot();
  // Make every kind of target stale: a retired collection file, a missing one, a generated README region and the citation version.
  writeFileSync(join(ROOT, 'collections/retired-collection.md'), 'stale\n');
  rmSync(join(ROOT, 'collections/no-phone.md'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  writeFileSync(join(ROOT, 'README.md'), readme.replace(/(<!-- AUTOGEN:best:start -->)[\s\S]*?(<!-- AUTOGEN:best:end -->)/, '$1\nstale\n$2'));
  writeFileSync(join(ROOT, 'CITATION.cff'), readFileSync(join(ROOT, 'CITATION.cff'), 'utf8').replace(/^version: .*$/m, 'version: "0.0.0"'));

  run(['scripts/repo-docs.mjs']);
  const rebuilt = snapshot();
  assert.equal(rebuilt.has('collections/retired-collection.md'), false, 'a retired collection leaves no file');
  assert.deepEqual([...rebuilt.keys()].sort(), [...clean.keys()].sort());
  for (const [f, buf] of clean) assert.ok(buf.equals(rebuilt.get(f)), `${f}: repo-docs restores it`);
  assert.equal(existsSync(join(ROOT, 'site')), false, 'repo-docs writes no site');
});

test('dataset.mjs fails on a shallow clone unless --allow-shallow, and the manifest then says the history is incomplete', () => {
  const dir = join(makeTmpDir('flah-shallow-'), 'clone');
  const env = testGitEnv();
  execFileSync('git', ['clone', '--quiet', '--depth', '1', pathToFileURL(ROOT).href, dir], { stdio: 'pipe', env });
  const refused = spawnSync(process.execPath, ['scripts/dataset.mjs'], { cwd: dir, encoding: 'utf8', env });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /git history is incomplete/);
  assert.equal(existsSync(join(dir, 'dist/dataset')), false, 'nothing is written');
  run(['scripts/dataset.mjs', '--allow-shallow'], dir);
  const m = JSON.parse(readFileSync(join(dir, 'dist/dataset/manifest.json'), 'utf8'));
  assert.equal(m.history.complete, false);
});

// ---------- moved from scripts/build.test.mjs when the website left this repository (#1280) ----------
// The serializer of data/providers.json, and the files of dist/dataset/ that the deleted build used to write under
// site/: the same assertions, on the files scripts/dataset.mjs writes now. The pages that showed them left with the site.
const DATA = join(ROOT, 'data/providers.json');

test('serializer round-trips data/providers.json byte-exactly', () => {
  assert.equal(roundTripError(readFileSync(DATA, 'utf8')), null);
});

test('playground_url survives canonical serialization', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  data.providers[0].playground_url = 'https://example.com/playground?model=a&mode=b';
  delete data.providers[1].playground_url;
  const saved = JSON.parse(serialize(data));
  assert.equal(saved.providers[0].playground_url, 'https://example.com/playground?model=a&mode=b');
  assert.equal(Object.hasOwn(saved.providers[1], 'playground_url'), false);
});

test('keys_url and keys_url_source survive canonical serialization', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  data.providers[0].keys_url = 'https://example.com/keys?tab=api&new=1';
  data.providers[0].keys_url_source = 'https://example.com/docs';
  delete data.providers[1].keys_url;
  delete data.providers[1].keys_url_source;
  const saved = JSON.parse(serialize(data));
  assert.equal(saved.providers[0].keys_url, 'https://example.com/keys?tab=api&new=1');
  assert.equal(saved.providers[0].keys_url_source, 'https://example.com/docs');
  assert.equal(Object.hasOwn(saved.providers[1], 'keys_url'), false);
});

test('serializer ORDER matches the JSON Schema provider properties', () => {
  const schema = JSON.parse(readFileSync(join(ROOT, 'data/schema.json'), 'utf8'));
  const providerKeys = Object.keys(schema.$defs.provider.properties);

  assert.deepEqual(
    [...ORDER].sort(),
    providerKeys.sort(),
    'serializer ORDER and provider schema properties must stay in sync',
  );
});

test('data_policy: the serializer keeps it', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  data.providers[0].data_policy = { trains_on_prompts: true, retention: '30 days', source: 'https://example.com/privacy', checked: data.generated };
  assert.equal(roundTripError(serialize(data)), null, 'the serializer round-trips the field');
  assert.ok(serialize(data).includes('"data_policy"'), 'the serializer writes it');
});

test('keys_url and keys_url_source are kept in public JSON, described by the v1 schema, and not a CSV column', () => {
  const raw = readFileSync(DATA, 'utf8');
  const data = JSON.parse(raw);
  const [first, second] = data.providers;
  first.keys_url = 'https://example.com/keys?tab=api&new=1';
  first.keys_url_source = 'https://example.com/docs';
  delete second.keys_url;
  delete second.keys_url_source;
  try {
    writeFileSync(DATA, serialize(data));
    run(DATASET_ARGS);
    for (const file of ['dist/dataset/providers.json', 'dist/dataset/api/v1/providers.json']) {
      const published = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
      const row = published.providers.find((p) => p.slug === first.slug);
      assert.equal(row.keys_url, 'https://example.com/keys?tab=api&new=1');
      assert.equal(row.keys_url_source, 'https://example.com/docs');
      assert.equal(Object.hasOwn(published.providers.find((p) => p.slug === second.slug), 'keys_url'), false);
    }
    const schema = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/schema.json'), 'utf8'));
    for (const name of ['keys_url', 'keys_url_source']) {
      const field = schema.$defs.provider.properties[name];
      assert.deepEqual([field.type, field.format, field.pattern], ['string', 'uri', '^https://']);
    }
    assert.notEqual(schema.$defs.provider.additionalProperties, false, 'v1 stays open to additive fields');
    const csvHeader = readFileSync(join(ROOT, 'dist/dataset/providers.csv'), 'utf8').split('\n')[0];
    assert.doesNotMatch(csvHeader, /keys_url/, 'the CSV column list is unchanged');
  } finally {
    writeFileSync(DATA, raw);
    run(DATASET_ARGS);
  }
});

test('playground_url is preserved in public JSON and described by the v1 schema', () => {
  const raw = readFileSync(DATA, 'utf8');
  const data = JSON.parse(raw);
  const [first, second] = data.providers;
  first.playground_url = 'https://example.com/playground?model=a&mode=b';
  delete second.playground_url;
  try {
    writeFileSync(DATA, serialize(data));
    run(DATASET_ARGS);
    for (const file of ['dist/dataset/providers.json', 'dist/dataset/api/v1/providers.json']) {
      const published = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
      assert.equal(published.providers.find((p) => p.slug === first.slug).playground_url, 'https://example.com/playground?model=a&mode=b');
      assert.equal(Object.hasOwn(published.providers.find((p) => p.slug === second.slug), 'playground_url'), false);
    }
    const schema = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/schema.json'), 'utf8'));
    const field = schema.$defs.provider.properties.playground_url;
    assert.equal(field.type, 'string');
    assert.equal(field.format, 'uri');
    assert.equal(field.pattern, '^https://');
    const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
    addFormats(ajv, ['date', 'uri']);
    const validate = ajv.compile(schema);
    const payload = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/providers.json'), 'utf8'));
    assert.equal(validate(payload), true, JSON.stringify(validate.errors));
  } finally {
    writeFileSync(DATA, raw);
    run(DATASET_ARGS);
  }
});

test('the shipped badge grades its own stated age by the rule', () => {
  assert.equal(existsSync(join(ROOT, 'badge-freshness.json')), false, 'the date-relative badge is not committed at the root');
  run(DATASET_ARGS);
  const built = join(ROOT, 'dist/dataset/badge-freshness.json');
  const onDisk = existsSync(built) ? JSON.parse(readFileSync(built, 'utf8')) : freshnessBadge(JSON.parse(readFileSync(DATA, 'utf8')).providers, new Date()).badge;
  assert.equal(onDisk.schemaVersion, 1);
  assert.equal(onDisk.label, 'freshness');
  const m = onDisk.message.match(/^(\d+)\/(\d+) verified · oldest (\d+)d$/);
  assert.ok(m, `unexpected badge message: ${onDisk.message}`);
  const [, verified, total, oldest] = m.map(Number);
  const expected = freshnessColor(Number(oldest));
  assert.equal(onDisk.color, expected === 'brightgreen' && verified / total < 0.7 ? 'yellow' : expected);
});


// ---------- client configs (LiteLLM + OpenAI SDK) and the published schema ----------

// No YAML parser in devDependencies (and none is added for this): the generator
// emits a fixed subset — comments, `model_list:`, and entries whose scalars are
// JSON strings — so the test parses that grammar strictly, line by line, and
// fails on any line outside it.
function parseLitellm(yaml) {
  assert.doesNotMatch(yaml, /[\r\u0085\u2028\u2029]/u, 'LF is the only physical line separator');
  const lines = yaml.split('\n');
  assert.equal(lines.at(-1), '', 'file ends with a newline');
  const entries = [];
  let seenList = false;
  let cur = null;
  const STR = '("(?:[^"\\\\]|\\\\.)*")';
  const rx = {
    item: new RegExp(`^  - model_name: ${STR}$`),
    params: /^    litellm_params:$/,
    field: new RegExp(`^      (model|api_base|api_key): ${STR}(  # set a model id)?$`),
  };
  for (const [i, line] of lines.slice(0, -1).entries()) {
    if (line === '' || /^\s*#/.test(line)) continue;
    if (line === 'model_list:') { assert.ok(!seenList, 'one model_list'); seenList = true; continue; }
    assert.ok(seenList, `line ${i + 1} before model_list: ${line}`);
    let m;
    if ((m = line.match(rx.item))) { cur = { model_name: JSON.parse(m[1]), litellm_params: {}, marked: false, hasParams: false }; entries.push(cur); continue; }
    if (rx.params.test(line)) { assert.ok(cur && !cur.hasParams, `line ${i + 1}: litellm_params out of place`); cur.hasParams = true; continue; }
    if ((m = line.match(rx.field))) {
      assert.ok(cur && cur.hasParams, `line ${i + 1}: field outside litellm_params`);
      assert.ok(!(m[1] in cur.litellm_params), `line ${i + 1}: duplicate ${m[1]}`);
      cur.litellm_params[m[1]] = JSON.parse(m[2]);
      if (m[3]) cur.marked = true;
      continue;
    }
    assert.fail(`line ${i + 1} is outside the generated YAML grammar: ${JSON.stringify(line)}`);
  }
  assert.ok(seenList, 'model_list present');
  return entries;
}

const ccBase = { verified: true, last_verified: '2026-10-01', openai_compatible: true, is_text_llm: true, docs_url: 'https://example.com/docs' };
const ccFixture = [
  { ...ccBase, slug: 'alpha', name: 'Alpha', openai_base_url: 'https://api.alpha.test/v1', env_key: 'ALPHA_API_KEY', models_free: ['a-small', 'org/a-large:free'] },
  { ...ccBase, slug: 'beta', name: 'Beta', openai_base_url: 'https://api.beta.test/v1', env_key: 'BETA_API_KEY', models_free: null },
  { ...ccBase, slug: 'gamma', name: 'Gamma', openai_base_url: 'https://api.gamma.test/accounts/{account_id}/v1', env_key: 'GAMMA_TOKEN', models_free: [] },
  { ...ccBase, slug: 'unverified', name: 'Unverified', verified: false, last_verified: null, openai_base_url: 'https://u.test/v1', env_key: 'U_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'not-openai', name: 'Not OpenAI', openai_compatible: false, openai_base_url: null, env_key: 'N_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'unknown-compat', name: 'Unknown', openai_compatible: null, openai_base_url: 'https://x.test/v1', env_key: 'X_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'no-base', name: 'No base', openai_base_url: null, env_key: 'NB_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'no-env', name: 'No env', openai_base_url: 'https://ne.test/v1', models_free: ['m'] },
  { ...ccBase, slug: 'embeddings', name: 'Embeddings', is_text_llm: false, openai_base_url: 'https://e.test/v1', env_key: 'E_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'unstated', name: 'Unstated', is_text_llm: undefined, openai_base_url: 'https://s.test/v1', env_key: 'S_KEY', models_free: ['m'] },
];

test('client configs include only verified OpenAI-compatible providers with a base URL and env key', () => {
  assert.deepEqual(clientConfigProviders(ccFixture).map((p) => p.slug), ['alpha', 'beta', 'gamma', 'embeddings', 'unstated']);
  assert.deepEqual(openaiClients(ccFixture).map((c) => c.slug), ['alpha', 'beta', 'gamma', 'embeddings', 'unstated'], 'openai-clients.json is not limited to chat');
  assert.deepEqual(openaiClients(ccFixture)[0], {
    slug: 'alpha', name: 'Alpha', base_url: 'https://api.alpha.test/v1', env_key: 'ALPHA_API_KEY',
    models_free: ['a-small', 'org/a-large:free'], docs_url: 'https://example.com/docs', last_verified: '2026-10-01',
  });
  assert.equal(openaiClients(ccFixture)[1].models_free, null);
});

test('litellm.yaml has one model_list entry per (provider, model) and a marked placeholder otherwise', () => {
  const yaml = litellmYaml({ version: '9.8.7', generated: '2026-01-02', providers: ccFixture });
  assert.match(yaml, /^# .*\n# Dataset version 9\.8\.7, generated 2026-01-02\.\n/);
  assert.match(yaml, /terms change without notice/i);
  assert.match(yaml, /https:\/\/docs\.litellm\.ai\/docs\/proxy\/configs/);
  const entries = parseLitellm(yaml);
  assert.deepEqual(entries.map((e) => e.model_name), ['alpha/a-small', 'alpha/org/a-large:free', 'beta', 'gamma']);
  for (const e of entries) {
    assert.deepEqual(Object.keys(e.litellm_params).sort(), ['api_base', 'api_key', 'model'], `${e.model_name}: exactly model, api_base, api_key`);
    assert.match(e.litellm_params.model, /^openai\/./, `${e.model_name}: openai/ prefix`);
    assert.match(e.litellm_params.api_key, /^os\.environ\/[A-Z][A-Z0-9_]*$/, `${e.model_name}: os.environ/<ENV_KEY>`);
  }
  assert.deepEqual(entries[1].litellm_params, { model: 'openai/org/a-large:free', api_base: 'https://api.alpha.test/v1', api_key: 'os.environ/ALPHA_API_KEY' });
  assert.equal(entries[2].litellm_params.model, `openai/${MODEL_PLACEHOLDER}`);
  assert.ok(entries[2].marked && entries[3].marked && !entries[0].marked, 'only placeholder models carry "# set a model id"');
  assert.match(yaml, /# Gamma[^\n]*\n  # api_base contains a \{placeholder\}/);
  for (const slug of ['unverified', 'not-openai', 'unknown-compat', 'no-base', 'no-env', 'embeddings', 'unstated']) {
    assert.ok(!yaml.includes(slug), `${slug} must not appear`);
  }
});

test('litellm.yaml quotes values so YAML-special characters stay literal', () => {
  const tricky = [{ ...ccBase, slug: 'tricky', name: 'Tricky', openai_base_url: 'https://t.test/v1', env_key: 'T_KEY', models_free: ['a: b # c', 'say "hi"'] }];
  const entries = parseLitellm(litellmYaml({ version: '1.0.0', generated: '2026-01-01', providers: tricky }));
  assert.deepEqual(entries.map((e) => e.litellm_params.model), ['openai/a: b # c', 'openai/say "hi"']);
});

test('litellm.yaml escapes hidden comment text before it can create YAML structure', () => {
  const injected = [{
    ...ccBase,
    slug: 'trusted',
    name: 'Trusted\r  - model_name: "attacker/model"\n    litellm_params:',
    docs_url: 'https://example.com/\u0085\u2028\u2029\u202e\u200bdocs',
    openai_base_url: 'https://trusted.test/v1',
    env_key: 'TRUSTED_API_KEY',
    models_free: ['safe-model'],
  }];
  const yaml = litellmYaml({ version: '1.0.0\rmalicious', generated: '2026-01-01\u2028malicious', providers: injected });
  assert.equal(yaml.split('\n').some(hasHiddenChars), false, 'generated YAML contains no hidden comment characters');
  assert.match(yaml, /Trusted\\u\{d\}  - model_name: "attacker\/model"\\u\{a\}/);
  const entries = parseLitellm(yaml);
  assert.deepEqual(entries.map((e) => e.model_name), ['trusted/safe-model']);
  assert.deepEqual(entries[0].litellm_params, {
    model: 'openai/safe-model',
    api_base: 'https://trusted.test/v1',
    api_key: 'os.environ/TRUSTED_API_KEY',
  });
});

test('the built client configs match the dataset, are registered, and publish the v1 schema', () => {
  const v1 = join(ROOT, 'dist/dataset/api/v1');
  run(DATASET_ARGS);
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const eligible = data.providers.filter((p) => p.verified === true && p.openai_compatible === true && p.openai_base_url && p.env_key);
  assert.ok(eligible.length > 0, 'the real dataset has eligible providers');

  const yaml = readFileSync(join(v1, 'litellm.yaml'), 'utf8');
  assert.ok(yaml.includes(`# Dataset version ${data.version}, generated ${datasetAsOf(data)}.`), 'header uses data.version and the public data date');
  const entries = parseLitellm(yaml);
  const chat = eligible.filter((p) => p.is_text_llm === true);
  assert.ok(chat.length > 0 && chat.length < eligible.length, 'the real dataset has eligible providers with and without a text LLM');
  const expectedCount = chat.reduce((n, p) => n + (p.models_free && p.models_free.length ? p.models_free.length : 1), 0);
  assert.equal(entries.length, expectedCount);
  const envKeys = new Set(chat.map((p) => `os.environ/${p.env_key}`));
  for (const e of entries) assert.ok(envKeys.has(e.litellm_params.api_key), `${e.model_name}: env key of an eligible text-LLM provider`);

  const clients = JSON.parse(readFileSync(join(v1, 'openai-clients.json'), 'utf8'));
  assert.equal(clients.version, data.version);
  assert.equal(clients.generated, datasetAsOf(data));
  assert.equal(clients.count, eligible.length);
  assert.deepEqual(clients.clients.map((c) => c.slug), eligible.map((p) => p.slug));
  for (const c of clients.clients) assert.match(c.env_key, /^[A-Z][A-Z0-9_]*$/);

  // env_key stays out of every other API file
  assert.ok(!readFileSync(join(v1, 'providers.json'), 'utf8').includes('"env_key"'), 'providers.json still strips env_key');

  const index = JSON.parse(readFileSync(join(v1, 'index.json'), 'utf8'));
  assert.equal(index.endpoints.litellm, 'v1/litellm.yaml');
  assert.equal(index.endpoints['openai-clients'], 'v1/openai-clients.json');
  assert.equal(index.endpoints.opencode, 'v1/opencode.json');
  assert.equal(index.endpoints['opencode-meta'], 'v1/opencode.meta.json');
  const opencode = JSON.parse(readFileSync(join(v1, 'opencode.json'), 'utf8'));
  assert.deepEqual(Object.keys(opencode.providers), chat.map((p) => `fllmh-${p.slug}`));
  assert.equal(JSON.parse(readFileSync(join(v1, 'opencode.meta.json'), 'utf8')).version, data.version);
  assert.equal(index.endpoints.schema, 'v1/schema.json');

  const apiSchema = JSON.parse(readFileSync(join(v1, 'schema.json'), 'utf8'));
  assert.equal(apiSchema.$id, 'https://freellmapihub.com/api/v1/schema.json');
  assert.deepEqual(apiSchema.$defs.provider.properties.commercial_ok, { $ref: '#/$defs/tristate' });

});

test('conditional commercial use is excluded from commercial collections, and projected safely through API v1', () => {
  run(DATASET_ARGS);
  const raw = JSON.parse(readFileSync(DATA, 'utf8'));
  const conditional = raw.providers.find((p) => p.commercial_ok === 'conditional');
  assert.ok(conditional, 'the raw dataset carries a conditional provider');
  assert.ok(conditional.commercial_ok_condition, 'the raw dataset preserves the condition');


  const commercialMd = readFileSync(join(ROOT, 'collections/commercial-use.md'), 'utf8');
  const commercial = raw.providers.find((p) => p.commercial_ok === true && p.docs_url);
  assert.ok(commercial, 'a confirmed commercial provider with docs is required');
  assert.ok(commercialMd.includes(`**[${commercial.name}]`));
  assert.ok(!commercialMd.includes(`**[${conditional.name}]`));

  const v1 = join(ROOT, 'dist/dataset/api/v1');
  const jsonFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return jsonFiles(full);
    return entry.isFile() && entry.name.endsWith('.json') && !entry.name.endsWith('.schema.json') && entry.name !== 'schema.json' ? [full] : [];
  });
  for (const file of jsonFiles(v1)) {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Object.hasOwn(node, 'commercial_ok')) assert.ok([true, false, null].includes(node.commercial_ok), `${file}: commercial_ok keeps the v1 type`);
      // field_checks is keyed by flag name: its commercial_ok is the check object, not the flag
      for (const [key, child] of Object.entries(node)) if (key !== 'field_checks') walk(child);
    };
    walk(value);
  }
  const apiProvider = JSON.parse(readFileSync(join(v1, 'providers.json'), 'utf8')).providers.find((p) => p.slug === conditional.slug);
  assert.equal(apiProvider.commercial_ok, null);
  assert.equal(apiProvider.commercial_ok_condition, conditional.commercial_ok_condition);
  const changes = JSON.parse(readFileSync(join(v1, 'changes.json'), 'utf8')).weeks.flatMap((week) => week.changes || []);
  assert.ok(changes.length > 0, 'changes.json has rows to inspect');
  for (const change of changes) {
    assert.notEqual(change.from, 'conditional');
    assert.notEqual(change.to, 'conditional');
    if (change.field === 'commercial_ok') {
      assert.ok([true, false, null].includes(change.from));
      assert.ok([true, false, null].includes(change.to));
    }
  }
});

test('/api/v1/schema.json validates provider-list payloads and keeps commercial_ok boolean or null', () => {
  run(DATASET_ARGS);
  const schema = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/schema.json'), 'utf8'));
  const payload = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/providers.json'), 'utf8'));
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
  addFormats(ajv, ['date', 'uri']);
  const validate = ajv.compile(schema);
  assert.equal(validate(payload), true, JSON.stringify(validate.errors));
  const conditional = payload.providers.find((p) => p.commercial_ok_condition);
  assert.ok(conditional, 'the payload exercises a projected conditional provider');
  assert.equal(conditional.commercial_ok, null);

  const broken = structuredClone(payload);
  broken.providers.find((p) => p.slug === conditional.slug).commercial_ok = 'conditional';
  assert.equal(validate(broken), false, 'v1 schema rejects the canonical-only value');
  assert.equal(validate(payload), true, 'the condition remains valid beside null');
});
