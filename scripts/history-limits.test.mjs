import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { makeTmpDir } from './lib/tmp.mjs';
import { testGitEnv } from './lib/test-tools.mjs';
import { mineHistoryAndSnapshots } from './lib/history.mjs';

// The limits of the git miner (scripts/lib/history.mjs): an output larger than the old 40 MiB limit is read in full,
// an output larger than the limit given throws instead of publishing an empty history, and only "no git history to
// read" (git missing, not a work tree, no commit) degrades to the empty history. Every repository here is a throwaway
// one in a temporary directory; none of these tests reads the real repository.

const EMPTY = { historyBySlug: {}, monthEnd: {} };
const HISTORY_MJS = new URL('./lib/history.mjs', import.meta.url).href;

const gitIn = (cwd) => (date, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024, env: testGitEnv({ ...process.env,
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com',
  GIT_AUTHOR_DATE: `${date}T10:00:00Z`, GIT_COMMITTER_DATE: `${date}T10:00:00Z` }) }).trim();

// A repository whose data/providers.json goes through four revisions: alpha added, alpha's rate limits changed and
// beta added, beta's catch changed, gamma added. `padding` (a top-level field the miner ignores) sets each blob's size.
function providersRepo({ padding = 0, file = true } = {}) {
  const cwd = makeTmpDir('history-limits-');
  const git = gitIn(cwd);
  git('2026-10-01', 'init', '-q');
  git('2026-10-01', 'symbolic-ref', 'HEAD', 'refs/heads/main');
  mkdirSync(join(cwd, 'data'));
  const revisions = [
    ['2026-10-01', [{ slug: 'alpha', rate_limits: '10 rpm', notes: 'none' }]],
    ['2026-10-15', [{ slug: 'alpha', rate_limits: '20 rpm', notes: 'none' }, { slug: 'beta', rate_limits: '5 rpm', notes: 'none' }]],
    ['2026-11-02', [{ slug: 'alpha', rate_limits: '20 rpm', notes: 'none' }, { slug: 'beta', rate_limits: '5 rpm', notes: 'card needed' }]],
    ['2026-11-20', [{ slug: 'alpha', rate_limits: '20 rpm', notes: 'none' }, { slug: 'beta', rate_limits: '5 rpm', notes: 'card needed' }, { slug: 'gamma', rate_limits: '1 rpm', notes: 'none' }]],
  ];
  // Built once per repository: the padding is the same in every revision (git stores it once, compressed, so even a
  // large blob costs little), and each blob still differs through its providers.
  const pad = 'x'.repeat(padding);
  for (const [i, [date, providers]] of revisions.entries()) {
    const path = file ? 'data/providers.json' : 'data/other.json';
    writeFileSync(join(cwd, path), `{"providers":${JSON.stringify(providers)},"padding":"${pad}"}\n`);
    git(date, 'add', '.');
    git(date, 'commit', '-qm', `revision ${i + 1}`);
  }
  return { cwd, git };
}

const expectFullHistory = ({ historyBySlug, monthEnd }) => {
  assert.deepEqual(Object.keys(historyBySlug).sort(), ['alpha', 'beta', 'gamma']);
  const summary = (slug) => historyBySlug[slug].map((e) => `${e.date} ${e.kind}${e.fields ? ` ${e.fields.join(',')}` : ''}`);
  assert.deepEqual(summary('alpha'), ['2026-10-01 added', '2026-10-15 changed rate_limits']);
  assert.deepEqual(summary('beta'), ['2026-10-15 added', '2026-11-02 changed notes']);
  assert.deepEqual(summary('gamma'), ['2026-11-20 added']);
  assert.deepEqual(Object.keys(monthEnd).sort(), ['2026-10', '2026-11']);
  assert.equal(monthEnd['2026-11'].providers.length, 3);
  assert.equal(monthEnd['2026-11'].revisions, 2);
};

// Bytes `git log` and `git cat-file --batch` print for this repository, measured the way history.mjs reads them.
const outputSizes = (cwd) => {
  const log = execFileSync('git', ['log', '--first-parent', '--reverse', '--date=short', '--format=%H%x1f%ad', '--', 'data/providers.json'], { cwd });
  const specs = log.toString('utf8').trim().split('\n').map((l) => `${l.split('\x1f')[0]}:data/providers.json`);
  const batch = execFileSync('git', ['cat-file', '--batch'], { cwd, input: specs.join('\n') + '\n', maxBuffer: 1024 * 1024 * 1024 });
  return { log: log.length, batch: batch.length };
};

test('a cat-file output above the old 40 MiB limit is read in full: every provider and every change', () => {
  // Four revisions of about 11 MB each: about 44 MB of cat-file output, as data/providers.json's real history passed
  // 41 MB in December 2026. The old limit made the miner return an empty history here.
  const { cwd } = providersRepo({ padding: 11 * 1000 * 1000 });
  assert.ok(outputSizes(cwd).batch > 40 * 1024 * 1024, 'the fixture is larger than the old limit');
  expectFullHistory(mineHistoryAndSnapshots({ cwd }));
});

test('an output larger than the limit throws ENOBUFS instead of giving an empty history', () => {
  const { cwd } = providersRepo({ padding: 2000 });
  const sizes = outputSizes(cwd);
  expectFullHistory(mineHistoryAndSnapshots({ cwd })); // the default limit reads it all

  // Larger than the git log output, smaller than the blobs: cat-file overflows.
  const catFileLimit = sizes.log + 64;
  assert.ok(catFileLimit < sizes.batch, 'the limit is smaller than the cat-file output');
  assert.throws(() => mineHistoryAndSnapshots({ cwd, maxBuffer: catFileLimit }), { code: 'ENOBUFS' });

  // Smaller than the git log output: git log overflows.
  const logLimit = Math.floor(sizes.log / 2);
  assert.throws(() => mineHistoryAndSnapshots({ cwd, maxBuffer: logLimit }), { code: 'ENOBUFS' });
});

test('a broken object of data/providers.json makes git fail, and the miner throws', () => {
  const { cwd, git } = providersRepo({ padding: 2000 });
  // Truncate the loose object of the second revision's blob: `git log` (which compares trees only) still succeeds,
  // and `git cat-file --batch` dies when it streams the blob ("unable to stream <oid>"). Loose objects are read-only.
  const oid = git('2026-12-01', 'rev-parse', 'HEAD~2:data/providers.json');
  const object = join(cwd, '.git', 'objects', oid.slice(0, 2), oid.slice(2));
  const size = statSync(object).size;
  assert.ok(size > 40, `a loose object of ${size} bytes`);
  chmodSync(object, 0o644);
  truncateSync(object, Math.floor(size / 2));
  assert.notEqual(readFileSync(object).length, size);
  assert.throws(() => mineHistoryAndSnapshots({ cwd }), /cat-file/);
});

test('a revision with invalid JSON or with the file deleted is skipped, and one warning names both', (t) => {
  const { cwd, git } = providersRepo();
  const path = join(cwd, 'data/providers.json');
  const good = readFileSync(path);
  const warn = t.mock.method(console, 'warn', () => {});
  expectFullHistory(mineHistoryAndSnapshots({ cwd }));
  assert.equal(warn.mock.callCount(), 0, 'nothing skipped, no warning');
  writeFileSync(path, '{"providers":[');
  git('2026-11-21', 'commit', '-qam', 'invalid JSON');
  const invalid = git('2026-11-21', 'rev-parse', 'HEAD');
  git('2026-11-22', 'rm', '-q', 'data/providers.json');
  git('2026-11-22', 'commit', '-qm', 'file deleted');
  const deleted = git('2026-11-22', 'rev-parse', 'HEAD');
  mkdirSync(join(cwd, 'data'), { recursive: true });
  writeFileSync(path, good);
  git('2026-12-01', 'add', '.');
  git('2026-12-01', 'commit', '-qm', 'file back');
  const { historyBySlug } = mineHistoryAndSnapshots({ cwd });
  assert.equal(historyBySlug.gamma.length, 1, 'the readable revisions are still mined');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], new RegExp(`skipped 2 of 7 revisions .*: ${invalid.slice(0, 7)}, ${deleted.slice(0, 7)}$`));
});

test('no git history to read gives the empty history: a directory outside any work tree, a repository with no commit', (t) => {
  // A directory outside any work tree, even if the temporary directory sits inside one.
  const plain = makeTmpDir('history-limits-plain-');
  const ceiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = dirname(plain);
  t.after(() => { if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES; else process.env.GIT_CEILING_DIRECTORIES = ceiling; });
  mkdirSync(join(plain, 'data'));
  writeFileSync(join(plain, 'data', 'providers.json'), '{"providers":[{"slug":"alpha"}]}\n');
  assert.notEqual(spawnSync('git', ['rev-parse', '--git-dir'], { cwd: plain, stdio: 'ignore' }).status, 0, 'not a work tree');
  assert.deepEqual(mineHistoryAndSnapshots({ cwd: plain }), EMPTY);

  const fresh = makeTmpDir('history-limits-fresh-');
  gitIn(fresh)('2026-12-01', 'init', '-q');
  mkdirSync(join(fresh, 'data'));
  writeFileSync(join(fresh, 'data', 'providers.json'), '{"providers":[{"slug":"alpha"}]}\n');
  assert.deepEqual(mineHistoryAndSnapshots({ cwd: fresh }), EMPTY);
});

test('git not found gives the empty history', () => {
  // A repository with history, read by a child process whose PATH holds no git.
  const { cwd } = providersRepo();
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  env.PATH = makeTmpDir('history-limits-nogit-');
  const script = `const m = await import(${JSON.stringify(HISTORY_MJS)});
const { spawnSync } = await import('node:child_process');
const git = spawnSync('git', ['--version']);
console.log(JSON.stringify({ gitMissing: git.error?.code === 'ENOENT', mined: m.mineHistoryAndSnapshots({ cwd: ${JSON.stringify(cwd)} }) }));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { gitMissing: true, mined: EMPTY });
});

test('a repository with commits and no data/providers.json gives the empty history', () => {
  const { cwd } = providersRepo({ file: false });
  assert.deepEqual(mineHistoryAndSnapshots({ cwd }), EMPTY);
});
