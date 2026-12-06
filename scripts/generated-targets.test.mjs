// The drift gate compares the files the build writes. These tests pin the list and prove, in a real throwaway
// repository, that a hand change to a target turns the gate red and that a collection nobody committed is reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import { isGeneratedOutput, generatedTargets, parseNul, STATIC_TARGETS } from './generated-targets.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'generated-targets.mjs');
const CHECK = join(dirname(fileURLToPath(import.meta.url)), 'check-generated.mjs');

test('what is generated: the committed docs, collections and pins the build writes; not the data, scripts or assets', () => {
  for (const f of ['README.md', 'collections/free-coding-apis.md', 'docs/api.md', 'docs/schema.md', 'CITATION.cff', 'data/probe-report.json',
    'badge-verified.json', 'derived-fingerprints.json']) assert.ok(isGeneratedOutput(f), `${f} is compared`);
  for (const f of ['data/providers.json', 'docs/methodology.md', 'scripts/dataset.mjs', 'assets/demo.svg', 'collections.md', 'README.md.bak',
    'dist/dataset/providers.json']) assert.ok(!isGeneratedOutput(f), `${f} is not compared`);
});

test('the targets are the fixed list, each once', () => {
  const t = generatedTargets();
  assert.deepEqual(t, STATIC_TARGETS);
  for (const f of ['README.md', 'collections', 'docs/api.md', 'docs/schema.md', 'docs/comparison-dimensions.md', 'docs/credit-programs.md', 'CITATION.cff', 'data/probe-report.json', 'badge-verified.json', 'derived-fingerprints.json']) {
    assert.ok(STATIC_TARGETS.includes(f), `${f} stays in the list`);
  }
  assert.equal(t.length, 10);
  assert.equal(new Set(t).size, t.length);
});

test('in a repository: a hand change to a target turns the check red, an uncommitted collection is reported, an ignored one is not', () => {
  const dir = makeTmpDir('flah-targets-');
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  const run = (...a) => execFileSync('node', [SCRIPT, ...a], { cwd: dir, encoding: 'utf8' }).trim();
  const write = (rel, text) => { mkdirSync(join(dir, dirname(rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    write('.gitignore', 'collections/drafts/\n');
    write('collections/a.md', '# a');
    write('README.md', '# readme');
    git('add', '-A'); git('commit', '-q', '-m', 'base');
    assert.equal(run('--untracked'), '', 'nothing waiting to be committed');
    const targets = run().split(' ');
    git('diff', '--quiet', '--', ...targets); // clean: exit 0
    write('collections/a.md', '# changed by hand');
    assert.throws(() => git('diff', '--quiet', '--', ...targets), 'a change to a committed collection turns the check red');
    git('checkout', '--', 'collections/a.md');
    write('collections/b.md', '# new');
    write('collections/drafts/c.md', '# ignored output');
    write('notes/d.md', '# not a target');
    assert.equal(run('--untracked'), 'collections/b.md', 'the new collection is reported, the ignored one and a non-target are not');
    git('add', 'collections/b.md');
    assert.equal(run('--untracked'), '');
    // A path with a non-ASCII character: git would quote it without -z and the gate would never see it.
    write('collections/café.md', '# café');
    assert.equal(run('--untracked'), 'collections/café.md', 'an uncommitted collection with an accent in its path is reported');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseNul splits on NUL, keeps spaces and quotes inside a path, and drops the empty tail', () => {
  assert.deepEqual(parseNul('collections/a b.md\0collections/"q".md\0'), ['collections/a b.md', 'collections/"q".md']);
  assert.deepEqual(parseNul(''), []);
});

test('the portable drift command exits clean only while generated outputs match', () => {
  const dir = makeTmpDir('flah-check-generated-');
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  const run = () => spawnSync(process.execPath, [CHECK], { cwd: dir, encoding: 'utf8', env: { ...process.env, REGEN_MODE: '' } });
  const write = (rel, text) => { mkdirSync(join(dir, dirname(rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    write('.gitignore', 'collections/drafts/\n');
    write('collections/a.md', '# built');
    git('add', '-A'); git('commit', '-q', '-m', 'base');

    assert.equal(run().status, 0, 'matching committed outputs pass');

    write('collections/a.md', '# drift');
    assert.equal(run().status, 1, 'tracked generated drift fails');
    git('checkout', '--', 'collections/a.md');

    write('collections/b.md', '# new');
    const untracked = run();
    assert.equal(untracked.status, 1, 'untracked generated output fails');
    assert.match(`${untracked.stdout}${untracked.stderr}`, /collections\/b\.md/);
    rmSync(join(dir, 'collections/b.md'), { force: true });

    write('collections/drafts/ignored.md', '# ignored');
    assert.equal(run().status, 0, 'ignored generated output does not fail the gate');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('in push mode the drift command is CI\'s push-mode gate: stale derived files the branch did not touch pass, its own hand edits fail', () => {
  const dir = makeTmpDir('flah-check-push-');
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  const run = (env = {}, ...args) => spawnSync(process.execPath, [CHECK, ...args], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, REGEN_MODE: '', BASE: '', GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', ...env },
  });
  const write = (rel, text) => { mkdirSync(join(dir, dirname(rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'test');
    write('.github/regen-mode', 'push\n');
    write('data/providers.json', '{"version":"1.0.0"}');
    write('collections/a.md', '# a');
    write('collections/b.md', '# b');
    git('add', '-A'); git('commit', '-q', '--no-gpg-sign', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    // The branch changes the data; the "build" then rewrites a collection the branch did not touch.
    write('data/providers.json', '{"version":"1.0.0","x":1}');
    git('add', '-A'); git('commit', '-q', '--no-gpg-sign', '-m', 'data');
    write('collections/a.md', '# a, rebuilt');
    const stale = run({ BASE: base });
    assert.equal(stale.status, 0, stale.stdout + stale.stderr);
    assert.match(stale.stdout, /bot-would-regenerate/);
    assert.equal(run({ BASE: base }, '--strict').status, 1, '--strict is the full gate in any mode');
    assert.equal(run({ BASE: base, REGEN_MODE: 'off' }).status, 1, 'REGEN_MODE wins over the file, as in CI');
    // Without BASE and without origin/main there is nothing to compare with: a usage error, not a pass.
    assert.equal(run().status, 2);
    // The branch edits a derived file by hand, and the build disagrees: blocked.
    git('checkout', '-q', '--', 'collections/a.md');
    write('collections/b.md', '# b, by hand');
    git('add', '-A'); git('commit', '-q', '--no-gpg-sign', '-m', 'hand edit');
    write('collections/b.md', '# b');
    const hand = run({ BASE: base });
    assert.equal(hand.status, 1, hand.stdout + hand.stderr);
    assert.match(hand.stdout, /would-block-hand-edit/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
