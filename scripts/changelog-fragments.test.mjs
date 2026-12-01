// Changelog fragments (changes/unreleased/*.md) and the release preparation that collects them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import { collectFragments, fragmentErrors, issueOnlyEntries, mergedPullRequests, readFragments, uncitedEntries, FRAGMENT_DIR } from './lib/changelog-fragments.mjs';
import { prepareRelease, collectOnly, semverGreater } from './release-prepare.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LOG = `# Changelog\n\nIntro.\n\n## [Unreleased]\n\n### Changed and fixed\n\n- Existing entry (#1).\n\n## [1.0.0] — 2026-11-01\n\nSummary.\n\n### Added\n\n- First (#0).\n`;
const frag = (name, text) => ({ name, text });

test('every committed fragment is valid', () => {
  const errors = readFragments(ROOT).flatMap((f) => fragmentErrors(f.name, f.text));
  assert.deepEqual(errors, []);
});

test('fragment rules: a known ### section with "- " entries, and a plain file name', () => {
  assert.deepEqual(fragmentErrors('modal-terms.md', '### Changed and fixed\n\n- Modal re-verified (#688). Thanks @someone.\n'), []);
  assert.deepEqual(fragmentErrors('two.md', '### Added\n\n- A.\n\n### Removed\n\n- B.\n  continued\n'), []);
  assert.match(fragmentErrors('Bad Name.md', '### Added\n\n- A.\n').join(), /lowercase letters/);
  assert.match(fragmentErrors('x.md', '- no heading\n').join(), /start with a section heading/);
  assert.match(fragmentErrors('x.md', '### Fixed\n\n- A.\n').join(), /unknown section "### Fixed"/);
  assert.match(fragmentErrors('x.md', '### Added\n\nprose only\n').join(), /at least one entry/);
  assert.match(fragmentErrors('x.md', '### Added\n\n- A.\n\n### Added\n\n- B.\n').join(), /appears twice/);
  assert.match(fragmentErrors('x.md', '### Added\n\n- A.\n## [9.9.9]\n').join(), /only "### " headings/);
});

test('collect: fragments join their section after the existing entries, sections in release order', () => {
  const out = collectFragments(LOG, [
    frag('b.md', '### Changed and fixed\n\n- From b (#3).\n'),
    frag('a.md', '### Added\n\n- From a (#2).\n\n### Changed and fixed\n\n- Also a (#2).\n'),
  ]);
  assert.equal(out, `# Changelog\n\nIntro.\n\n## [Unreleased]\n\n### Added\n\n- From a (#2).\n\n### Changed and fixed\n\n- Existing entry (#1).\n- Also a (#2).\n- From b (#3).\n\n## [1.0.0] — 2026-11-01\n\nSummary.\n\n### Added\n\n- First (#0).\n`);
  assert.equal(collectFragments(LOG, []), LOG, 'nothing to collect leaves the file byte-identical');
});

test('collect for a release: Unreleased becomes the version, a new empty Unreleased stays on top', () => {
  const out = collectFragments(LOG, [frag('a.md', '### Removed\n\n- Gone (#4).\n')], { version: '1.1.0', date: '2026-11-25' });
  assert.match(out, /## \[Unreleased\]\n\n## \[1\.1\.0\] — 2026-11-25\n\n### Changed and fixed\n\n- Existing entry \(#1\)\.\n\n### Removed\n\n- Gone \(#4\)\.\n\n## \[1\.0\.0\]/);
  assert.throws(() => collectFragments(LOG, [], { version: '1.0.0', date: '2026-11-25' }), /already has a section/);
  assert.throws(() => collectFragments(LOG, [frag('x.md', 'nope')]), /start with a section heading/);
  assert.throws(() => collectFragments('# No unreleased\n', []), /no "## \[Unreleased\]"/);
});

test('semverGreater compares numerically', () => {
  assert.equal(semverGreater('2.10.0', '2.9.9'), true);
  assert.equal(semverGreater('2.14.2', '2.14.2'), false);
  assert.equal(semverGreater('2.14.1', '2.14.2'), false);
});

function tree() {
  const dir = makeTmpDir('release-prepare-');
  mkdirSync(join(dir, 'data'));
  mkdirSync(join(dir, FRAGMENT_DIR), { recursive: true });
  for (const f of ['data/providers.json', 'package.json', 'package-lock.json']) copyFileSync(join(ROOT, f), join(dir, f));
  writeFileSync(join(dir, 'CHANGELOG.md'), LOG);
  writeFileSync(join(dir, FRAGMENT_DIR, '.gitkeep'), '');
  writeFileSync(join(dir, FRAGMENT_DIR, 'some-fix.md'), '### Changed and fixed\n\n- A fix (#9).\n');
  return dir;
}

test('release:prepare sets version and stamp everywhere and collects the fragments', () => {
  const dir = tree();
  const before = JSON.parse(readFileSync(join(dir, 'data/providers.json'), 'utf8'));
  const [maj, min] = before.version.split('.').map(Number);
  const next = `${maj}.${min + 1}.0`;
  const today = new Date().toISOString().slice(0, 10);
  const r = prepareRelease(next, { root: dir, date: today });
  assert.deepEqual(r.fragments, ['some-fix.md']);
  const raw = readFileSync(join(dir, 'data/providers.json'), 'utf8');
  const after = JSON.parse(raw);
  assert.equal(after.version, next);
  assert.equal(after.generated, today);
  assert.deepEqual(after.providers, before.providers, 'no provider changes');
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version, next);
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, next);
  assert.equal(lock.packages[''].version, next);
  const log = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(log.includes(`## [Unreleased]\n\n## [${next}] — ${today}\n\n### Changed and fixed\n\n- Existing entry (#1).\n- A fix (#9).\n`), log);
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, 'some-fix.md')), false, 'collected fragments are removed');
  assert.equal(existsSync(join(dir, FRAGMENT_DIR, '.gitkeep')), true);
});

test('uncitedEntries lists the entries of a fragment that cite no pull request (RELEASING.md rule 5)', () => {
  assert.deepEqual(uncitedEntries('x.md', '### Added\n\n- Cited (#688).\n- Not cited at all.\n'), ['x.md: Not cited at all.…']);
  assert.deepEqual(uncitedEntries('y.md', '### Changed and fixed\n\n- A long entry\n  continued (#1234).\n'), [], 'a number on a continuation line counts');
});

test('release:prepare refuses a fragment entry that cites no pull request, writing nothing', () => {
  const dir = tree();
  writeFileSync(join(dir, FRAGMENT_DIR, 'no-number.md'), '### Added\n\n- Something new.\n');
  const data = readFileSync(join(dir, 'data/providers.json'), 'utf8');
  const { version } = JSON.parse(data);
  const [maj, min] = version.split('.').map(Number);
  const today = new Date().toISOString().slice(0, 10);
  assert.throws(() => prepareRelease(`${maj}.${min + 1}.0`, { root: dir, date: today }), /must cite its pull request[\s\S]*no-number\.md: Something new/);
  assert.equal(readFileSync(join(dir, 'data/providers.json'), 'utf8'), data);
  assert.ok(existsSync(join(dir, FRAGMENT_DIR, 'no-number.md')));
});

test('release:prepare refuses a version that does not grow or a stamp older than the data, writing nothing', () => {
  const dir = tree();
  const data = readFileSync(join(dir, 'data/providers.json'), 'utf8');
  const { version } = JSON.parse(data);
  assert.throws(() => prepareRelease(version, { root: dir }), /must be greater/);
  assert.throws(() => prepareRelease('999.0.0', { root: dir, date: '2000-01-01' }), /older than/);
  assert.throws(() => prepareRelease('999.0.0', { root: dir, date: '2999-01-01' }), /after today/);
  assert.equal(readFileSync(join(dir, 'data/providers.json'), 'utf8'), data);
  assert.ok(existsSync(join(dir, FRAGMENT_DIR, 'some-fix.md')));
});

test('changelog:collect moves fragments under Unreleased without a release', () => {
  const dir = tree();
  assert.deepEqual(collectOnly(dir), ['some-fix.md']);
  assert.match(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), /## \[Unreleased\]\n\n### Changed and fixed\n\n- Existing entry \(#1\)\.\n- A fix \(#9\)\.\n\n## \[1\.0\.0\]/);
});

test('loose text under a ### heading is an error naming the file and its first words', () => {
  const loose = /x\.md: section "### Added" has text that is neither an entry \("- "\) nor an indented continuation of one: "This paragraph is not an entry\.…"/;
  assert.match(fragmentErrors('x.md', '### Added\n\nThis paragraph is not an entry.\n\n- A (#1).\n').join('\n'), loose, 'before the entries');
  assert.match(fragmentErrors('x.md', '### Added\n\n- A (#1).\n\nThis paragraph is not an entry.\n\n- B (#2).\n').join('\n'), loose, 'between entries');
  assert.match(fragmentErrors('x.md', '### Added\n\n- A (#1).\n\nThis paragraph is not an entry.\n').join('\n'), loose, 'after the entries');
  assert.match(fragmentErrors('x.md', '### Added\n\n- A (#1).\nThis paragraph is not an entry.\n').join('\n'), loose, 'a line right after an entry that is not indented');
  assert.match(fragmentErrors('x.md', '### Added\n\n  This paragraph is not an entry.\n- A (#1).\n').join('\n'), loose, 'an indented line before the first entry');
  assert.equal(fragmentErrors('x.md', '### Added\n\n- A (#1).\n\nOne paragraph\nover two lines.\n').length, 1, 'one error per paragraph');
  assert.match(fragmentErrors('two.md', '### Added\n\n- A (#1).\n\n### Removed\n\n- B (#2).\n\nTrailing words here.\n').join('\n'), /two\.md: section "### Removed" has text[^\n]*"Trailing words here\.…"/);
});

test('wrapped entries are not loose text', () => {
  assert.deepEqual(fragmentErrors('x.md', '### Changed and fixed\n\n- A long entry that wraps\n  onto a second line (#1).\n- Another one\n    indented further,\n  and back (#2). Thanks @someone.\n\n- After a blank line\n  still wrapped (#3).\n'), []);
});

test('issueOnlyEntries lists the entries none of whose numbers is a merged pull request', () => {
  const prs = new Set([10, 20]);
  const text = '### Changed and fixed\n\n- Cites the pull request (#10).\n- Cites an issue and the pull request (#5, #20).\n- Cites only an issue (#5).\n- Cites two issues\n  across lines (#6, #7).\n- Cites nothing.\n';
  assert.deepEqual(issueOnlyEntries('x.md', text, prs), ['x.md: Cites only an issue (#5).… (#5)', 'x.md: Cites two issues across lines (#6, #7).… (#6, #7)']);
  assert.deepEqual(issueOnlyEntries('x.md', text, null), [], 'no history, no warning');
});

function gitFixture() {
  const cwd = makeTmpDir('changelog-prs-');
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: { ...process.env,
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com' } }).trim();
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'baseline');
  git('commit', '-q', '--allow-empty', '-m', 'Squashed change (#12)');
  git('commit', '-q', '--allow-empty', '-m', 'Mentions (#13) in the middle of the subject');
  git('switch', '-q', '-c', 'side');
  git('commit', '-q', '--allow-empty', '-m', 'Side commit (#99)');
  git('switch', '-q', 'main');
  git('merge', '-q', '--no-ff', 'side', '-m', 'Merge pull request #14 from someone/side');
  return { cwd, git };
}

test('mergedPullRequests reads the first-parent history: merge commits and a final (#N), nothing else', () => {
  const { cwd } = gitFixture();
  assert.deepEqual([...mergedPullRequests(cwd)].sort((a, b) => a - b), [12, 14]);
});

test('mergedPullRequests is null with no git repository or a shallow clone', () => {
  assert.equal(mergedPullRequests(makeTmpDir('changelog-no-git-')), null);
  const { cwd } = gitFixture();
  const shallow = join(makeTmpDir('changelog-shallow-'), 'clone');
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${cwd}`, shallow]);
  assert.equal(mergedPullRequests(shallow), null);
});
