// Tests for release-prepare.mjs --collect (collectOnly) in an isolated temporary directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { makeTmpDir } from './lib/tmp.mjs';
import { FRAGMENT_DIR } from './lib/changelog-fragments.mjs';
import { collectOnly, prepareRelease } from './release-prepare.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const BASE_LOG = `# Changelog

Intro.

## [Unreleased]

### Fixed

- Existing entry (#1).

## [1.0.0] — 2026-11-01

Summary.
`;

function setupDir(files = {}) {
  const dir = makeTmpDir('release-prepare-collect-');
  mkdirSync(join(dir, FRAGMENT_DIR), { recursive: true });
  writeFileSync(join(dir, 'CHANGELOG.md'), BASE_LOG);
  writeFileSync(join(dir, FRAGMENT_DIR, '.gitkeep'), '');
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, FRAGMENT_DIR, name), content);
  }
  return dir;
}

test('collectOnly orders fragments alphabetically and preserves "Thanks @user" lines', () => {
  const dir = setupDir({
    'z-second.md': '### Fixed\n\n- Second fix (#20). Thanks @bob.\n',
    'a-first.md': '### Fixed\n\n- First fix (#10). Thanks @alice.\n',
  });
  const moved = collectOnly(dir);
  assert.deepEqual(moved, ['a-first.md', 'z-second.md']);
  const log = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(
    log.includes(
      '### Fixed\n\n- Existing entry (#1).\n- First fix (#10). Thanks @alice.\n- Second fix (#20). Thanks @bob.\n',
    ),
    log,
  );
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, 'a-first.md')), false);
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, 'z-second.md')), false);
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, '.gitkeep')), true);
});

test('collectOnly handles a fragment containing multiple ### headings in release order', () => {
  const dir = setupDir({
    'multi.md': '### Fixed\n\n- Fix entry (#30).\n\n### Added\n\n- New feature (#31).\n',
  });
  assert.deepEqual(collectOnly(dir), ['multi.md']);
  const log = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(
    log.includes(
      '## [Unreleased]\n\n### Added\n\n- New feature (#31).\n\n### Fixed\n\n- Existing entry (#1).\n- Fix entry (#30).\n',
    ),
    log,
  );
});

test('collectOnly is a no-op when changes/unreleased/ has no fragments', () => {
  const dir = setupDir();
  assert.deepEqual(collectOnly(dir), []);
  assert.equal(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), BASE_LOG);
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, '.gitkeep')), true);
});

// A release tree that is a git repository whose first-parent history merged pull requests #7 and #8.
function releaseRepo(fragments, { git: withGit = true } = {}) {
  const dir = setupDir(fragments);
  mkdirSync(join(dir, 'data'));
  for (const f of ['data/providers.json', 'package.json', 'package-lock.json']) copyFileSync(join(ROOT, f), join(dir, f));
  if (withGit) {
    const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env,
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com' } });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'Merge pull request #7 from someone/branch');
    git('commit', '-q', '--allow-empty', '-m', 'A squash merge (#8)');
  }
  const { version } = JSON.parse(readFileSync(join(dir, 'data/providers.json'), 'utf8'));
  const [maj, min] = version.split('.').map(Number);
  return { dir, next: `${maj}.${min + 1}.0` };
}

test('release:prepare warns about entries that cite only issue numbers and still prepares the release', () => {
  const { dir, next } = releaseRepo({
    'cited.md': '### Fixed\n\n- Cites a merged pull request (#7, #3).\n',
    'issue-only.md': '### Added\n\n- Cites an issue only (#3).\n- Cites the squash merge (#8).\n',
  });
  const r = prepareRelease(next, { root: dir, date: new Date().toISOString().slice(0, 10) });
  assert.deepEqual(r.issueOnly, ['issue-only.md: Cites an issue only (#3).… (#3)']);
  assert.deepEqual(r.fragments, ['cited.md', 'issue-only.md']);
  assert.match(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), /- Cites an issue only \(#3\)\./);
});

test('release:prepare lists nothing without git history to compare with', () => {
  const { dir, next } = releaseRepo({ 'issue-only.md': '### Added\n\n- Cites an issue only (#3).\n' }, { git: false });
  assert.deepEqual(prepareRelease(next, { root: dir, date: new Date().toISOString().slice(0, 10) }).issueOnly, []);
});

test('release:prepare refuses an entry of more than 600 characters, writing nothing', () => {
  const { dir, next } = releaseRepo({ 'long.md': `### Fixed\n\n- Too long ${'x'.repeat(586)} (#7).\n` }, { git: false });
  const data = readFileSync(join(dir, 'data/providers.json'), 'utf8');
  assert.throws(() => prepareRelease(next, { root: dir, date: new Date().toISOString().slice(0, 10) }), /long\.md: entry "Too long x+ \(#7\)\.…" has 601 characters, more than 600/);
  assert.equal(readFileSync(join(dir, 'data/providers.json'), 'utf8'), data);
  assert.ok(existsSync(join(dir, FRAGMENT_DIR, 'long.md')));
});
