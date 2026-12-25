import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BOT_COMMIT_PREFIX, SHADOW_BRANCH, datasetVersion, isPullRequestMerge, isRegenerationTarget, loopGuard,
  outsideAllowlist, parseMode, previewVerdict,
} from './lib/regenerate.mjs';
import { testGitEnv } from './lib/test-tools.mjs';
import { makeTmpDir } from './lib/tmp.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/regenerate.yml'), 'utf8').replace(/\r\n/g, '\n');

// The body of one job: from its `  id:` line to the next job or the end of the file.
const job = (id) => {
  const start = WORKFLOW.indexOf(`\n  ${id}:\n`);
  assert.ok(start !== -1, `job ${id} exists`);
  const rest = WORKFLOW.slice(start + id.length + 5);
  const next = rest.search(/^ {2}[a-z-]+:\n/m);
  return next === -1 ? rest : rest.slice(0, next);
};

// --- allowlist ---------------------------------------------------------------------------------------------------

test('generated targets are allowed', () => {
  for (const p of [
    'README.md', 'collections/free-chat.md', 'docs/schema.md', 'CITATION.cff', 'data/probe-report.json',
    'derived-fingerprints.json', 'badge-verified.json', 'docs/api.md', 'docs/comparison-dimensions.md', 'docs/credit-programs.md',
  ]) assert.equal(isRegenerationTarget(p), true, p);
});

test('canonical inputs, code, workflows and the changelog are refused', () => {
  for (const p of [
    'data/providers.json', 'data/schema.json', 'CHANGELOG.md', 'changes/unreleased/x.md', 'package.json',
    'package-lock.json', '.github/workflows/regenerate.yml', 'scripts/dataset.mjs', 'site/index.html', 'site/sitemap.xml',
    'site/og/groq.png', 'site/app.js', 'site/CNAME', 'dist/dataset/providers.json', 'CONTRIBUTING.md',
    'docs/methodology.md', 'docs/schema.md.bak', 'READMEX.md', 'collectionsX/a.md',
  ]) assert.equal(isRegenerationTarget(p), false, p);
});

test('odd paths are refused rather than trusted', () => {
  for (const p of ['', '/README.md', 'site/../data/providers.json', 'collections/../package.json', undefined, null, 42]) {
    assert.equal(isRegenerationTarget(p), false, String(p));
  }
});

test('outsideAllowlist returns exactly the offending paths, in order', () => {
  assert.deepEqual(outsideAllowlist(['README.md', 'data/providers.json', 'collections/a.md', 'site/index.html', 'scripts/x.mjs']),
    ['data/providers.json', 'site/index.html', 'scripts/x.mjs']);
  assert.deepEqual(outsideAllowlist([]), []);
});

test('the CLI fails on a path outside the allowlist and passes NUL-separated targets', () => {
  const run = (input) => spawnSync(process.execPath, [join(ROOT, 'scripts/regenerate-guard.mjs'), 'allowlist'], { input, encoding: 'utf8' });
  const ok = run('README.md\0collections/café.md\0');
  assert.equal(ok.status, 0, ok.stderr);
  const bad = run('README.md\0data/providers.json\0');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /data\/providers\.json/);
  assert.equal(run('').status, 0);
});

// The mode command of verify.yml (both jobs, Linux and Windows). A pull request from a fork sees no repository
// variables: the mode then comes from .github/regen-mode on the base branch at origin, never from the pull request's
// own tree, so a pull request cannot relax its own gate.
test('mode: the variable wins; without it a pull request reads the base branch file, never its own', () => {
  const root = makeTmpDir('regen-mode-');
  const origin = join(root, 'origin.git');
  const repo = join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  execFileSync('git', ['init', '-q', '--bare', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', origin);
  mkdirSync(join(repo, '.github'));
  writeFileSync(join(repo, '.github/regen-mode'), 'push\n');
  git('add', '.github/regen-mode');
  git('commit', '-q', '-m', 'base: push');
  git('push', '-q', 'origin', 'main');
  git('rm', '-q', '.github/regen-mode');
  git('commit', '-q', '-m', 'base without the file');
  git('push', '-q', 'origin', 'HEAD:refs/heads/nofile');
  // The pull request's own tree asks for shadow; it must never be read.
  git('switch', '-q', '-c', 'pr', 'origin/main');
  writeFileSync(join(repo, '.github/regen-mode'), 'shadow\n');
  git('commit', '-q', '-am', 'pr: shadow');

  const run = (env) => {
    const clean = { ...process.env };
    for (const k of ['REGEN_MODE', 'EVENT', 'BASE_REF', 'GITHUB_OUTPUT']) delete clean[k];
    return spawnSync(process.execPath, [join(ROOT, 'scripts/regenerate-guard.mjs'), 'mode'], { cwd: repo, env: { ...clean, ...env }, encoding: 'utf8' });
  };
  const modeOf = (r) => { assert.equal(r.status, 0, r.stderr); return r.stdout.match(/^mode=(\w+)$/m)[1]; };

  const fork = run({ REGEN_MODE: '', EVENT: 'pull_request', BASE_REF: 'main' });
  assert.equal(modeOf(fork), 'push', 'the base branch file decides, not the pull request\'s shadow');
  assert.match(fork.stdout, /vars\.REGEN_MODE is not visible to this run; the mode file on main says: push$/m);
  const missing = run({ EVENT: 'pull_request', BASE_REF: 'nofile' });
  assert.equal(modeOf(missing), 'off', 'a base branch without the file is the strict gate');
  assert.match(missing.stdout, /the mode file on nofile says: <missing>$/m);
  const set = run({ REGEN_MODE: 'off', EVENT: 'pull_request', BASE_REF: 'main' });
  assert.equal(modeOf(set), 'off', 'a set variable always wins');
  assert.doesNotMatch(set.stdout, /not visible/);
  assert.equal(modeOf(run({ REGEN_MODE: '', EVENT: 'push' })), 'off', 'outside a pull request nothing is fetched or read');
  assert.equal(run({ EVENT: 'pull_request' }).status, 2, 'a pull request run without BASE_REF fails');
});

// --- mode and loop guard -----------------------------------------------------------------------------------------

test('REGEN_MODE: only shadow and push enable the workflow', () => {
  assert.equal(parseMode('shadow'), 'shadow');
  assert.equal(parseMode(' Push '), 'push');
  for (const v of [undefined, null, '', 'off', 'on', 'true', 'shadow,push', 'toString']) assert.equal(parseMode(v), 'off', String(v));
});

test('a disabled mode never runs', () => {
  assert.equal(loopGuard({ mode: '', event: 'workflow_dispatch', actor: 'pacocartones' }).run, false);
});

test('isPullRequestMerge recognises pull request merges and rejects quoted merge messages', () => {
  const merge = 'Merge pull request #12 from a/b';
  const revert = `Revert "${merge}"`;
  assert.equal(isPullRequestMerge(merge), true);
  assert.equal(isPullRequestMerge(`\n\n${merge}`), true);
  assert.equal(isPullRequestMerge('Merge branch main'), false);
  assert.equal(isPullRequestMerge(revert), false);
  assert.equal(isPullRequestMerge(''), false);
  assert.equal(isPullRequestMerge(), false);
  assert.equal(loopGuard({
    mode: 'push', event: 'push', actor: 'x[bot]', botLogin: 'x[bot]', headMessage: revert,
  }).run, false);
});

test('a maintainer merge runs; a push by the bot or with a bot commit at the tip does not', () => {
  const base = { mode: 'shadow', event: 'push', botLogin: 'free-llm-api-hub-regen[bot]' };
  assert.equal(loopGuard({ ...base, actor: 'pacocartones', headMessage: 'Merge pull request #1 from x/data/y' }).run, true);
  assert.equal(loopGuard({ ...base, actor: 'free-llm-api-hub-regen[bot]', headMessage: 'anything' }).run, false);
  assert.equal(loopGuard({ ...base, actor: 'github-actions[bot]', headMessage: 'anything' }).run, false);
  assert.equal(loopGuard({ ...base, actor: 'pacocartones', headMessage: `${BOT_COMMIT_PREFIX} regenerate derived files for abc1234\n` }).run, false);
  // A squash of the shadow pull request keeps the bot subject and is skipped too.
  assert.equal(loopGuard({ ...base, actor: 'pacocartones', headMessage: `\n${BOT_COMMIT_PREFIX} regenerate (#9)` }).run, false);
});

test('without an App the actor rule does not misfire on an empty login', () => {
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: '', botLogin: '', headMessage: 'feat: x' }).run, true);
});

test('scheduled, manual and requested runs are always allowed (the build is idempotent)', () => {
  for (const event of ['schedule', 'workflow_dispatch', 'repository_dispatch']) {
    assert.equal(loopGuard({ mode: 'shadow', event, actor: 'free-llm-api-hub-regen[bot]', botLogin: 'free-llm-api-hub-regen[bot]', headMessage: `${BOT_COMMIT_PREFIX} x` }).run, true);
  }
});

test('the shadow branch passes the commit-policy branch rule', () => {
  // The reusable workflow's default branch-pattern at the pinned sha (workflow-policy.test.mjs checks the pin).
  const pattern = readFileSync(join(ROOT, 'scripts/fixtures/commit-policy-branch-pattern.txt'), 'utf8').split('\n')[1];
  assert.match(SHADOW_BRANCH, new RegExp(pattern));
  // The <type>/<slug> form, not a special-cased prefix.
  assert.match(SHADOW_BRANCH, /^(feat|fix|docs|data|test|ci|chore|refactor)\/[a-z0-9][a-z0-9-]*$/);
  assert.ok(WORKFLOW.includes(`refs/heads/${SHADOW_BRANCH}`) && WORKFLOW.includes(`--head ${SHADOW_BRANCH}`));
});

// --- the workflow itself -----------------------------------------------------------------------------------------

test('triggers: main, nightly, manual and its own request only; never pull-request code', () => {
  assert.match(WORKFLOW, /^on:\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n/m);
  assert.doesNotMatch(WORKFLOW, /pull_request(_target)?:/);
  assert.match(WORKFLOW, /^ {2}schedule:\n {4}- cron: '[^']+'/m);
  assert.match(WORKFLOW, /^ {2}workflow_dispatch: \{\}$/m);
  assert.match(WORKFLOW, /^ {2}repository_dispatch:\n {4}types: \[regenerate\]/m);
  // No generated target can trigger a run (first loop-guard layer).
  const paths = WORKFLOW.split('\n    paths:\n')[1].split('\n  schedule:')[0]
    .split('\n').map((l) => l.match(/^ {6}- '([^']+)'/)?.[1]).filter(Boolean);
  assert.ok(paths.includes('!data/probe-report.json'));
  for (const p of paths.filter((x) => !x.startsWith('!'))) {
    assert.equal(isRegenerationTarget(p.replace('/**', '/x.json')), false, `${p} is not a generated target`);
  }
  assert.ok(paths.indexOf('data/**') < paths.indexOf('!data/probe-report.json'), 'the negation comes after data/**');
});

test('one run at a time, never cancelled, empty default permissions', () => {
  assert.match(WORKFLOW, /^concurrency:\n {2}group: regenerate\n {2}cancel-in-progress: false$/m);
  assert.match(WORKFLOW, /^permissions: \{\}$/m);
  // The App token asks for write (permission-contents: write); GITHUB_TOKEN never does.
  assert.doesNotMatch(WORKFLOW, /^ +(contents|pull-requests|actions|id-token): write/m);
});

test('every action is pinned by a full commit SHA', () => {
  const uses = [...WORKFLOW.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 6);
  for (const u of uses) assert.match(u, /^actions\/[a-z-]+@[0-9a-f]{40}$/, u);
});

test('the gate decides through the tested guard', () => {
  const gate = job('gate');
  assert.match(gate, /node scripts\/regenerate-guard\.mjs gate/);
  assert.match(gate, /github\.repository == 'pacocartones\/free-llm-api-hub'/);
  assert.match(job('build'), /if: \$\{\{ needs\.gate\.outputs\.run == 'true' \}\}/);
});

test('build reads only, never sees the App key, and checks allowlist and idempotency', () => {
  const build = job('build');
  assert.match(build, /permissions:\n {6}contents: read\n/);
  assert.doesNotMatch(build, /secrets\.|create-github-app-token|environment:/);
  assert.match(build, /persist-credentials: false/);
  assert.match(build, /npm ci --ignore-scripts/);
  assert.match(build, /regenerate-guard\.mjs allowlist/);
  assert.match(build, /git diff --exit-code/);
  assert.match(build, /npm test/);
  // The dataset and the repository docs, built twice: the second build must change nothing.
  assert.equal(build.match(/node scripts\/dataset\.mjs\n\s+node scripts\/repo-docs\.mjs/g)?.length, 2);
  assert.doesNotMatch(build, /build\.mjs|og\.mjs/);
});

test('publish installs nothing, re-checks the allowlist before minting the token, and needs the App', () => {
  const publish = job('publish');
  assert.match(publish, /vars\.REGEN_APP_CLIENT_ID != ''/);
  assert.match(publish, /environment: regenerate/);
  assert.match(publish, /permissions:\n {6}contents: read/);
  assert.doesNotMatch(publish, /npm (ci|install|test|run)|node scripts\/(dataset|repo-docs|validate)/);
  const recheck = publish.indexOf('regenerate-guard.mjs allowlist');
  const mint = publish.indexOf('create-github-app-token');
  assert.ok(recheck !== -1 && mint !== -1 && recheck < mint, 'allowlist re-check happens before the token exists');
  assert.match(publish, /printf 'chore\(generated\): /);
  // Shadow opens a draft pull request and never pushes main; push mode never forces.
  const shadow = publish.split('(REGEN_MODE=shadow)')[1].split('(REGEN_MODE=push)')[0];
  assert.match(shadow, /needs\.gate\.outputs\.mode == 'shadow'/);
  assert.match(shadow, /gh pr create --draft/);
  assert.doesNotMatch(shadow, /refs\/heads\/main/);
  const push = publish.split('(REGEN_MODE=push)')[1];
  assert.match(push, /needs\.gate\.outputs\.mode == 'push'/);
  assert.doesNotMatch(push, /--force|-f /);
});

// The real script of the push step, with a local origin for main and a double of gh.
test('push: when main moved during the build nothing is pushed and one new run is requested; a refused request fails', { skip: process.platform === 'win32' && 'the step runs on Linux' }, () => {
  const step = job('publish').split('(REGEN_MODE=push)')[1];
  const script = step.split('        run: |\n')[1].replace(/^ {10}/gm, '');
  assert.match(step, /\n {10}GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}\n/, 'GITHUB_TOKEN may not send the event');
  const run = ({ moved = false, protectedMain = false, ghStatus = 0 }) => {
    const dir = makeTmpDir('regen-push-');
    const origin = join(dir, 'origin.git'); const clone = join(dir, 'clone'); const log = join(dir, 'gh.log');
    const who = { GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.invalid', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.invalid' };
    const env = { ...testGitEnv(), ...who, PATH: `${dir}:${process.env.PATH}`, GH_LOG: log, GH_STATUS: String(ghStatus), GITHUB_REPOSITORY: 'o/r', TOKEN: 't' };
    const git = (cwd, ...args) => {
      const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    writeFileSync(join(dir, 'gh'), '#!/usr/bin/env bash\necho "$*" >> "$GH_LOG"\nexit "$GH_STATUS"\n', { mode: 0o755 });
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    git(dir, 'init', '-q', '-b', 'main', clone);
    git(clone, 'config', `url.${origin}.insteadOf`, 'https://x-access-token:t@github.com/o/r.git');
    const commit = (m) => git(clone, 'commit', '-q', '--allow-empty', '-m', m);
    commit('base');
    const base = git(clone, 'rev-parse', 'HEAD');
    if (moved) commit('docs only');
    git(clone, 'push', '-q', origin, 'HEAD:refs/heads/main');
    const before = git(origin, 'rev-parse', 'main');
    git(clone, 'checkout', '-q', '--detach', base);
    commit('chore(generated): x');
    git(origin, 'config', 'core.hooksPath', join(origin, 'hooks')); // over a global one
    if (protectedMain) writeFileSync(join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const r = spawnSync('bash', ['-e', '-c', script], { cwd: clone, encoding: 'utf8', env: { ...env, BASE: base } });
    return { status: r.status, out: r.stdout + r.stderr, pushed: git(origin, 'rev-parse', 'main') !== before, gh: existsSync(log) ? readFileSync(log, 'utf8') : '' };
  };
  const plain = run({});
  assert.deepEqual([plain.status, plain.pushed, plain.gh], [0, true, ''], plain.out);
  const request = 'api --method POST repos/o/r/dispatches --raw-field event_type=regenerate\n';
  const moved = run({ moved: true });
  assert.deepEqual([moved.status, moved.pushed, moved.gh], [0, false, request], moved.out);
  assert.match(moved.out, /::warning title=main moved::/);
  const refused = run({ moved: true, ghStatus: 1 });
  assert.deepEqual([refused.status, refused.pushed, refused.gh], [1, false, request], 'the job fails, so `report` opens the issue');
  const blocked = run({ protectedMain: true });
  assert.deepEqual([blocked.status, blocked.pushed, blocked.gh], [1, false, ''], 'main did not move: a new run would be refused too');
});

test('the bot commits as <slug>[bot], which commit policy does not treat as a maintainer identity', () => {
  // The reusable workflow treats a commit as a maintainer commit when a name or email equals the maintainer's
  // (Paco Cartones, pacocartones, 253313177+pacocartones@… or pacocartones@…), equals a name or email of an
  // extra-identities pair, or matches maintainer-patterns (case-insensitively). The caller passes extra-identities;
  // maintainer-patterns is the reusable's default (copied here; workflow-policy.test.mjs checks the copy at the pin).
  const caller = readFileSync(join(ROOT, '.github/workflows/commit-policy.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.doesNotMatch(caller, /maintainer-patterns:/);
  const patterns = new RegExp('^(maintainer|agent:.*)$|@hq\\.local$|^leonmag$|(^|\\+)leonmag@users\\.noreply\\.github\\.com$', 'i');
  const extra = [...caller.split(/\n {6}extra-identities: \|\n/)[1].matchAll(/^ {8}(.+?) <([^>]+)>$/gm)].flatMap((m) => [m[1], m[2]]);
  assert.equal(extra.length, 4);
  const maintainer = ['Paco Cartones', 'pacocartones', '253313177+pacocartones@users.noreply.github.com', 'pacocartones@users.noreply.github.com', ...extra]
    .map((s) => s.toLowerCase());
  const publish = job('publish');
  assert.match(publish, /git config user\.name "\$\{SLUG\}\[bot\]"/);
  assert.match(publish, /git config user\.email "\$\{id\}\+\$\{SLUG\}\[bot\]@users\.noreply\.github\.com"/);
  const slug = 'free-llm-api-hub-regen';
  for (const value of [`${slug}[bot]`, `123456+${slug}[bot]@users.noreply.github.com`]) {
    assert.doesNotMatch(value, patterns);
    assert.ok(!maintainer.includes(value.toLowerCase()), value);
  }
  assert.match('LeonMAG', patterns, 'the pattern itself is live');
});

test('the bot commit message carries no AI trailer (ai-trailer-alert stays green)', () => {
  const alert = readFileSync(join(ROOT, '.github/workflows/ai-trailer-alert.yml'), 'utf8');
  const pattern = new RegExp(alert.match(/pattern='([^']+)'/)[1], 'i');
  const message = job('publish').match(/printf '([^']+)'/)[1].replace(/\\n/g, '\n');
  assert.doesNotMatch(message, pattern);
  assert.ok(message.startsWith(BOT_COMMIT_PREFIX));
});

test('external values reach run: blocks only through env', () => {
  // Step-level run: (8 spaces); job outputs at 6 spaces legitimately hold expressions.
  for (const block of WORKFLOW.split(/\n {8}run: /).slice(1)) {
    const body = block.split(/\n\s+- (?:name|uses|id|if):|\n {2}[a-z]+:\n/)[0];
    assert.doesNotMatch(body, /\$\{\{/, body.slice(0, 80));
  }
});

test('report opens an issue with issues: write only and runs no repository code', () => {
  const report = job('report');
  assert.match(report, /permissions:\n {6}issues: write\n/);
  assert.doesNotMatch(report, /actions\/checkout|node scripts/);
});

// --- the drift verdict (previewVerdict, the core of driftGate) ----------------------------------------------------

test('preview verdict: in sync, informative, hand edit and release', () => {
  assert.deepEqual(previewVerdict({ drift: [] }), { verdict: 'in-sync', handEdited: [], outside: [] });
  assert.equal(previewVerdict({ release: true, drift: [] }).verdict, 'in-sync');
  // A data pull request that did not regenerate: the bot would do it after the merge.
  const data = previewVerdict({ touched: ['data/providers.json', 'changes/unreleased/x.md'], drift: ['README.md', 'collections/free-chat.md'] });
  assert.equal(data.verdict, 'bot-would-regenerate');
  assert.deepEqual(data.handEdited, []);
  // It touched README.md and README.md still differs from the build: a hand edit the bot would overwrite.
  const hand = previewVerdict({ touched: ['data/providers.json', 'README.md'], drift: ['README.md', 'collections/free-chat.md'] });
  assert.equal(hand.verdict, 'would-block-hand-edit');
  assert.deepEqual(hand.handEdited, ['README.md']);
  // A touched derived file that matches the build is fine.
  assert.equal(previewVerdict({ touched: ['README.md'], drift: ['collections/free-chat.md'] }).verdict, 'bot-would-regenerate');
  // A release pull request must be fully regenerated, whatever it touched.
  assert.equal(previewVerdict({ release: true, touched: ['data/providers.json'], drift: ['CITATION.cff'] }).verdict, 'would-block-release');
});

test('preview flags drift outside the allowlist and never counts a touched input as a hand edit', () => {
  const r = previewVerdict({ touched: ['data/providers.json'], drift: ['data/providers.json', 'README.md'] });
  assert.deepEqual(r.outside, ['data/providers.json']);
  assert.deepEqual(r.handEdited, []);
});

test('datasetVersion reads the version or returns null', () => {
  assert.equal(datasetVersion('{"version":"2.15.0","providers":[]}'), '2.15.0');
  assert.equal(datasetVersion('{"providers":[]}'), null);
  assert.equal(datasetVersion('not json'), null);
  assert.equal(datasetVersion(''), null);
});

