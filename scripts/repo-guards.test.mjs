// Guards over the whole repository: what no tracked file may hold and how a temporary directory is made. Moved from
// scripts/build.test.mjs when the website left this repository (#1280). They read the tree of the repository and write
// nothing in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackedFilesOnDisk } from './lib/tracked-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// The one allowed historical address is the one the commit policy already names (Leon's personal-address pair in the
// extra-identities of .github/workflows/commit-policy.yml), read from there so that no other file has to carry it.
const policyAddress = () => {
  const m = readFileSync(join(ROOT, '.github/workflows/commit-policy.yml'), 'utf8')
    .match(/^\s+Leon Marcos <([^>\s@]+@(?!users\.noreply\.github\.com>)[^>\s]+)>$/m);
  assert.ok(m, '.github/workflows/commit-policy.yml names the historical address (Leon Marcos in extra-identities)');
  return m[1];
};

test('tracked files reject personal mailboxes except the verified maintainer policy address', () => {
  // The owner authorized Leon's historical identity in policy/docs only.
  // Contributor records remain login-only; this is not a general email exemption.
  const historicalEmail = policyAddress();
  const policyFiles = new Set([
    'CONTRIBUTING.md', '.github/workflows/commit-policy.yml',
    'scripts/repo-guards.test.mjs',
  ]);
  const personal = /[\w.+-]+@(?:gmail|googlemail|hotmail|outlook|live|yahoo|icloud|proton(?:mail)?|pm)\.[a-z.]+/gi;
  const unexpected = (rel, text) => [...text.matchAll(personal)].some(([email]) =>
    !policyFiles.has(rel) || email !== historicalEmail);
  assert.equal(unexpected('CONTRIBUTING.md', historicalEmail), false);
  assert.equal(unexpected('CONTRIBUTORS.md', historicalEmail), true, 'no contributor-list exception');
  assert.equal(unexpected('CONTRIBUTING.md', historicalEmail.replace(/^[^@]+/, 'someone')), true, 'other addresses still fail inside policy files');
  assert.equal(unexpected('CONTRIBUTING.md', 'prefix' + historicalEmail), true, 'partial address matches are not exempt');
  // Skips tracked files deleted but not yet staged, such as the fragments right after release:prepare.
  const files = trackedFilesOnDisk(ROOT);
  const hits = [];
  for (const rel of files) {
    if (/\.(png|jpe?g|webp|gif|woff2?|ico)$/i.test(rel)) continue;
    if (unexpected(rel, readFileSync(join(ROOT, rel), 'utf8'))) hits.push(rel);
  }
  assert.deepEqual(hits, [], 'files with unapproved personal mailboxes (names only; addresses are never printed)');
});

test('temporary directories are created only through scripts/lib/tmp.mjs', () => {
  const needle = ['mkdtemp', 'Sync'].join('');
  const offenders = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.mjs') && path !== join(ROOT, 'scripts/lib/tmp.mjs') && readFileSync(path, 'utf8').includes(needle)) offenders.push(path);
    }
  };
  walk(join(ROOT, 'scripts'));
  assert.deepEqual(offenders, []);
});
