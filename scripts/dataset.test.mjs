// The dataset target (`npm run dataset`, scripts/dataset.mjs) and the repository docs target (`npm run repo-docs`,
// scripts/repo-docs.mjs) write the same bytes as build.mjs: both run the code build.mjs calls (lib/dataset-outputs.mjs,
// lib/repo-docs-outputs.mjs). These tests run all three on one private copy of the tree (lib/private-tree.mjs) and compare.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { privateTree } from './lib/private-tree.mjs';
import { makeTmpDir } from './lib/tmp.mjs';
import { testGitEnv } from './lib/test-tools.mjs';
import { repoDocFiles } from './lib/repo-docs-outputs.mjs';
import { coreInputs } from './lib/dataset-inputs.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = privateTree(REPO);
const SHALLOW = (() => { try { return execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: REPO, encoding: 'utf8' }).trim() === 'true'; } catch { return false; } })();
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

test('every file of dist/dataset/ is byte for byte the site/ file build.mjs writes at the same path', () => {
  run(['scripts/build.mjs']);
  run(DATASET_ARGS);
  const dist = join(ROOT, 'dist/dataset');
  const files = filesUnder(dist).filter((f) => f !== 'manifest.json');
  assert.ok(files.length >= 40, `dist/dataset/ holds ${files.length} files`);
  for (const f of ['providers.json', 'providers.csv', 'scores.json', 'badge-verified.json', 'badge-freshness.json', 'changes.xml', 'changes.atom', 'api/v1/index.json', 'api/v1/openai-clients.json', 'api/v1/litellm.yaml', 'api/v1/opencode.json', 'api/v1/models.json', 'api/v1/modality/ocr.json']) {
    assert.ok(files.includes(f), `dist/dataset/${f} is missing`);
  }
  for (const f of files) {
    assert.ok(existsSync(join(ROOT, 'site', f)), `site/${f} is not written by build.mjs`);
    assert.ok(readFileSync(join(dist, f)).equals(readFileSync(join(ROOT, 'site', f))), `dist/dataset/${f} differs from site/${f}`);
  }
  // Every file build.mjs writes under site/api/ is a dataset file (the /api/ page itself is the site's).
  const api = filesUnder(join(ROOT, 'site/api')).filter((f) => f !== 'index.html').map((f) => `api/${f}`);
  assert.deepEqual(api, files.filter((f) => f.startsWith('api/')));
  // manifest.json is a check file of dist/dataset/, not a URL of the site.
  assert.equal(existsSync(join(ROOT, 'site/manifest.json')), false);
  // Nothing is written outside dist/dataset/: a run on a clean tree leaves git status as it was.
  const status = execFileSync('git', ['status', '--porcelain', '--', 'dist'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(status, '', 'dist/ is ignored by git');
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

test('repo-docs writes exactly what build.mjs writes for the repository docs, without building the site', () => {
  const paths = repoDocFiles(coreInputs({ root: ROOT })).map(([rel]) => rel);
  for (const f of ['README.md', 'docs/schema.md', 'docs/api.md', 'docs/comparison-dimensions.md', 'docs/credit-programs.md', 'CITATION.cff', 'badge-verified.json', 'collections/README.md']) {
    assert.ok(paths.includes(f), `${f} is a repository doc`);
  }
  // Make every kind of target stale first: a retired collection file, a generated README region and the citation version.
  writeFileSync(join(ROOT, 'collections/retired-collection.md'), 'stale\n');
  rmSync(join(ROOT, 'collections/no-phone.md'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  writeFileSync(join(ROOT, 'README.md'), readme.replace(/(<!-- AUTOGEN:best:start -->)[\s\S]*?(<!-- AUTOGEN:best:end -->)/, '$1\nstale\n$2'));
  writeFileSync(join(ROOT, 'CITATION.cff'), readFileSync(join(ROOT, 'CITATION.cff'), 'utf8').replace(/^version: .*$/m, 'version: "0.0.0"'));
  const siteMarker = join(ROOT, 'site/api/v1/index.json');
  rmSync(siteMarker, { force: true });

  run(['scripts/repo-docs.mjs']);
  assert.equal(existsSync(siteMarker), false, 'repo-docs builds no part of the site');
  const tracked = (dir) => filesUnder(join(ROOT, dir)).map((f) => `${dir}/${f}`);
  const fromRepoDocs = new Map([...new Set([...paths, ...tracked('collections')])].map((f) => [f, readFileSync(join(ROOT, f))]));
  assert.equal(fromRepoDocs.has('collections/retired-collection.md'), false, 'a retired collection leaves no file');

  run(['scripts/build.mjs']);
  const fromBuild = new Map([...new Set([...paths, ...tracked('collections')])].map((f) => [f, readFileSync(join(ROOT, f))]));
  assert.deepEqual([...fromBuild.keys()].sort(), [...fromRepoDocs.keys()].sort());
  for (const [f, buf] of fromBuild) assert.ok(buf.equals(fromRepoDocs.get(f)), `${f}: build.mjs and repo-docs differ`);
  assert.ok(existsSync(siteMarker), 'build.mjs writes the site');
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
