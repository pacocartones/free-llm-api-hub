// The merge manager (docs/maintenance/merge-train.md): its pure decisions (scripts/lib/merge-train.mjs), the conflict
// rules on a real git repository, the shape of its two workflows, and the regeneration bot still following the
// merges the manager makes with the same App.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BLOCKED, DEFAULT_REQUIRED_CHECKS, LABELS, NEEDS_COORDINATOR, TRAIN_PREFIX, TRAIN_TIMEOUT_MS, autoMergeApproved, blameFailedTrain,
  checksState, classifyPr, closedByMergeComment, conflictStrategy, evaluateTrain, issuesToClose, formatTrainState, infoAttributes, isTrainPr,
  mergeTrainMembers, movedOnlyByBot, normalizeContexts, parkComment, parseConfig, parseMode, parseTrainState, pickTrain, planRun,
  REGEN_WAIT_MS, recheckBeforeMerge, regenerationRunning, runsToApprove, safeBranch, trainBranch, withTrainState,
} from './lib/merge-train.mjs';
import { loopGuard } from './lib/regenerate.mjs';
import { makeTmpDir } from './lib/tmp.mjs';
import { testGitEnv } from './lib/test-tools.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = (name) => readFileSync(join(ROOT, '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n');
const BOT = 'free-llm-api-hub-regen[bot]';
const config = parseConfig({ GITHUB_REPOSITORY: 'pacocartones/free-llm-api-hub', MERGE_TRAIN_MODE: 'on', REGEN_APP_SLUG: 'free-llm-api-hub-regen' });
const sha = (c) => c.repeat(40);
const GREEN = checksState(DEFAULT_REQUIRED_CHECKS.map((name) => ({ name, result: 'pass', at: '1' })), DEFAULT_REQUIRED_CHECKS);
const PENDING = checksState([], DEFAULT_REQUIRED_CHECKS);
const RED = checksState([{ name: 'Windows tests', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
const enabled = (by = 'pacocartones', at = '2026-12-01T10:00:00Z') => ({ enabledAt: at, enabledBy: by });
// An open pull request on which a maintainer enabled auto-merge, as plan() hands it to planRun.
const pr = (over = {}) => ({
  number: 10, id: `PR_${over.number ?? 10}`, isDraft: false, isFork: false, mergeable: 'MERGEABLE', labels: [], unresolvedThreads: 0, checks: GREEN,
  autoMerge: enabled(), upToDate: true, touchesWorkflows: false, headOid: sha('a'), headRef: 'fix/x', ...over,
});

const NOW = Date.parse('2026-11-27T11:00:00Z');
const snap = (over = {}) => ({ prs: [], trains: [], orphanBranches: [], main: sha('b'), mainCommitsSince: () => [], ...over });
const types = (plan) => plan.actions.map((a) => a.type);

// --- configuration -----------------------------------------------------------------------------------------------

test('only `on` and `shadow` enable the manager', () => {
  assert.equal(parseMode('on'), 'on');
  assert.equal(parseMode(' Shadow '), 'shadow');
  for (const v of [undefined, '', 'off', 'push', 'true', 'yes']) assert.equal(parseMode(v), 'off', String(v));
});

test('the configuration defaults to the five required checks, the repository owner as labeler and merge commits', () => {
  const c = parseConfig({ GITHUB_REPOSITORY: 'pacocartones/free-llm-api-hub' });
  assert.equal(c.mode, 'off');
  assert.deepEqual(c.requiredChecks, [...DEFAULT_REQUIRED_CHECKS]);
  // A job that calls a reusable workflow reports "<caller job id> / <called job name>" (the caller jobs set no name).
  assert.ok(DEFAULT_REQUIRED_CHECKS.includes('commit-policy / Commit policy'));
  assert.ok(!DEFAULT_REQUIRED_CHECKS.includes('commit policy'), 'the old local check no longer reports');
  assert.match(workflow('commit-policy.yml'), /\n {2}commit-policy:\n {4}permissions:\n/);
  assert.ok(DEFAULT_REQUIRED_CHECKS.includes('analyze / Analyze (javascript-typescript)'));
  assert.match(workflow('codeql.yml'), /\n {2}analyze:\n {4}permissions:\n/);
  assert.ok(!DEFAULT_REQUIRED_CHECKS.some((n) => /not.blocked/i.test(n)), 'the manager skips a blocked pull request itself');
  assert.deepEqual(c.labelers, ['pacocartones']);
  assert.equal(c.mergeMethod, 'merge');
  assert.equal(c.maxTrain, 6);
  assert.equal(c.botLogin, '');
  assert.ok(!('signal' in c), 'MERGE_TRAIN_SIGNAL selects nothing any more');
  assert.ok(!('signalIgnored' in c), 'MERGE_TRAIN_SIGNAL is not read at all');
  const sources = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8') + readFileSync(join(ROOT, 'scripts/lib/merge-train.mjs'), 'utf8');
  assert.doesNotMatch(sources, /config\.signal\b|parseSignal|automergeOn/);
  const o = parseConfig({ MERGE_TRAIN_LABELERS: 'a, b', MERGE_TRAIN_MAX: '99', MERGE_TRAIN_REQUIRED_CHECKS: 'x\ny', MERGE_TRAIN_METHOD: 'squash' });
  assert.deepEqual(o.labelers, ['a', 'b']);
  assert.equal(o.maxTrain, 6, 'an out-of-range size falls back to the default');
  assert.deepEqual(o.requiredChecks, ['x', 'y']);
  assert.equal(o.mergeMethod, 'squash');
});

// --- checks ------------------------------------------------------------------------------------------------------

test('check runs and commit statuses are normalized; the latest run of a name wins', () => {
  const ctx = normalizeContexts([
    { __typename: 'CheckRun', name: 'Dataset integrity', status: 'COMPLETED', conclusion: 'FAILURE', completedAt: '2026-01-01T00:00:00Z' },
    { __typename: 'CheckRun', name: 'Dataset integrity', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-01-01T01:00:00Z' },
    { __typename: 'CheckRun', name: 'Windows tests', status: 'IN_PROGRESS', conclusion: null, startedAt: '2026-01-01T00:00:00Z' },
    { __typename: 'StatusContext', context: 'commit-policy / Commit policy', state: 'SUCCESS', createdAt: '2026-01-01T00:00:00Z' },
    { __typename: 'CheckRun', name: 'An optional check', status: 'COMPLETED', conclusion: 'SKIPPED' },
    null,
  ]);
  assert.deepEqual(DEFAULT_REQUIRED_CHECKS, ['Dataset integrity', 'Windows tests', 'commit-policy / Commit policy', 'analyze / Analyze (javascript-typescript)']);
  const s = checksState(ctx, DEFAULT_REQUIRED_CHECKS);
  assert.equal(s.state, 'pending');
  assert.deepEqual(s.missing, ['Windows tests', 'analyze / Analyze (javascript-typescript)']);
  assert.deepEqual(s.failing, []);
  const red = checksState([...ctx, { name: 'Windows tests', result: 'fail', at: '2026-01-02' }], DEFAULT_REQUIRED_CHECKS);
  assert.equal(red.state, 'red', 'a failure wins over a missing check');
  assert.deepEqual(red.failing, ['Windows tests']);
  assert.equal(GREEN.state, 'green');
});

// --- one pull request --------------------------------------------------------------------------------------------

test('approval: auto-merge enabled by an account in MERGE_TRAIN_LABELERS approves; nothing else does', () => {
  assert.equal(autoMergeApproved(pr(), config), true);
  assert.equal(classifyPr(pr(), config).action, 'candidate');
  assert.equal(autoMergeApproved(pr({ autoMerge: enabled('stranger') }), config), false);
  assert.equal(autoMergeApproved(pr({ autoMerge: enabled(null) }), config), false);
  assert.equal(autoMergeApproved(pr({ autoMerge: null }), config), false);
  assert.equal(autoMergeApproved(pr({ autoMerge: enabled('a') }), parseConfig({ MERGE_TRAIN_LABELERS: 'a, b' })), true);
});

test('approval: the merge-train label alone no longer approves, and is never removed or commented on', () => {
  const labelOnly = pr({ labels: ['merge-train'], autoMerge: null });
  assert.equal(autoMergeApproved(labelOnly, config), false);
  assert.equal(classifyPr(labelOnly, config).action, 'ignore');
  // plan() reads only pull requests with auto-merge enabled, so a label-only one never reaches planRun at all; even
  // if it did, it produces no action.
  assert.deepEqual(planRun(snap({ prs: [labelOnly] }), config, NOW).actions, []);
  // With auto-merge by a maintainer the label changes nothing: the same decision as without it.
  assert.deepEqual(classifyPr(pr({ labels: ['merge-train'] }), config), classifyPr(pr(), config));
  assert.deepEqual(planRun(snap({ prs: [pr({ number: 7, labels: ['merge-train'] })] }), config, NOW).actions.map((a) => a.type), ['merge']);
});

test('classifyPr: in the train, draft or still computing means hands off', () => {
  assert.equal(classifyPr(pr({ inTrain: true, mergeable: 'CONFLICTING' }), config).action, 'skip');
  assert.equal(classifyPr(pr({ isDraft: true }), config).action, 'wait');
  assert.equal(classifyPr(pr({ mergeable: 'UNKNOWN' }), config).action, 'wait');
});

test('classifyPr: auto-merge enabled by someone outside MERGE_TRAIN_LABELERS is left alone', () => {
  const r = classifyPr(pr({ autoMerge: enabled('stranger'), unresolvedThreads: 3 }), config);
  assert.equal(r.action, 'ignore');
  assert.match(r.reason, /@stranger, who is not in MERGE_TRAIN_LABELERS/);
});

test('classifyPr: blocked or needs-coordinator turns auto-merge off whoever enabled it, and nothing else', () => {
  for (const by of ['pacocartones', 'stranger', null]) {
    assert.deepEqual(classifyPr(pr({ labels: [BLOCKED], autoMerge: enabled(by), unresolvedThreads: 2, touchesWorkflows: true }), config),
      { action: 'disable', reason: 'labelled blocked: auto-merge is turned off; enable it again after unblocking' }, String(by));
    assert.deepEqual(classifyPr(pr({ labels: [NEEDS_COORDINATOR], autoMerge: enabled(by) }), config),
      { action: 'disable', reason: 'labelled needs-coordinator: auto-merge is turned off' }, String(by));
  }
  assert.equal(classifyPr(pr({ labels: [] }), config).action, 'candidate', 'removing blocked (and enabling auto-merge again) puts it back');
  assert.ok(!(BLOCKED in LABELS), 'the manager does not create the label: people manage it');
});

test('classifyPr: workflow changes and unresolved threads go to the coordinator', () => {
  assert.equal(classifyPr(pr({ touchesWorkflows: true }), config).action, 'park');
  assert.match(classifyPr(pr({ unresolvedThreads: 2 }), config).reason, /2 unresolved review thread/);
});

test('classifyPr: a conflict is healed on a branch of this repository, parked on a fork', () => {
  assert.equal(classifyPr(pr({ mergeable: 'CONFLICTING' }), config).action, 'sync');
  assert.equal(classifyPr(pr({ mergeable: 'CONFLICTING', isFork: true }), config).action, 'park');
});

test('classifyPr: red and behind main is updated once; red on a head with main is parked', () => {
  const red = checksState([{ name: 'Windows tests', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  assert.equal(classifyPr(pr({ checks: red, upToDate: false }), config).action, 'sync');
  const parked = classifyPr(pr({ checks: red, upToDate: true }), config);
  assert.equal(parked.action, 'park');
  assert.match(parked.reason, /Windows tests/);
  assert.equal(classifyPr(pr({ checks: red, upToDate: null }), config).action, 'wait');
  assert.equal(classifyPr(pr({ checks: red, upToDate: false, isFork: true }), config).action, 'park');
});

test('classifyPr: pending checks wait, unless an approved fork waits for run approval', () => {
  const pending = checksState([], DEFAULT_REQUIRED_CHECKS);
  assert.equal(classifyPr(pr({ checks: pending }), config).action, 'wait');
  assert.equal(classifyPr(pr({ checks: pending, isFork: true, actionRequired: true }), config).action, 'approve');
  assert.equal(classifyPr(pr({ checks: pending, isFork: false, actionRequired: true }), config).action, 'wait');
});

// --- trains ------------------------------------------------------------------------------------------------------

test('the train branch passes the commit-policy branch rule', () => {
  // The reusable workflow's default branch-pattern at the pinned sha (regenerate.test.mjs checks the pin).
  const fixture = readFileSync(join(ROOT, 'scripts/fixtures/commit-policy-branch-pattern.txt'), 'utf8').split('\n');
  const pattern = new RegExp(fixture[1]);
  const branch = trainBranch(new Date('2026-11-27T15:30:12.345Z'));
  assert.equal(branch, 'ci/merge-train-20261127-153012');
  assert.match(branch, pattern);
  assert.ok(branch.startsWith(TRAIN_PREFIX));
  assert.ok(safeBranch(branch));
  for (const bad of ['-x', 'a..b', 'a b', 'a;b', '', undefined]) assert.equal(safeBranch(bad), false, String(bad));
});

test('the train state survives a round trip through the body; anything malformed is refused', () => {
  const state = { base: sha('b'), members: [{ number: 3, head: sha('c') }, { number: 5, head: sha('d') }] };
  assert.deepEqual(parseTrainState(`text\n\n${formatTrainState(state)}\n`), state);
  assert.equal(parseTrainState('no block'), null);
  assert.equal(parseTrainState(formatTrainState({ base: 'short', members: state.members })), null);
  assert.equal(parseTrainState(formatTrainState({ base: sha('b'), members: [] })), null);
  assert.equal(parseTrainState(formatTrainState({ base: sha('b'), members: [{ number: -1, head: sha('c') }] })), null);
  assert.equal(parseTrainState('<!-- merge-train-state {not json} -->'), null);
});

test('pickTrain takes the oldest first, up to the limit; a solo candidate travels alone', () => {
  const c = (number, labels = []) => ({ number, labels });
  assert.deepEqual(pickTrain([c(9), c(3), c(5)], 2).map((x) => x.number), [3, 5]);
  assert.deepEqual(pickTrain([c(9), c(3), c(5)], 6, new Set([5, 9])).map((x) => x.number), [5], 'the oldest solo one, alone');
  assert.deepEqual(pickTrain([c(9), c(3), c(5, ['merge-train-solo'])], 6).map((x) => x.number), [3, 5, 9], 'the old label means nothing');
});

test('the solo record rides in the train state: written only when not empty, read back, rejected when malformed', () => {
  const base = { base: sha('b'), members: [{ number: 3, head: sha('c') }] };
  assert.equal(formatTrainState({ ...base, solo: [] }), formatTrainState(base), 'an empty record is not written: old and new bodies look the same');
  assert.deepEqual(parseTrainState(formatTrainState({ ...base, solo: [5, 7] })), { ...base, solo: [5, 7] });
  assert.deepEqual(parseTrainState(formatTrainState(base)), base, 'a train opened before this change has no record');
  assert.equal(parseTrainState(`<!-- merge-train-state ${JSON.stringify({ ...base, solo: [0] })} -->`), null);
  assert.equal(parseTrainState(`<!-- merge-train-state ${JSON.stringify({ ...base, solo: 'x' })} -->`), null);
  const body = `Merge train.\n\n${formatTrainState(base)}\n`;
  assert.equal(withTrainState(body, { ...base, solo: [5] }), `Merge train.\n\n${formatTrainState({ ...base, solo: [5] })}\n`);
});

test('a train pull request is recognised by its branch prefix, its repository and its author, not by a label', () => {
  const t = (over) => ({ headRef: 'ci/merge-train-20261204-210000', isFork: false, author: 'free-llm-api-hub-regen', labels: [], ...over });
  assert.equal(isTrainPr(t(), BOT), true, 'GraphQL gives the App login without [bot]');
  assert.equal(isTrainPr(t({ author: BOT }), BOT), true);
  assert.equal(isTrainPr(t({ labels: ['merge-train-run'] }), BOT), true);
  assert.equal(isTrainPr(t({ author: 'someone' }), BOT), false, 'opened by someone else: not a train, never closed by the manager');
  assert.equal(isTrainPr(t({ isFork: true }), BOT), false, 'a fork branch with the same name: not a train');
  assert.equal(isTrainPr(t({ headRef: 'fix/x', labels: ['merge-train-run'] }), BOT), false, 'the old label alone: not a train');
  assert.equal(isTrainPr(t({ author: 'someone' }), ''), true, 'without the App slug only the branch and repository count');
});

test('main may move under a train only by regeneration-bot commits on generated files', () => {
  const bot = { author: BOT, subject: 'chore(generated): regenerate derived files for abc', files: ['README.md', 'collections/free-chat.md', 'derived-fingerprints.json'] };
  assert.equal(movedOnlyByBot([], BOT), true);
  assert.equal(movedOnlyByBot([bot], BOT), true);
  assert.equal(movedOnlyByBot([{ ...bot, author: 'Paco Cartones' }], BOT), false);
  assert.equal(movedOnlyByBot([{ ...bot, subject: 'feat: x' }], BOT), false);
  assert.equal(movedOnlyByBot([{ ...bot, files: ['data/providers.json'] }], BOT), false);
  assert.equal(movedOnlyByBot([{ ...bot, files: ['site/index.html'] }], BOT), false, 'site/ is not a generated output any more');
  assert.equal(movedOnlyByBot([bot], ''), false, 'without an App nothing counts as the bot');
});

const STATE = { base: sha('b'), members: [{ number: 3, head: sha('c') }, { number: 5, head: sha('d') }] };
const trainOf = (over = {}) => ({ number: 50, author: 'free-llm-api-hub-regen', createdAt: '2026-11-27T10:00:00Z', state: STATE, checks: GREEN, ...over });
const membersMap = (over = {}) => new Map([[3, pr({ number: 3, headOid: sha('c') })], [5, pr({ number: 5, headOid: sha('d'), ...over })]]);

test('evaluateTrain: green, heads unchanged and main fine means merge', () => {
  assert.equal(evaluateTrain({ train: trainOf(), members: membersMap(), mainOk: true, now: NOW, botLogin: BOT }).action, 'merge');
});

test('evaluateTrain: a moved head, auto-merge turned off, a parked member, main moved or a foreign author abandon the train', () => {
  const ev = (over) => evaluateTrain({ train: trainOf(), members: membersMap(), mainOk: true, now: NOW, botLogin: BOT, ...over });
  assert.equal(ev({ members: membersMap({ headOid: sha('e') }) }).action, 'abandon');
  assert.deepEqual(ev({ members: new Map([[3, pr({ number: 3, headOid: sha('c') })]]) }), { action: 'abandon', reason: '#5 closed or no longer has auto-merge enabled by a maintainer' });
  assert.equal(ev({ members: membersMap({ labels: [NEEDS_COORDINATOR] }) }).action, 'abandon');
  assert.equal(ev({ mainOk: false }).action, 'abandon');
  assert.equal(ev({ train: trainOf({ author: 'someone' }) }).action, 'abandon');
  assert.equal(ev({ train: trainOf({ state: null }) }).action, 'abandon');
});

test('evaluateTrain: a member marked blocked abandons the train; needs-coordinator keeps its reason', () => {
  const ev = (labels) => evaluateTrain({ train: trainOf(), members: membersMap({ labels }), mainOk: true, now: NOW, botLogin: BOT });
  assert.deepEqual(ev([BLOCKED]), { action: 'abandon', reason: '#5 was marked blocked' });
  assert.deepEqual(ev([NEEDS_COORDINATOR]), { action: 'abandon', reason: '#5 was handed to the coordinator' });
});

test('evaluateTrain: red fails, pending waits until the timeout', () => {
  const red = checksState([{ name: 'Dataset integrity', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  const pending = checksState([], DEFAULT_REQUIRED_CHECKS);
  const ev = (train, now = NOW) => evaluateTrain({ train, members: membersMap(), mainOk: true, now, botLogin: BOT });
  assert.equal(ev(trainOf({ checks: red })).action, 'fail');
  assert.equal(ev(trainOf({ checks: pending })).action, 'wait');
  assert.equal(ev(trainOf({ checks: pending }), Date.parse('2026-11-27T10:00:00Z') + TRAIN_TIMEOUT_MS + 1).action, 'abandon');
});

test('a red train of one parks its member; a red train of several retries each alone', () => {
  assert.deepEqual(blameFailedTrain({ members: [{ number: 3 }] }, 'x'), { park: [{ number: 3, reason: 'its merge train failed (x)' }], solo: [] });
  assert.deepEqual(blameFailedTrain(STATE, 'x'), { park: [], solo: [3, 5] });
});

// --- the whole run -----------------------------------------------------------------------------------------------


test('planRun: the only candidate, up to date with main, is merged without a train', () => {
  const plan = planRun(snap({ prs: [pr({ number: 7 })] }), config, NOW);
  assert.deepEqual(types(plan), ['merge']);
  assert.equal(plan.actions[0].number, 7);
  assert.equal(plan.actions[0].main, sha('b'));
});

test('planRun: several candidates, or one behind main, build a train', () => {
  const plan = planRun(snap({ prs: [pr({ number: 9 }), pr({ number: 7, upToDate: false })] }), config, NOW);
  assert.deepEqual(types(plan), ['build-train']);
  assert.deepEqual(plan.actions[0].candidates.map((c) => c.number), [7, 9]);
  assert.deepEqual(types(planRun(snap({ prs: [pr({ upToDate: false })] }), config, NOW)), ['build-train']);
});

test('planRun: while a train runs, no other train starts and its members are left alone', () => {
  const pending = checksState([], DEFAULT_REQUIRED_CHECKS);
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(STATE), checks: pending };
  const prs = [pr({ number: 3, headOid: sha('c'), mergeable: 'CONFLICTING' }), pr({ number: 5, headOid: sha('d') }), pr({ number: 8, mergeable: 'CONFLICTING' })];
  const plan = planRun(snap({ prs, trains: [train] }), config, NOW);
  assert.deepEqual(types(plan), ['sync'], 'only #8, which is not in the train, is healed');
  assert.equal(plan.actions[0].number, 8);
});

test('planRun: a green train whose base moved only by the bot is merged', () => {
  const train = { number: 50, branch: 'ci/merge-train-1', author: 'free-llm-api-hub-regen', createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(STATE), checks: GREEN };
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d') })];
  const botCommit = { author: BOT, subject: 'chore(generated): x', files: ['README.md'] };
  const plan = planRun(snap({ prs, trains: [train], main: sha('f'), mainCommitsSince: () => [botCommit] }), config, NOW);
  assert.deepEqual(types(plan), ['merge-train']);
  assert.deepEqual(plan.actions[0].members, STATE.members);
  const moved = planRun(snap({ prs, trains: [train], main: sha('f'), mainCommitsSince: () => [{ ...botCommit, author: 'x' }] }), config, NOW);
  assert.equal(moved.actions[0].type, 'close-train');
  assert.match(moved.actions[0].reason, /main moved/);
  assert.equal(moved.actions[1].type, 'build-train', 'the members go straight into a new train on the new main');
});

test('planRun: a red train of several records its members as solo in the next train; orphans and extra trains are cleaned up', () => {
  const mk = (number) => ({ number, branch: `ci/merge-train-${number}`, author: BOT, createdAt: '2026-11-27T10:30:00Z', body: `Train.\n\n${formatTrainState(STATE)}`, checks: RED });
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d') })];
  const plan = planRun(snap({ prs, trains: [mk(40), mk(50)], orphanBranches: ['ci/merge-train-old'] }), config, NOW);
  assert.deepEqual(types(plan), ['delete-branch', 'close-train', 'close-train', 'build-train']);
  const closeRed = plan.actions.find((a) => a.type === 'close-train' && a.train.number === 50);
  assert.deepEqual(closeRed.park, []);
  assert.ok(!('solo' in closeRed), 'no label to add: the record is the state block');
  assert.deepEqual(parseTrainState(closeRed.body).solo, [3, 5], 'the closed train keeps the record in its body');
  assert.equal(plan.actions.find((a) => a.type === 'close-train' && a.train.number === 40).reason, 'more than one train was open');
  const next = plan.actions.find((a) => a.type === 'build-train');
  assert.deepEqual(next.candidates.map((c) => c.number), [3], 'the same run retries the first member alone, not the same train');
  assert.equal(next.candidates[0].solo, true);
  assert.deepEqual(next.solo, [3, 5], 'the next train carries the record, #5 included');
});

test('the solo rule through the record: an open train carries it, and each run sends the next solo pull request alone', () => {
  const pending = checksState([], DEFAULT_REQUIRED_CHECKS);
  const solo3 = { base: sha('b'), members: [{ number: 3, head: sha('c') }], solo: [3, 5] };
  const open = { number: 60, branch: 'ci/merge-train-60', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(solo3), checks: pending };
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d'), upToDate: false }), pr({ number: 8, upToDate: false })];
  assert.deepEqual(types(planRun(snap({ prs, trains: [open] }), config, NOW)), [], 'while it runs, nothing else starts');
  // Green: #3 is merged; the train is closed with the record (#3 leaves it on the next run, once merged).
  const green = planRun(snap({ prs, trains: [{ ...open, checks: GREEN }] }), config, NOW);
  assert.deepEqual(types(green), ['merge-train']);
  assert.deepEqual(parseTrainState(green.actions[0].body).solo, [3, 5]);
  // Next run: no train open; the record comes from the last closed train, so #5 goes alone, not with #8.
  const after = planRun(snap({ prs: prs.slice(1), lastClosedTrain: { number: 60, author: BOT, body: green.actions[0].body } }), config, NOW);
  const build = after.actions.find((a) => a.type === 'build-train');
  assert.deepEqual(build.candidates.map((c) => [c.number, c.solo]), [[5, true]]);
  assert.deepEqual(build.solo, [5], '#3 is no longer open: it left the record');
  assert.ok(after.log.includes('solo record from closed train #60: #3 #5'));
  // A red solo train parks its member and drops it from the record.
  const red = planRun(snap({ prs, trains: [{ ...open, checks: RED }] }), config, NOW);
  const close = red.actions.find((a) => a.type === 'close-train');
  assert.deepEqual(close.park.map((p) => [p.number, p.autoMergeId]), [[3, 'PR_3']]);
  assert.deepEqual(parseTrainState(close.body).solo, [5]);
  assert.deepEqual(red.actions.find((a) => a.type === 'build-train').candidates.map((c) => c.number), [5]);
  // A record in a closed train opened by someone else, or none at all: a normal train.
  for (const lastClosedTrain of [{ number: 60, author: 'someone', body: green.actions[0].body }, null]) {
    const normal = planRun(snap({ prs: prs.slice(1), lastClosedTrain }), config, NOW).actions.find((a) => a.type === 'build-train');
    assert.deepEqual([normal.candidates.map((c) => c.number), normal.solo], [[5, 8], []]);
  }
});

test('planRun: a red train of one parks its member and starts nothing with it', () => {
  const red = checksState([{ name: 'Dataset integrity', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  const one = { base: sha('b'), members: [{ number: 3, head: sha('c') }] };
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(one), checks: red };
  const plan = planRun(snap({ prs: [pr({ number: 3, headOid: sha('c') })], trains: [train] }), config, NOW);
  assert.deepEqual(types(plan), ['close-train']);
  assert.deepEqual(plan.actions[0].park.map((p) => p.number), [3]);
});

test('planRun: a blocked member closes the train, auto-merge goes off on it, the next one is built without it, and the log says why', () => {
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(STATE), checks: GREEN };
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d'), labels: [BLOCKED] })];
  const plan = planRun(snap({ prs, trains: [train] }), config, NOW);
  assert.deepEqual(types(plan), ['close-train', 'disable-automerge', 'merge']);
  assert.equal(plan.actions[0].reason, '#5 was marked blocked');
  assert.deepEqual(plan.actions[0].park, []);
  assert.ok(!('body' in plan.actions[0]), 'no record to write');
  assert.deepEqual(plan.actions[1], { type: 'disable-automerge', number: 5, id: 'PR_5', reason: 'labelled blocked: auto-merge is turned off; enable it again after unblocking' });
  assert.equal(plan.actions[2].number, 3);
  assert.ok(plan.log.includes('#5: disable (labelled blocked: auto-merge is turned off; enable it again after unblocking)'));
});

test('planRun: blocked and needs-coordinator turn auto-merge off whoever enabled it; no park, no comment, no label', () => {
  const plan = planRun(snap({ prs: [
    pr({ number: 4, autoMerge: enabled('stranger'), labels: [BLOCKED] }),
    pr({ number: 5, autoMerge: enabled('stranger'), labels: [NEEDS_COORDINATOR] }),
    pr({ number: 6, labels: [NEEDS_COORDINATOR], unresolvedThreads: 1 }),
  ] }), config, NOW);
  assert.deepEqual(plan.actions, [
    { type: 'disable-automerge', number: 4, id: 'PR_4', reason: 'labelled blocked: auto-merge is turned off; enable it again after unblocking' },
    { type: 'disable-automerge', number: 5, id: 'PR_5', reason: 'labelled needs-coordinator: auto-merge is turned off' },
    { type: 'disable-automerge', number: 6, id: 'PR_6', reason: 'labelled needs-coordinator: auto-merge is turned off' },
  ]);
});

test('planRun: parks (auto-merge off), heals and fork approvals become actions; strangers and waiting pull requests only reach the log', () => {
  const prs = [
    pr({ number: 1, unresolvedThreads: 1 }), pr({ number: 2, autoMerge: enabled('x'), unresolvedThreads: 1 }),
    pr({ number: 3, isFork: true, checks: PENDING, actionRequired: true }), pr({ number: 4, isDraft: true }),
    pr({ number: 5, mergeable: 'CONFLICTING', headRef: 'fix/y' }),
  ];
  const plan = planRun(snap({ prs }), config, NOW);
  assert.deepEqual(plan.actions, [
    { type: 'park', number: 1, reason: '1 unresolved review thread(s)', autoMergeId: 'PR_1' },
    { type: 'approve', number: 3, head: sha('a'), autoMergeId: 'PR_3' },
    { type: 'sync', number: 5, head: sha('a'), branch: 'fix/y', reason: 'it conflicts with main: merge main into it', autoMergeId: 'PR_5' },
  ]);
  assert.ok(plan.log.some((l) => l.startsWith('#2: ignore (auto-merge was enabled by @x')));
  assert.ok(plan.log.some((l) => l.startsWith('#4: wait')));
});

// --- re-read just before each merge (scripts/merge-train.mjs act) -----------------------------------------------

// A mock of what the act job reaches: `now` is what GitHub says about each pull request when it is read again (the
// plan saw every member open, with auto-merge enabled by the maintainer, at its train head); `merge` records the
// merge calls.
const actClient = (now = {}) => {
  const calls = { read: [], merge: [] };
  let main = sha('b');
  const client = {
    readPr: async (number) => { calls.read.push(number); return number in now ? now[number] : { state: 'OPEN', headOid: STATE3.members.find((m) => m.number === number).head, labels: [], autoMerge: AUTO_ON }; },
    merge: async (number, head) => { calls.merge.push([number, head]); main = sha(String(number % 10)); return { ok: true, sha: main }; },
    mainAt: async (expected) => main === expected,
  };
  return { client, calls };
};
const AUTO_ON = { enabledBy: 'pacocartones' };
const STATE3 = { base: sha('b'), members: [{ number: 3, head: sha('c') }, { number: 5, head: sha('d') }, { number: 7, head: sha('e') }] };

test('recheckBeforeMerge: a clean member may merge; blocked, needs-coordinator, auto-merge off, a moved head or a closed one may not', () => {
  const m = { number: 5, head: sha('d') };
  const now = (over = {}) => ({ state: 'OPEN', headOid: sha('d'), labels: [], autoMerge: AUTO_ON, ...over });
  assert.equal(recheckBeforeMerge(m, now(), config), null);
  assert.equal(recheckBeforeMerge(m, now({ labels: ['merge-train'] }), config), null, 'the old label changes nothing');
  assert.equal(recheckBeforeMerge(m, now({ labels: [BLOCKED] }), config), '#5 was marked blocked before its merge');
  assert.equal(recheckBeforeMerge(m, now({ labels: [NEEDS_COORDINATOR] }), config), '#5 was handed to the coordinator before its merge');
  assert.equal(recheckBeforeMerge(m, now({ autoMerge: null }), config), '#5 no longer has auto-merge enabled by a maintainer before its merge');
  assert.equal(recheckBeforeMerge(m, now({ autoMerge: null, labels: ['merge-train'] }), config), '#5 no longer has auto-merge enabled by a maintainer before its merge', 'the label alone is not an approval');
  assert.equal(recheckBeforeMerge(m, now({ autoMerge: { enabledBy: 'stranger' } }), config), '#5 no longer has auto-merge enabled by a maintainer before its merge');
  assert.equal(recheckBeforeMerge(m, now({ headOid: sha('f') }), config), '#5 has new commits since the plan');
  assert.equal(recheckBeforeMerge(m, now({ state: 'CLOSED' }), config), '#5 was closed before its merge');
  assert.equal(recheckBeforeMerge(m, null, config), '#5 could not be read again before its merge', 'a failed read merges nothing');
});

test('act: a clean train re-reads each member just before its merge and merges them all', async () => {
  const { client, calls } = actClient();
  const res = await mergeTrainMembers(STATE3.members, client, config);
  assert.deepEqual(res, { merged: [3, 5, 7], reason: 'merged #3, #5, #7' });
  assert.deepEqual(calls.read, [3, 5, 7]);
  assert.deepEqual(calls.merge, STATE3.members.map((m) => [m.number, m.head]));
});

test('act: a member marked blocked between plan and act is not merged, nor the members after it; the train closes with that reason', async () => {
  const { client, calls } = actClient({ 5: { state: 'OPEN', headOid: sha('d'), labels: [BLOCKED], autoMerge: AUTO_ON } });
  const res = await mergeTrainMembers(STATE3.members, client, config);
  assert.deepEqual(calls.merge.map(([n]) => n), [3], '#3 stays merged; #5 and #7 are not merged');
  assert.deepEqual(calls.read, [3, 5], '#7 is not even read');
  assert.deepEqual(res, { merged: [3], reason: '#5 was marked blocked before its merge (merged before it: #3)' });
});

test('act: the same for a member handed to the coordinator between plan and act', async () => {
  const { client, calls } = actClient({ 3: { state: 'OPEN', headOid: sha('c'), labels: [NEEDS_COORDINATOR], autoMerge: AUTO_ON } });
  const res = await mergeTrainMembers(STATE3.members, client, config);
  assert.deepEqual(calls.merge, [], 'nothing is merged');
  assert.deepEqual(res, { merged: [], reason: '#3 was handed to the coordinator before its merge' });
});

test('act: the same for a member whose head moved, or whose auto-merge was turned off, between plan and act', async () => {
  const moved = actClient({ 7: { state: 'OPEN', headOid: sha('f'), labels: [], autoMerge: AUTO_ON } });
  const res = await mergeTrainMembers(STATE3.members, moved.client, config);
  assert.deepEqual(moved.calls.merge.map(([n]) => n), [3, 5]);
  assert.deepEqual(res, { merged: [3, 5], reason: '#7 has new commits since the plan (merged before it: #3, #5)' });
  const unlabelled = actClient({ 5: { state: 'OPEN', headOid: sha('d'), labels: ['merge-train'], autoMerge: null } });
  assert.equal((await mergeTrainMembers(STATE3.members, unlabelled.client, config)).reason, '#5 no longer has auto-merge enabled by a maintainer before its merge (merged before it: #3)');
  assert.deepEqual(unlabelled.calls.merge.map(([n]) => n), [3]);
});

test('act: a refused merge or main moving still stops the train as before', async () => {
  const refused = actClient();
  refused.client.merge = async (number) => { refused.calls.merge.push([number]); return { ok: false }; };
  assert.deepEqual(await mergeTrainMembers(STATE3.members, refused.client, config), { merged: [], reason: '#3 could not be merged' });
  const moved = actClient();
  moved.client.mainAt = async () => false;
  assert.deepEqual(await mergeTrainMembers(STATE3.members, moved.client, config), { merged: [3], reason: 'main moved while merging (after #3); the rest goes in the next train' });
  assert.deepEqual(moved.calls.read, [3], 'main is checked before the member is read');
});

test('act: the executor reads one pull request with a small GraphQL query and uses the re-check for trains and direct merges', async () => {
  const { readPrNow } = await import('./merge-train.mjs');
  const realFetch = globalThis.fetch;
  const sent = [];
  try {
    globalThis.fetch = async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ data: { repository: { pullRequest: { id: 'PR_5', state: 'OPEN', headRefOid: sha('d'), labels: { nodes: [{ name: BLOCKED }] }, autoMergeRequest: { enabledBy: { login: 'pacocartones' } } } } } }));
    };
    assert.deepEqual(await readPrNow(5), { id: 'PR_5', state: 'OPEN', headOid: sha('d'), labels: [BLOCKED], autoMerge: AUTO_ON });
    assert.equal(sent.length, 1, 'one query per pull request');
    assert.match(sent[0].url, /\/graphql$/);
    assert.equal(sent[0].body.variables.number, 5);
    assert.match(sent[0].body.query, /pullRequest\(number: \$number\)[\s\S]*state headRefOid labels\(first: 100\) \{ nodes \{ name \} \} autoMergeRequest \{ enabledBy \{ login \} \}/);
    globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{ message: 'x' }] }));
    assert.equal(await readPrNow(5), null, 'a failed read is null, so nothing is merged');
    globalThis.fetch = async () => { throw new Error('network'); };
    assert.equal(await readPrNow(5), null);
  } finally { globalThis.fetch = realFetch; }
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const train = src.split('async function doMergeTrain(')[1].split('\n}\n')[0];
  assert.match(train, /mergeTrainMembers\(a\.members, \{[\s\S]*readPr: readPrNow, merge: mergePr[\s\S]*\}, config\)/);
  assert.match(train, /await closeTrain\(a\.train, reason, a\.body\)/);
  const direct = src.split('async function doMerge(')[1].split('\n}\n')[0];
  assert.match(direct, /recheckBeforeMerge\(\{ number: a\.number, head: a\.head \}, await readPrNow\(a\.number\), config\)[\s\S]*if \(why\) return[\s\S]*await mergePr/);
  assert.match(src, /case 'merge': await doMerge\(a\); break;/);
});

test('the snapshot reads up to 100 labels per pull request, so blocked or needs-coordinator cannot be cut off', () => {
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const fragment = src.split('fragment P on PullRequest {')[1].split('}`;')[0];
  assert.match(fragment, /labels\(first: 100\) \{ nodes \{ name \} \}/);
  assert.doesNotMatch(src, /labels\(first: (?!100\))\d+\)/);
});

test('the snapshot reads up to 100 review threads and whether there are more', () => {
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const fragment = src.split('fragment P on PullRequest {')[1].split('}`;')[0];
  assert.match(fragment, /reviewThreads\(first: 100\) \{ nodes \{ isResolved \} pageInfo \{ hasNextPage \} \}/);
  assert.doesNotMatch(src, /reviewThreads\(first: (?!100\))\d+\)/);
});

test('review threads past the first 100 count as unresolved: the pull request is parked, not a candidate', async () => {
  const { normalizePr } = await import('./merge-train.mjs');
  const node = (threads, hasNextPage) => ({
    number: 10, isDraft: false, isCrossRepository: false, headRefName: 'fix/x', headRefOid: sha('a'), mergeable: 'MERGEABLE',
    createdAt: '2026-01-01T00:00:00Z', author: { login: 'someone' }, labels: { nodes: [] },
    id: 'PR_10', autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z', enabledBy: { login: 'pacocartones' } },
    reviewThreads: { nodes: threads, pageInfo: { hasNextPage } },
    commits: { nodes: [{ commit: { oid: sha('a'), statusCheckRollup: { contexts: { nodes: [] } } } }] },
  });
  const resolved = Array.from({ length: 100 }, () => ({ isResolved: true }));
  const more = normalizePr(node(resolved, true));
  assert.deepEqual([more.id, more.autoMerge], ['PR_10', { enabledAt: '2026-01-01T00:00:00Z', enabledBy: 'pacocartones' }]);
  assert.equal(more.unresolvedThreads, 0);
  assert.equal(more.moreThreads, true);
  const parked = classifyPr(pr({ unresolvedThreads: more.unresolvedThreads, moreThreads: more.moreThreads }), config);
  assert.equal(parked.action, 'park');
  assert.match(parked.reason, /unresolved review thread/);
  const all = normalizePr(node(resolved, false));
  assert.deepEqual([all.unresolvedThreads, all.moreThreads], [0, false]);
  assert.equal(classifyPr(pr({ unresolvedThreads: all.unresolvedThreads, moreThreads: all.moreThreads }), config).action, 'candidate');
  assert.equal(normalizePr({ ...node([], false), reviewThreads: undefined }).moreThreads, false, 'no threads read is not "more"');
});

// --- conflicts ---------------------------------------------------------------------------------------------------

test('conflictStrategy: main for generated outputs, manual for the rest', () => {
  for (const p of ['derived-fingerprints.json', 'README.md', 'docs/api.md', 'CITATION.cff', 'collections/free-chat.md']) assert.equal(conflictStrategy(p), 'main', p);
  for (const p of ['data/providers.json', 'site/index.html', 'site/styles.css', 'scripts/dataset.mjs', 'CHANGELOG.md', '.github/workflows/x.yml']) assert.equal(conflictStrategy(p), 'manual', p);
});

const runGit = (cwd, args) => {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', env: testGitEnv() });
  return r;
};

test('on a real repository, .git/info/attributes ignores a branch asking for its own merge driver', () => {
  const dir = makeTmpDir('flah-merge-train-');
  const w = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  assert.equal(runGit(dir, ['init', '-q', '-b', 'main']).status, 0);
  w('data/x.json', '1\n');
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'base']);
  runGit(dir, ['checkout', '-qb', 'feature']);
  w('data/x.json', '2\n');
  w('.gitattributes', 'data/x.json merge=union\n'); // a branch must not choose how its conflicts resolve
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'feature']);
  runGit(dir, ['checkout', '-q', 'main']);
  w('data/x.json', '3\n');
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'main moves']);
  runGit(dir, ['checkout', '-q', 'feature']);
  assert.equal(infoAttributes(), '* !merge !filter !diff\n');
  writeFileSync(join(dir, '.git/info/attributes'), infoAttributes());
  const merge = runGit(dir, ['merge', '--no-edit', 'main']);
  assert.notEqual(merge.status, 0, 'data/x.json still conflicts');
  const unmerged = runGit(dir, ['diff', '--name-only', '--diff-filter=U']).stdout.trim().split('\n');
  assert.deepEqual(unmerged, ['data/x.json']);
});

// --- workflows ---------------------------------------------------------------------------------------------------


test('merge-train.yml: dispatch and schedule only, one run at a time, never cancelled, App key only in `act`', () => {
  const wf = workflow('merge-train.yml');
  const on = wf.split('\non:\n')[1].split('\n\n')[0];
  assert.deepEqual([...on.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]), ['workflow_dispatch', 'schedule']);
  assert.match(wf, /\nconcurrency:\n {2}group: merge-train\n {2}cancel-in-progress: false\n/);
  assert.match(wf, /\npermissions: \{\}\n/);
  const [, plan, act] = wf.split(/\n {2}(?:plan|act):\n/);
  assert.doesNotMatch(plan, /: write/, 'planning is read-only');
  assert.doesNotMatch(plan, /secrets\.|environment:/);
  assert.match(act, /environment: regenerate/);
  assert.match(act, /vars\.MERGE_TRAIN_MODE == 'on'/);
  assert.match(act, /secrets\.REGEN_APP_PRIVATE_KEY/);
  assert.doesNotMatch(wf, /npm (?:ci|install)/, 'nothing is installed');
});

test('merge-train-kick.yml: no checkout, no repository code, only a dispatch of the manager', () => {
  const wf = workflow('merge-train-kick.yml');
  assert.doesNotMatch(wf, /actions\/checkout|node scripts\/|npm /);
  assert.match(wf, /gh workflow run merge-train\.yml --ref main/);
  assert.doesNotMatch(wf, /\n  revoke:\n|gh api/, 'the revoke job is gone: GitHub itself disables auto-merge on a push by someone without write access');
  // Each workflow the kick listens to exists under that name (the regeneration bot's too: its commit moves main).
  const names = wf.match(/workflows: \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  const all = ['verify.yml', 'commit-policy.yml', 'codeql.yml', 'regenerate.yml'].map((f) => workflow(f).match(/^name: (.+)$/m)[1].trim());
  assert.deepEqual(names, all);
});

// --- linked issues closed after a merge --------------------------------------------------------------------------

test('issuesToClose: open issues of this repository once each; closed, other repositories and pull requests skipped', () => {
  const REPO = 'pacocartones/free-llm-api-hub';
  const issue = (number, state = 'OPEN', repo = REPO, typename = 'Issue') => ({ __typename: typename, number, state, repository: { nameWithOwner: repo } });
  assert.deepEqual(issuesToClose([issue(926)], REPO), [926], 'open, same repository: closed');
  assert.deepEqual(issuesToClose([issue(880, 'CLOSED')], REPO), [], 'already closed: skipped, never reopened');
  assert.deepEqual(issuesToClose([issue(5, 'OPEN', 'someone/else')], REPO), [], 'another repository: skipped');
  assert.deepEqual(issuesToClose([issue(7, 'OPEN', REPO, 'PullRequest')], REPO), [], 'not an issue: skipped');
  assert.deepEqual(issuesToClose([], REPO), [], 'no linked issues: nothing');
  assert.deepEqual(issuesToClose(undefined, REPO), []);
  assert.deepEqual(issuesToClose([issue(926), issue(926), issue(951)], REPO), [926, 951], 'duplicates: once');
  assert.deepEqual(issuesToClose([issue(1, 'OPEN', 'PacoCartones/Free-LLM-API-Hub')], REPO), [1], 'owner/name compared without case');
  assert.equal(closedByMergeComment(1032), 'Closed by #1032, merged by the merge queue.');
});

test('every merge the manager makes closes the linked issues with GITHUB_TOKEN, without failing the merge', () => {
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const mergePr = src.split('async function mergePr(')[1].split('\n}\n')[0];
  assert.match(mergePr, /if \(res\.ok\) \{[\s\S]*await closeLinkedIssues\(number\);[\s\S]*return \{ ok: true/);
  const close = src.split('async function closeLinkedIssues(')[1].split('\n}\n')[0];
  assert.match(close, /api\(env\.GH_TOKEN, 'POST', '\/graphql'/);
  assert.match(close, /closingIssuesReferences|CLOSING_QUERY/);
  assert.match(close, /state: 'closed', state_reason: 'completed'/);
  assert.doesNotMatch(close, /\bapp\(|APP_TOKEN|park\(/, 'the App token is not used and a failure parks nothing');
  assert.match(close, /catch \(err\) \{\s*closeFailures\+\+;/);
  assert.match(src, /closingIssuesReferences\(first: 25\)/);
  assert.doesNotMatch(workflow('merge-train.yml'), /permission-issues/, 'the App token is not asked for Issues');
});

// --- the regeneration bot follows the manager's merges -----------------------------------------------------------

test('a merge made by the App is regenerated; the App\'s own commits still are not', () => {
  const merge = 'Merge pull request #12 from pacocartones/data/x\n\nUpdate x';
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: merge }).run, true);
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: 'chore(generated): x' }).run, false);
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: 'anything else' }).run, false);
});

// --- waiting for the regeneration bot, and calls GitHub refuses (the real `act` against a fake GitHub) -----------

const MIN = 60 * 1000;
const regen = (id, status, minutesAgo, over = {}) => ({ id, status, conclusion: null, run_started_at: new Date(Date.now() - minutesAgo * MIN).toISOString(), ...over });

test('regenerationRunning: only an unfinished, recent run holds a train', () => {
  const now = Date.now();
  const held = (...runs) => regenerationRunning(runs, now)?.id;
  for (const status of ['queued', 'pending', 'waiting', 'requested', 'in_progress']) assert.equal(held(regen(1, status, 2)), 1, status);
  // Bot down, cancelled or switched off (REGEN_MODE off: the run ends after its gate): the run is over.
  for (const conclusion of ['success', 'failure', 'cancelled', 'timed_out']) assert.equal(held(regen(1, 'completed', 2, { conclusion })), undefined, conclusion);
  assert.equal(held(), undefined, 'no run at all');
  assert.equal(regenerationRunning(undefined, now), undefined);
  // Several merges in a row: one run works, the next waits its turn and the one it replaced is cancelled.
  assert.equal(held(regen(4, 'pending', 1), regen(3, 'completed', 2, { conclusion: 'cancelled' }), regen(2, 'in_progress', 3)), 4);
  assert.equal(held(regen(4, 'pending', 1), regen(2, 'completed', 3)), 4, 'the first is done, the second still has to run');
  // Never for ever; a re-run counts from its own start, not from the first attempt's.
  assert.equal(held(regen(1, 'in_progress', REGEN_WAIT_MS / MIN - 1)), 1);
  assert.equal(held(regen(1, 'in_progress', REGEN_WAIT_MS / MIN + 1)), undefined);
  assert.equal(held(regen(1, 'in_progress', 1, { created_at: '2026-01-01T00:00:00Z' })), 1);
});

/** Run `merge-train.mjs act` on `plan` in the clone `dir`. `answer(method, path)` gives [status, body] for a call the
 * test cares about ('drop': the connection breaks); everything else is a 200. Returns the exit code, the log, the calls that write and the last body sent to each path. */
async function runAct(dir, plan, answer) {
  const writes = []; const bodies = {};
  const server = createServer((req, res) => {
    const path = req.url.replace('/repos/o/r', '');
    bodies[path] = '';
    req.on('data', (d) => { bodies[path] += d; });
    if (req.method !== 'GET') writes.push(`${req.method} ${path}`);
    const reply = answer(req.method, path) ?? [200, { id: 1, number: 60 }];
    if (reply === 'drop') { req.socket.destroy(); return; }
    const [status, body] = reply;
    res.writeHead(status, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const child = spawn(process.execPath, [join(ROOT, 'scripts/merge-train.mjs'), 'act'], {
      cwd: dir,
      env: { ...testGitEnv(), GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: 'o/r', GITHUB_STEP_SUMMARY: '', GH_TOKEN: 'g', APP_TOKEN: 'a', APP_SLUG: 'bot', PLAN: JSON.stringify(plan) },
    });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    const [code] = await once(child, 'close');
    return { code, log, writes, bodies };
  } finally { server.close(); }
}

/** A clone whose origin holds main and, one commit behind it, pull request #5 (branch fix/x). Pushes to github.com go
 * to that origin. */
function trainRepo() {
  const tmp = makeTmpDir('merge-train-act-');
  const origin = join(tmp, 'origin.git').replace(/\\/g, '/'); const dir = join(tmp, 'clone');
  runGit(tmp, ['init', '-q', '--bare', '-b', 'main', origin]);
  runGit(tmp, ['clone', '-q', origin, dir]);
  const commit = (file) => { writeFileSync(join(dir, file), `${file}\n`); runGit(dir, ['add', file]); runGit(dir, ['commit', '-q', '-m', file]); return runGit(dir, ['rev-parse', 'HEAD']).stdout.trim(); };
  runGit(dir, ['checkout', '-q', '-b', 'main']);
  commit('base'); runGit(dir, ['checkout', '-q', '-b', 'fix/x']);
  const head = commit('x'); runGit(dir, ['checkout', '-q', 'main']);
  const main = commit('data');
  runGit(dir, ['push', '-q', 'origin', 'main', 'fix/x', 'fix/x:refs/pull/5/head']);
  runGit(dir, ['config', `url.${origin}.insteadOf`, 'https://x-access-token:a@github.com/o/r.git']);
  return { dir, main, head, branches: () => runGit(dir, ['ls-remote', '--heads', 'origin']).stdout };
}

test('act: no train starts and no branch is synced while the regeneration bot works on main; both go on once it ends or cannot be read', async () => {
  const { dir, main, head, branches } = trainRepo();
  const build = { type: 'build-train', main, solo: [], candidates: [{ number: 5, head }] };
  const sync = { type: 'sync', number: 5, head, branch: 'fix/x', reason: 'x' };
  const runs = (status, list) => (method, path) => (path.startsWith('/actions/workflows/regenerate.yml/runs?branch=main') ? [status, { workflow_runs: list }] : undefined);
  const before = branches();
  const held = await runAct(dir, [build, sync], runs(200, [regen(77, 'in_progress', 1)]));
  assert.equal(held.code, 0, held.log);
  assert.match(held.log, /the train waits: [^\n]*run 77/);
  assert.match(held.log, /merging main into #5 waits: [^\n]*run 77/);
  assert.deepEqual(held.writes, [], 'nobody is parked, no train is opened');
  assert.equal(branches(), before, 'nothing is pushed');
  const failed = await runAct(dir, [build], runs(200, [regen(77, 'completed', 5, { conclusion: 'failure' })]));
  assert.equal(failed.code, 0, failed.log);
  assert.deepEqual(failed.writes, ['POST /pulls'], 'the bot failed: the queue goes on');
  const unread = await runAct(dir, [sync], runs(503, []));
  assert.equal(unread.code, 0, unread.log);
  assert.match(unread.log, /::warning [^\n]*could not read the regeneration runs \(503\)/);
  assert.match(unread.log, /#5: merged main/);
  const offline = await runAct(dir, [build], (method, path) => (path.startsWith('/actions/workflows/') ? 'drop' : undefined));
  assert.equal(offline.code, 0, offline.log);
  assert.match(offline.log, /::warning [^\n]*could not read the regeneration runs \(fetch failed\)/);
  assert.deepEqual(offline.writes, ['POST /pulls'], 'a network error is a warning too');
});

test('act: a refused read of the waiting fork runs, or a refused close of a train, fails the run instead of passing for done', async () => {
  const { dir, head, branches } = trainRepo();
  runGit(dir, ['push', '-q', 'origin', 'main:refs/heads/ci/merge-train-1']);
  const approve = { type: 'approve', number: 5, head };
  const refused = await runAct(dir, [approve], (method, path) => (path.startsWith('/actions/runs') ? [403, { message: 'no' }] : undefined));
  assert.equal(refused.code, 1, refused.log);
  assert.match(refused.log, /::error [^\n]*approve #5: reading its waiting workflow runs: 403 no/);
  assert.doesNotMatch(refused.log, /approved 0 run/);
  const close = { type: 'close-train', train: { number: 50, branch: 'ci/merge-train-1' }, reason: 'failing: x', park: [{ number: 5, reason: 'y' }] };
  const stuck = await runAct(dir, [close], (method, path) => (method === 'PATCH' ? [502, { message: 'bad' }] : undefined));
  assert.equal(stuck.code, 1, stuck.log);
  assert.match(stuck.log, /::error [^\n]*closing train #50: 502 bad/);
  assert.deepEqual(stuck.writes, ['POST /issues/5/labels', 'POST /issues/5/comments', 'PATCH /pulls/50'], 'its member is parked all the same, and the train is not said to be closed');
  assert.match(branches(), /ci\/merge-train-1\n/, 'the branch stays, so the next run finds the train open');
  const closed = await runAct(dir, [close], (method, path) => (path === '/issues/50/comments' ? [500, {}] : undefined));
  assert.equal(closed.code, 0, closed.log);
  assert.match(closed.log, /::warning [^\n]*train #50 is closed \(failing: x\), but the comment failed: 500/);
  assert.doesNotMatch(branches(), /ci\/merge-train-1\n/);
});

test('act: a park whose label or comment GitHub refuses still sends the other, goes on with the plan and ends red', async () => {
  const { dir } = trainRepo();
  const plan = [{ type: 'close-train', train: { number: 50, branch: 'x' }, reason: 'failing: x', park: [{ number: 5, reason: 'why' }] }];
  const all = ['POST /issues/5/labels', 'POST /issues/5/comments', 'PATCH /pulls/50', 'POST /issues/50/comments'];
  const refuse = (path, reply) => runAct(dir, plan, (method, p) => (p === path ? reply : undefined));
  for (const [path, reply, line] of [
    ['/issues/5/labels', [403, { message: 'no' }], /::error [^\n]*#5: parked without its label needs-coordinator \(403 no\)[^\n]*Reason: why/],
    ['/issues/5/comments', [500, {}], /::error [^\n]*#5: parked without its comment \(500 \)[^\n]*Reason: why/],
    ['/issues/5/labels', 'drop', /::error [^\n]*#5: parked without its label needs-coordinator \(fetch failed/],
  ]) {
    const r = await refuse(path, reply);
    assert.equal(r.code, 1, r.log);
    assert.match(r.log, line);
    assert.deepEqual(r.writes, all, path);
  }
  const fine = await refuse('', undefined);
  assert.equal(fine.code, 0, fine.log);
  assert.doesNotMatch(fine.log, /::error/);
});

test('act: a park whose auto-merge call breaks names the pull request and parks the rest; its comment claims only what was done', async () => {
  const { dir } = trainRepo();
  const plan = [{ type: 'close-train', train: { number: 50, branch: 'x' }, reason: 'failing: x', park: [{ number: 5, reason: 'why', autoMergeId: 'PR_5' }, { number: 6, reason: 'why' }] }];
  const broken = await runAct(dir, plan, (method, path) => (path === '/graphql' ? 'drop' : path === '/issues/6/labels' ? [403, { message: 'no' }] : undefined));
  assert.match(broken.log, /::warning [^\n]*#5: could not turn auto-merge off: "fetch failed"/);
  assert.deepEqual(broken.writes, ['POST /graphql', 'POST /issues/5/labels', 'POST /issues/5/comments', 'POST /issues/6/labels', 'POST /issues/6/comments', 'PATCH /pulls/50', 'POST /issues/50/comments']);
  assert.match(broken.bodies['/issues/5/comments'], /It added `needs-coordinator`.*turn auto-merge off and the call failed/);
  assert.match(broken.bodies['/issues/6/comments'], /It tried to add `needs-coordinator` and the call failed/);
  assert.doesNotMatch(broken.bodies['/issues/6/comments'], /It added/);
});

// --- healing a conflicting branch (scripts/merge-train.mjs mergeMainInto) ---------------------------------------

test('merging main into a branch resolves generated files and stops on anything else', async () => {
  const { useRepo, prepareMerges, mergeMainInto, resetTree } = await import('./merge-train.mjs');
  const dir = makeTmpDir('flah-merge-train-heal-');
  const w = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  const g = (...args) => { const r = runGit(dir, args); assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  g('init', '-q', '-b', 'main');
  g('config', 'user.name', 'bot'); g('config', 'user.email', 'bot@example.invalid'); g('config', 'core.autocrlf', 'false');
  g('config', 'commit.gpgsign', 'false');
  w('collections/a.md', '# a 0\n'); w('derived-fingerprints.json', '{"a":0}\n'); w('data/p.json', '0\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  g('checkout', '-qb', 'data/x');
  w('collections/a.md', '# a 1\n'); w('derived-fingerprints.json', '{"a":1}\n');
  g('commit', '-qam', 'branch');
  const branchHead = g('rev-parse', 'HEAD');
  g('checkout', '-q', 'main');
  w('collections/a.md', '# a 2\n'); w('derived-fingerprints.json', '{"a":2}\n');
  g('commit', '-qam', 'main');
  useRepo(dir); prepareMerges();
  g('checkout', '-q', '--detach', branchHead);
  const ok = mergeMainInto('data/x', 'main');
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.resolved.sort(), ['collections/a.md', 'derived-fingerprints.json']);
  assert.equal(readFileSync(join(dir, 'derived-fingerprints.json'), 'utf8'), '{"a":2}\n', 'a generated file takes main');
  assert.equal(readFileSync(join(dir, 'collections/a.md'), 'utf8'), '# a 2\n');
  assert.equal(g('log', '-1', '--format=%P').split(' ').length, 2, 'a merge commit');

  // A conflict in a canonical input is left to a human.
  g('checkout', '-q', 'main'); w('data/p.json', 'main\n'); g('commit', '-qam', 'main data');
  g('checkout', '-q', '--detach', branchHead); w('data/p.json', 'branch\n'); g('commit', '-qam', 'branch data');
  const bad = mergeMainInto('data/x', 'main');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.manual, ['data/p.json']);
  resetTree();
  assert.equal(g('status', '--porcelain'), '', 'the tree is clean again');
  useRepo(process.cwd());
});

// --- auto-merge is the only approval ---------------------------------------------------------------------------

test('a red train of one parks its member with auto-merge turned off; the park comment says how to put it back', () => {
  const one = { base: sha('b'), members: [{ number: 3, head: sha('c') }] };
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(one), checks: RED };
  const failed = planRun(snap({ prs: [pr({ number: 3, headOid: sha('c') })], trains: [train] }), config, NOW);
  assert.deepEqual(failed.actions[0].park, [{ number: 3, reason: 'its merge train failed (failing: Windows tests)', autoMergeId: 'PR_3' }]);
  assert.match(parkComment('x', 'off'), /turned auto-merge off/);
  assert.match(parkComment('x', 'failed'), /turn auto-merge off and the call failed/);
  assert.match(parkComment('x'), /remove `needs-coordinator` and enable auto-merge again/);
  assert.doesNotMatch(parkComment('x', 'off'), /`merge-train`/);
});

test('a train member merged by GitHub (auto-merge) outside the train counts as merged, not as a failure', async () => {
  const merged = actClient({ 5: { state: 'MERGED', headOid: sha('d'), labels: [], autoMerge: null } });
  const res = await mergeTrainMembers(STATE3.members, merged.client, config);
  assert.deepEqual(res.merged, [3, 5]);
  assert.deepEqual(res.outside, [5]);
  assert.equal(res.reason, '#5 was already merged by GitHub (auto-merge), outside the train, so main moved; the rest goes in the next train');
  assert.deepEqual(merged.calls.merge.map(([n]) => n), [3], '#5 is not merged again and #7 waits for the next train');
  const last = actClient({ 7: { state: 'MERGED', headOid: sha('e'), labels: [], autoMerge: null } });
  const all = await mergeTrainMembers(STATE3.members, last.client, config);
  assert.deepEqual([all.merged, all.reason], [[3, 5, 7], 'merged #3, #5, #7 (#7 was already merged by GitHub (auto-merge), outside the train)']);
  // GitHub merged it between the re-read and the merge call: the executor reports mergedElsewhere instead of parking.
  const race = actClient();
  race.client.merge = async (number) => (number === 3 ? { ok: false, mergedElsewhere: true } : { ok: true, sha: sha('9') });
  assert.deepEqual((await mergeTrainMembers(STATE3.members, race.client, config)).merged, [3]);
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const mergePr = src.split('async function mergePr(')[1].split('\n}\n')[0];
  assert.match(mergePr, /state === 'MERGED'[\s\S]*mergedElsewhere: true[\s\S]*await park\(number, [^\n]*now\.id/, 'checked before parking; a refused one is parked with auto-merge off');
});

test('fork waiting runs: approved only for an auto-merge approved pull request, and only on the head read in that run', () => {
  const fork = (over) => pr({ number: 4, isFork: true, checks: PENDING, upToDate: true, actionRequired: true, headOid: sha('4'), ...over });
  assert.deepEqual(planRun(snap({ prs: [fork()] }), config, NOW).actions, [{ type: 'approve', number: 4, head: sha('4'), autoMergeId: 'PR_4' }]);
  assert.deepEqual(planRun(snap({ prs: [fork({ autoMerge: enabled('stranger') })] }), config, NOW).actions, [], 'not enabled by a maintainer: not approved');
  const runs = [
    { id: 1, head_sha: sha('4'), event: 'pull_request' }, { id: 2, head_sha: sha('5'), event: 'pull_request' },
    { id: 3, head_sha: sha('4'), event: 'pull_request_target' },
  ];
  assert.deepEqual(runsToApprove(runs, sha('4')).map((r) => r.id), [1], 'a newer head the manager has not read is never approved');
  assert.deepEqual(runsToApprove(runs, ''), []);
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  assert.match(src.split('async function doApprove(')[1].split('\n}\n')[0], /runsToApprove\(res\.data\?\.workflow_runs, a\.head\)/);
});

test('the executor: the snapshot finds trains and auto-merge pull requests without labels; disabling auto-merge uses the App token', () => {
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  assert.doesNotMatch(src, /pullRequests\([^)]*labels:/, 'no query filters pull requests by label');
  assert.match(src, /open: pullRequests\(states: OPEN, first: 100[^\n]*autoMergeRequest \{ enabledAt \}/);
  assert.match(src, /closed: pullRequests\(states: CLOSED, first: 30, orderBy: \{field: UPDATED_AT, direction: DESC\}\)/);
  assert.match(src, /const trainNumbers = open\.filter\(\(n\) => isTrainPr\(listPr\(n\), config\.botLogin\)\)/);
  assert.match(src, /\(repo\.closed\?\.nodes \?\? \[\]\)\.filter\(\(n\) => isTrainPr\(listPr\(n\), config\.botLogin\)\)/, 'the last closed train is found the same way');
  const fragment = src.split('fragment P on PullRequest {')[1].split('}`;')[0];
  assert.match(fragment, /createdAt id autoMergeRequest \{ enabledAt enabledBy \{ login \} \}\n/);
  assert.doesNotMatch(fragment, /timelineItems|LABELED_EVENT/, 'who added a label no longer matters');
  const disable = src.split('async function disableAutoMerge(')[1].split('\n}\n')[0];
  assert.match(disable, /api\(env\.APP_TOKEN, 'POST', '\/graphql', \{ query: DISABLE_AUTO_MERGE/);
  assert.match(src, /disablePullRequestAutoMerge\(input: \{pullRequestId: \$id\}\)/);
  assert.doesNotMatch(src, /enablePullRequestAutoMerge|update-branch/, 'the manager never enables auto-merge and no longer updates branches through GitHub');
  // The train body is written once when the train is opened and once (with the record) when it is closed, with the
  // tokens and permissions the act job already has: no check run, no commit status.
  assert.match(src, /formatTrainState\(\{ base: a\.main, members, solo: a\.solo \?\? \[\] \}\)/);
  assert.match(src.split('async function closeTrain(')[1].split('\n}\n')[0], /gh\('PATCH', `\/pulls\/\$\{train\.number\}`, \{ state: 'closed', \.\.\.\(body \? \{ body \} : \{\}\) \}\)/);
  assert.doesNotMatch(src, /check-runs|\/statuses\//);
});

test('no code path adds or removes merge-train, merge-train-run or merge-train-solo, and nothing creates labels', () => {
  const sources = ['scripts/merge-train.mjs', 'scripts/lib/merge-train.mjs', '.github/workflows/merge-train.yml', '.github/workflows/merge-train-kick.yml'];
  for (const file of sources) {
    // The HTTP user agent and the action that merges a green train share the name; neither is a label.
    const text = readFileSync(join(ROOT, file), 'utf8').replace("'user-agent': 'merge-train'", '').replace(/(case |type: )'merge-train'/g, '');
    assert.doesNotMatch(text, /merge-train-run|merge-train-solo|\bTRAIN_LABEL\b|\bSOLO\b/, `${file}: the train and solo labels are gone`);
    assert.doesNotMatch(text, /['"`]merge-train['"`]|\blabels\/merge-train\b|\bLABEL\b/, `${file}: the merge-train label is not named`);
    assert.doesNotMatch(text, /'\/labels'|ensure-labels|DELETE[^\n]*\/labels\//, `${file}: no label is created or removed`);
  }
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const labelWrites = [...src.matchAll(/\/issues\/\$\{number\}\/labels`, \{ labels: \[([^\]]+)\] \}/g)].map((m) => m[1]);
  assert.deepEqual(labelWrites, ['NEEDS_COORDINATOR'], 'the only label the manager writes');
  assert.deepEqual(Object.keys(LABELS), [NEEDS_COORDINATOR]);
});

test('workflows: no workflow under .github/workflows mentions MERGE_TRAIN_SIGNAL; the kick wakes the manager on auto-merge, blocked and needs-coordinator', () => {
  for (const f of readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n))) {
    assert.doesNotMatch(readFileSync(join(ROOT, '.github/workflows', f), 'utf8'), /MERGE_TRAIN_SIGNAL/, f);
  }
  const wf = workflow('merge-train.yml');
  const [, , act] = wf.split(/\n {2}(?:plan|act):\n/);
  assert.match(act, /issues: write # closing the issues a merged pull request links/);
  const kick = workflow('merge-train-kick.yml');
  assert.match(kick, /types: \[labeled, auto_merge_enabled, auto_merge_disabled\]/);
  assert.doesNotMatch(kick, /synchronize|ready_for_review|MERGE_TRAIN_SIGNAL|merge-train'/);
  const cond = kick.split('\n  kick:\n')[1].split('\n    runs-on:')[0];
  const branches = cond.split(/\n {8}\|\| /);
  assert.equal(branches.length, 2, 'workflow_run, and the pull_request_target events');
  assert.match(branches[1], /auto_merge_enabled[\s\S]*auto_merge_disabled/);
  assert.match(branches[1], /github\.event\.action == 'labeled' && github\.event\.pull_request\.auto_merge[\s\S]*'blocked'[\s\S]*'needs-coordinator'/);
  assert.equal(kick.match(/^ {2}[a-z]+:$/gm).length, 1, 'one job: the kick');
  assert.match(kick, /permissions:\n {6}actions: write # workflow_dispatch of merge-train\.yml/);
});
