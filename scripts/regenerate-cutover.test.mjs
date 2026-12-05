// The cut-over of the regeneration bot to direct push (docs/regeneration-bot.md, step C): the relaxed drift gate in
// verify.yml. The decisions live in
// scripts/lib/regenerate.mjs and are tested here; the workflow tests check that each file calls them as described and
// that every mode other than `push` keeps the gate as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { REGENERATE_INPUTS, driftGate, startsRegeneration } from './lib/regenerate.mjs';
import { makeTmpDir } from './lib/tmp.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n');
const GUARD = join(ROOT, 'scripts/regenerate-guard.mjs');

// The body of one job: from its `  id:` line to the next job or the end of the file.
const jobOf = (wf, id) => {
  const start = wf.indexOf(`\n  ${id}:\n`);
  assert.ok(start !== -1, `job ${id} exists`);
  const rest = wf.slice(start + id.length + 5);
  const next = rest.search(/^ {2}[a-z-]+:\n/m);
  return next === -1 ? rest : rest.slice(0, next);
};
// One step: from the `- ` line that holds `marker` to the next step at the same indentation.
const stepOf = (body, marker) => {
  const at = body.indexOf(marker);
  assert.ok(at !== -1, `step ${marker} exists`);
  const start = body.lastIndexOf('\n      - ', at);
  const next = body.indexOf('\n      - ', at);
  return body.slice(start, next === -1 ? undefined : next);
};
const noComments = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

// --- driftGate ---------------------------------------------------------------------------------------------------

test('push mode: stale derived files the pull request did not touch pass', () => {
  const r = driftGate({ mode: 'push', touched: ['data/providers.json', 'changes/unreleased/x.md'], drift: ['README.md', 'collections/free-chat.md', 'derived-fingerprints.json'] });
  assert.equal(r.verdict, 'bot-would-regenerate');
  assert.equal(r.block, false);
  assert.equal(driftGate({ mode: 'push', touched: ['data/providers.json'], drift: [] }).block, false);
});

test('push mode: a hand edit, a release and drift outside the allowlist still block', () => {
  const hand = driftGate({ mode: 'push', touched: ['data/providers.json', 'README.md'], drift: ['README.md', 'collections/free-chat.md'] });
  assert.equal(hand.verdict, 'would-block-hand-edit');
  assert.equal(hand.block, true);
  assert.deepEqual(hand.handEdited, ['README.md']);
  // A derived file the pull request touched and that matches the build is not a hand edit.
  assert.equal(driftGate({ mode: 'push', touched: ['README.md'], drift: ['collections/free-chat.md'] }).block, false);
  const release = driftGate({ mode: 'push', release: true, touched: ['data/providers.json'], drift: ['CITATION.cff'] });
  assert.equal(release.verdict, 'would-block-release');
  assert.equal(release.block, true);
  assert.equal(driftGate({ mode: 'push', release: true, drift: [] }).block, false, 'a regenerated release passes');
  const outside = driftGate({ mode: 'push', touched: ['data/providers.json'], drift: ['README.md', 'site/index.html'] });
  assert.deepEqual(outside.outside, ['site/index.html'], 'site/ is not a derived target any more');
  assert.equal(outside.block, true);
});

test('every other mode keeps today\'s gate: any drift blocks', () => {
  for (const mode of ['shadow', 'off', '', undefined, 'PUSHY', 'push,shadow']) {
    const r = driftGate({ mode, touched: ['data/providers.json'], drift: ['README.md'] });
    assert.equal(r.block, true, String(mode));
    assert.notEqual(r.mode, 'push');
    assert.equal(driftGate({ mode, drift: [] }).block, false, String(mode));
  }
  assert.equal(driftGate({ mode: ' Push ', drift: ['README.md'] }).block, false, 'REGEN_MODE is parsed like the bot parses it');
});

// --- the inputs that start the bot ---------------------------------------------------------------------------------

test('the inputs that start the bot are exactly the paths filter of regenerate.yml', () => {
  const wf = read('.github/workflows/regenerate.yml');
  const paths = wf.split('\n    paths:\n')[1].split('\n  schedule:')[0]
    .split('\n').map((l) => l.match(/^ {6}- '([^']+)'/)?.[1]).filter(Boolean);
  assert.deepEqual(paths, [...REGENERATE_INPUTS]);
  for (const p of ['data/providers.json', 'data/programs.json', 'scripts/dataset.mjs', 'scripts/lib/dataset-outputs.mjs', '.github/workflows/regenerate.yml']) {
    assert.equal(startsRegeneration(p), true, p);
  }
  for (const p of ['data/probe-report.json', 'CONTRIBUTING.md', 'docs/methodology.md', 'README.md', 'docs/schema.md', 'derived-fingerprints.json', '.github/workflows/verify.yml', 'database/x', 'scriptsx/y']) {
    assert.equal(startsRegeneration(p), false, p);
  }
});

// --- the CLI -----------------------------------------------------------------------------------------------------

const cli = (args, { cwd = ROOT, env = {} } = {}) => spawnSync(process.execPath, [GUARD, ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', ...env },
});

test('mode prints the parsed REGEN_MODE', () => {
  assert.equal(cli(['mode'], { env: { REGEN_MODE: ' Push ' } }).stdout, 'mode=push\n');
  assert.equal(cli(['mode'], { env: { REGEN_MODE: 'shadow' } }).stdout, 'mode=shadow\n');
  assert.equal(cli(['mode'], { env: { REGEN_MODE: '' } }).stdout, 'mode=off\n');
});

test('drift-gate reads the pull request from git', () => {
  const dir = makeTmpDir('regen-cutover-');
  try {
    const git = (...args) => {
      const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const write = (path, text) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    const commit = (message) => { git('add', '-A'); git('commit', '-q', '--no-gpg-sign', '-m', message); };
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    write('data/providers.json', '{"version":"1.0.0","providers":[{"slug":"a","name":"A"}]}');
    write('README.md', 'old\n');
    commit('base');
    const base = git('rev-parse', 'HEAD');
    // A data pull request that does not regenerate.
    write('data/providers.json', '{"version":"1.0.0","providers":[{"slug":"a","name":"A2"},{"slug":"b","name":"B"}]}');
    commit('data');
    const gate = (env) => cli(['drift-gate'], { cwd: dir, env: { BASE: base, ...env } });
    // The "build" rewrites README.md and writes a new collection; a test leaves a scratch file.
    write('README.md', 'built\n');
    write('collections/new.md', '# new\n');
    write('scratch.tmp', 'x');
    const push = gate({ REGEN_MODE: 'push' });
    assert.equal(push.status, 0, push.stdout + push.stderr);
    assert.match(push.stdout, /^verdict=bot-would-regenerate\nblock=false\nchanged=true\n/);
    assert.match(push.stdout, /collections\/new\.md/);
    // The dataset diff of the preview: the providers the pull request changed.
    assert.match(push.stdout, /#### Dataset diff\n\nProviders in `data\/providers\.json`: 1 added, 0 removed, 1 changed\.\n\n- added `b`\n- `a`: `name`/);
    assert.doesNotMatch(push.stdout, /scratch\.tmp/, 'an untracked file that is not a derived target is ignored');
    // The same tree is blocked in shadow mode.
    const shadow = gate({ REGEN_MODE: 'shadow' });
    assert.equal(shadow.status, 1);
    assert.match(shadow.stdout, /block=true/);
    // The pull request also edits README.md by hand: blocked in push mode too.
    git('checkout', '-q', '--', 'README.md');
    rmSync(join(dir, 'collections'), { recursive: true });
    rmSync(join(dir, 'scratch.tmp'));
    write('README.md', 'hand edit\n');
    commit('hand edit');
    write('README.md', 'built\n');
    const hand = gate({ REGEN_MODE: 'push' });
    assert.equal(hand.status, 1);
    assert.match(hand.stdout, /^verdict=would-block-hand-edit\nblock=true\n/);
    assert.match(hand.stdout, /git checkout origin\/main -- <file>/);
    // A release that is not regenerated.
    write('data/providers.json', '{"version":"1.1.0","providers":[{"slug":"a","name":"A2"},{"slug":"b","name":"B"}]}');
    commit('release');
    write('README.md', 'built for the release\n');
    const release = gate({ REGEN_MODE: 'push' });
    assert.equal(release.status, 1);
    assert.match(release.stdout, /^verdict=would-block-release\n/);
    assert.equal(gate({ REGEN_MODE: 'push', BASE: 'HEAD^1' }).status, 2, 'BASE must be a full SHA');

    assert.equal(cli(['pages-gate'], { cwd: dir }).status, 2, 'the pages gate is gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- verify.yml --------------------------------------------------------------------------------------------------

const VERIFY = read('.github/workflows/verify.yml');

test('verify.yml: the required check names do not change', () => {
  assert.match(jobOf(VERIFY, 'validate'), /^ {4}name: Dataset integrity\n/);
  assert.match(jobOf(VERIFY, 'windows-tests'), /^ {4}name: Windows tests\n/);
  // The work runs in the windows-shards matrix; windows-tests is the aggregator that carries the required name (test-part.test.mjs).
  assert.match(jobOf(VERIFY, 'windows-tests'), /needs: windows-shards/);
  // Still on every pull request, with no paths filter, and never pull_request_target.
  assert.match(VERIFY, /^ {2}pull_request:\n {2}push:\n/m);
  assert.doesNotMatch(noComments(VERIFY), /pull_request_target|workflow_run/);
});

test('verify.yml: outside push mode the drift gate is exactly the old one', () => {
  const validate = jobOf(VERIFY, 'validate');
  const strict = stepOf(validate, 'name: Generated files must be in sync with the data');
  assert.match(strict, /if: \$\{\{ steps\.regen\.outputs\.mode != 'push' \}\}/);
  assert.match(strict, /node scripts\/dataset\.mjs\n\s+node scripts\/repo-docs\.mjs\n\s+node scripts\/check-generated\.mjs --strict/, 'the strict gate, whatever .github/regen-mode says');
  assert.doesNotMatch(VERIFY, /build\.mjs|og\.mjs|check-og/, 'no website build and no OG step');
});

test('verify.yml: push mode regenerates before the checks and blocks through driftGate', () => {
  for (const id of ['validate', 'windows-shards']) {
    const body = jobOf(VERIFY, id);
    const mode = stepOf(body, 'id: regen');
    assert.match(mode, /REGEN_MODE: \$\{\{ vars\.REGEN_MODE \}\}/);
    assert.match(mode, /node scripts\/regenerate-guard\.mjs mode/);
    // Fork pull requests see no repository variables: the mode then comes from .github/regen-mode on the base branch.
    assert.match(mode, /\n {8}shell: bash\n/, `${id}: one script for Linux and Windows`);
    assert.match(mode, /EVENT: \$\{\{ github\.event_name \}\}/);
    assert.match(mode, /BASE_REF: \$\{\{ github\.base_ref \}\}/, 'the base branch arrives through env, not pasted into the script');
    assert.match(mode, /if \[ -z "\$REGEN_MODE" \] && \[ "\$EVENT" = pull_request \]; then/, 'the variable wins whenever it has a value');
    assert.match(mode, /git fetch --no-tags origin "refs\/heads\/\$BASE_REF"/);
    assert.match(mode, /git show FETCH_HEAD:\.github\/regen-mode/, 'read from the fetched base branch');
    assert.doesNotMatch(noComments(mode), /--depth|--shallow/, 'the clone stays complete: the build mines git log');
    const reads = noComments(mode).match(/\.github\/regen-mode/g) ?? [];
    assert.equal(reads.length, 1, `${id}: the pull request's own .github/regen-mode is never read`);
    assert.ok(mode.indexOf('git show FETCH_HEAD') < mode.indexOf('node scripts/regenerate-guard.mjs mode'), 'resolved before it is parsed');
    const regen = stepOf(body, 'name: Regenerate the derived files first (REGEN_MODE=push)');
    assert.match(regen, /if: \$\{\{ steps\.regen\.outputs\.mode == 'push' \}\}/);
    assert.match(regen, /node scripts\/dataset\.mjs\n\s+node scripts\/repo-docs\.mjs/);
    const tests = id === 'validate' ? body.indexOf('node scripts/run-tests.mjs') : body.indexOf('npm test');
    assert.ok(body.indexOf('id: regen') < body.indexOf('Regenerate the derived files first') && body.indexOf('Regenerate the derived files first') < tests,
      `${id}: mode, then regeneration, then the tests`);
  }
  const validate = jobOf(VERIFY, 'validate');
  assert.ok(validate.indexOf('Regenerate the derived files first') > validate.indexOf('node scripts/validate.mjs'), 'the data is validated before it is built');
  const gate = stepOf(validate, 'regenerate-guard.mjs drift-gate');
  assert.match(gate, /if: \$\{\{ steps\.regen\.outputs\.mode == 'push' \}\}/);
  assert.match(gate, /BASE="\$\(git rev-parse HEAD\^1\)" node scripts\/regenerate-guard\.mjs drift-gate/);
  // It compares the tree the regeneration step wrote: no second build (the suite leaves the working tree as it found it).
  assert.doesNotMatch(noComments(gate), /node scripts\/(dataset|repo-docs)\.mjs/, 'the job builds once');
  assert.ok(validate.indexOf('Regenerate the derived files first') < validate.indexOf('regenerate-guard.mjs drift-gate'), 'regenerated before it compares');
  // The regen-preview-patch artifact (the former regenerate-preview.yml): pull requests only, after either gate, even a failed one.
  const patch = stepOf(validate, 'name: Write the derived files a fresh build changed as a patch');
  const when = "if: ${{ !cancelled() && github.event_name == 'pull_request' && (steps.drift.outputs.changed == 'true' || steps.strict.outcome == 'failure') }}";
  assert.ok(patch.includes(when), patch);
  assert.match(patch, /git diff --cached --binary > "\$RUNNER_TEMP\/regen-preview\.patch"/);
  const upload = validate.slice(validate.indexOf('uses: actions/upload-artifact@'));
  assert.ok(validate.slice(0, validate.indexOf('uses: actions/upload-artifact@')).endsWith(`- ${when}\n        `), 'the upload has the same condition');
  assert.match(upload, /name: regen-preview-patch\n/);
  assert.match(validate, /- id: drift\n {8}name: Derived files must not be hand-edited/);
  assert.match(validate, /- id: strict\n {8}name: Generated files must be in sync with the data/);
  assert.ok(!existsSync(join(ROOT, '.github/workflows/regenerate-preview.yml')), 'no second build per pull request');
});

test('verify.yml: read-only, no secret, no credentials, pinned actions, no expression inside run:', () => {
  const code = noComments(VERIFY);
  assert.match(VERIFY, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(code.split(/\n {2}report:\n/)[0], /secrets\.|: write\b|environment:|create-github-app-token/);
  for (const m of VERIFY.matchAll(/uses: (\S+)/g)) assert.match(m[1], /^actions\/[a-z-]+@[0-9a-f]{40}$/, m[1]);
  for (const m of VERIFY.matchAll(/uses: actions\/checkout@\S+[^\n]*\n {8}with:\n {10}persist-credentials: (\S+)/g)) assert.equal(m[1], 'false');
  assert.equal([...VERIFY.matchAll(/uses: actions\/checkout@/g)].length, [...VERIFY.matchAll(/persist-credentials: false/g)].length);
  for (const block of VERIFY.split(/\n {8}run: /).slice(1)) {
    const body = block.split(/\n\s+- (?:name|uses|id|if):|\n {2}[a-z-]+:\n/)[0];
    assert.doesNotMatch(body, /\$\{\{/, body.slice(0, 80));
  }
});
