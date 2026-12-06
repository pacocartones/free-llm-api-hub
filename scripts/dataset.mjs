#!/usr/bin/env node
// `npm run dataset`: writes the dataset to dist/dataset/, at the paths the site serves it (providers.json, providers.csv,
// scores.json, the badges, changes.xml, changes.atom and every file of api/v1/), with the functions of
// lib/dataset-outputs.mjs. It builds no page. Outside dist/dataset/ it writes one file, derived-fingerprints.json at the
// root: the sha256 of every file of the dataset that depends on the tree alone, committed so the drift gate
// (scripts/check-generated.mjs) sees a change to any of them although dist/ is ignored.
//
// Next to the files, manifest.json says what was built: the dataset version and date, the commit, whether the git
// history was complete, and the sha256 and size of every file. It is deterministic for a given tree and history (no build
// time, sorted keys) and is not a URL of the site. Several files are mined from the git log of data/providers.json
// (history.json, changes.json, status.json and the feeds), so a shallow clone would publish them silently shrunk:
// the script fails on one unless --allow-shallow is passed, and the manifest then says history.complete: false.
//
//   node scripts/dataset.mjs [--allow-shallow]

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { datasetInputs } from './lib/dataset-inputs.mjs';
import { writeDatasetFiles, datasetManifest, datasetFingerprints } from './lib/dataset-outputs.mjs';

export const DATASET_DIR = 'dist/dataset';
export const FINGERPRINTS = 'derived-fingerprints.json';

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** Whether the clone has its whole history: false for a shallow clone, and when git cannot answer. */
export function historyComplete(root) {
  try {
    return git(root, ['rev-parse', '--is-shallow-repository']) === 'false';
  } catch {
    return false;
  }
}

/** Writes dist/dataset/ under `root` and returns its manifest text. Throws on an incomplete history unless allowShallow. */
export function buildDataset(root, { allowShallow = false } = {}) {
  const complete = historyComplete(root);
  if (!complete && !allowShallow) {
    throw new Error('the git history is incomplete (a shallow clone, or no git): history.json, changes.json, status.json and the change feeds would be published shrunk. Run `git fetch --unshallow`, or pass --allow-shallow to build them anyway.');
  }
  let publicSha = null;
  let headOfProvidersJson = null;
  try {
    publicSha = git(root, ['rev-parse', 'HEAD']);
    headOfProvidersJson = git(root, ['log', '-1', '--format=%H', '--', 'data/providers.json']) || null;
  } catch { /* no git: both stay null, and history.complete is false */ }
  const inputs = datasetInputs({ root });
  const out = join(root, DATASET_DIR);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = writeDatasetFiles(out, inputs);
  const manifest = datasetManifest({ files, data: inputs.data, asOf: inputs.asOf, publicSha, historyComplete: complete, headOfProvidersJson });
  writeFileSync(join(out, 'manifest.json'), manifest);
  writeFileSync(join(root, FINGERPRINTS), datasetFingerprints(files, `${DATASET_DIR}/`));
  return { files, manifest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--allow-shallow');
  if (unknown.length) {
    console.error(`dataset: unknown argument ${unknown[0]}\nusage: node scripts/dataset.mjs [--allow-shallow]`);
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    const { files } = buildDataset(root, { allowShallow: args.includes('--allow-shallow') });
    console.log(`Dataset: ${files.length} files and manifest.json in ${DATASET_DIR}/`);
  } catch (error) {
    console.error('✗ dataset: ' + error.message);
    process.exit(1);
  }
}
