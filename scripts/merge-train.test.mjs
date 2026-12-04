// The merge manager (docs/maintenance/merge-train.md): its pure decisions (scripts/lib/merge-train.mjs), the conflict
// rules on a real git repository, the shape of its two workflows, and the regeneration bot still following the
// merges the manager makes with the same App.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BLOCKED, DEFAULT_REQUIRED_CHECKS, LABEL, LABELS, NEEDS_COORDINATOR, SOLO, TRAIN_PREFIX, TRAIN_TIMEOUT_MS, blameFailedTrain,
  checksState, classifyPr, closedByMergeComment, conflictStrategy, evaluateTrain, issuesToClose, formatTrainState, infoAttributes, lastLabeler,
  mergeTrainMembers, movedOnlyByBot, normalizeContexts, parseConfig, parseMode, parseTrainState, pickTrain, planRun,
  recheckBeforeMerge, resolveStampConflicts, safeBranch, trainBranch,
} from './lib/merge-train.mjs';
import { loopGuard, pagesDeploy } from './lib/regenerate.mjs';
import { makeTmpDir } from './lib/tmp.mjs';
import { testGitEnv } from './lib/test-tools.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = (name) => readFileSync(join(ROOT, '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n');
const BOT = 'free-llm-api-hub-regen[bot]';
const config = parseConfig({ GITHUB_REPOSITORY: 'pacocartones/free-llm-api-hub', MERGE_TRAIN_MODE: 'on', REGEN_APP_SLUG: 'free-llm-api-hub-regen' });
const sha = (c) => c.repeat(40);
const GREEN = checksState(DEFAULT_REQUIRED_CHECKS.map((name) => ({ name, result: 'pass', at: '1' })), DEFAULT_REQUIRED_CHECKS);
const pr = (over = {}) => ({
  number: 10, isDraft: false, isFork: false, mergeable: 'MERGEABLE', labels: [LABEL], unresolvedThreads: 0, checks: GREEN,
  labeledBy: 'pacocartones', upToDate: true, touchesWorkflows: false, headOid: sha('a'), headRef: 'fix/x', ...over,
});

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
  // A job that calls a reusable workflow reports "<caller job name> / <called job name>".
  assert.ok(DEFAULT_REQUIRED_CHECKS.includes('commits / Commit policy'));
  assert.ok(!DEFAULT_REQUIRED_CHECKS.includes('commit policy'), 'the old local check no longer reports');
  assert.match(workflow('commit-policy.yml'), /\n {2}commits:\n {4}name: commits\n/);
  assert.ok(!DEFAULT_REQUIRED_CHECKS.some((n) => /not.blocked/i.test(n)), 'the manager skips a blocked pull request itself');
  assert.deepEqual(c.labelers, ['pacocartones']);
  assert.equal(c.mergeMethod, 'merge');
  assert.equal(c.maxTrain, 6);
  assert.equal(c.botLogin, '');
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
    { __typename: 'StatusContext', context: 'commits / Commit policy', state: 'SUCCESS', createdAt: '2026-01-01T00:00:00Z' },
    { __typename: 'CheckRun', name: 'Lighthouse accessibility and performance', status: 'COMPLETED', conclusion: 'SKIPPED' },
    null,
  ]);
  const s = checksState(ctx, DEFAULT_REQUIRED_CHECKS);
  assert.equal(s.state, 'pending');
  assert.deepEqual(s.missing, ['Windows tests', 'Analyze (javascript-typescript)']);
  assert.deepEqual(s.failing, []);
  const red = checksState([...ctx, { name: 'Windows tests', result: 'fail', at: '2026-01-02' }], DEFAULT_REQUIRED_CHECKS);
  assert.equal(red.state, 'red', 'a failure wins over a missing check');
  assert.deepEqual(red.failing, ['Windows tests']);
  assert.equal(GREEN.state, 'green');
});

test('the last labeler is the actor of the latest merge-train LabeledEvent', () => {
  assert.equal(lastLabeler([]), null);
  assert.equal(lastLabeler([{ label: { name: LABEL }, actor: { login: 'a' } }, { label: { name: 'x' }, actor: { login: 'b' } }, { label: { name: LABEL }, actor: { login: 'c' } }]), 'c');
});

// --- one pull request --------------------------------------------------------------------------------------------

test('classifyPr: a green, mergeable, approved pull request is a candidate', () => {
  assert.equal(classifyPr(pr(), config).action, 'candidate');
});

test('classifyPr: parked, in the train, draft or still computing means hands off', () => {
  assert.equal(classifyPr(pr({ labels: [LABEL, NEEDS_COORDINATOR] }), config).action, 'skip');
  assert.equal(classifyPr(pr({ inTrain: true, mergeable: 'CONFLICTING' }), config).action, 'skip');
  assert.equal(classifyPr(pr({ isDraft: true }), config).action, 'wait');
  assert.equal(classifyPr(pr({ mergeable: 'UNKNOWN' }), config).action, 'wait');
  assert.equal(classifyPr(pr({ labeledBy: null }), config).action, 'wait');
});

test('classifyPr: a pull request labelled blocked is skipped, never revoked or parked', () => {
  const blocked = (over) => classifyPr(pr({ labels: [LABEL, BLOCKED], ...over }), config);
  assert.deepEqual(blocked(), { action: 'skip', reason: 'labelled blocked' });
  assert.deepEqual(blocked({ labeledBy: 'stranger' }), { action: 'skip', reason: 'labelled blocked' }, 'not revoked even if a stranger added merge-train');
  assert.equal(blocked({ unresolvedThreads: 2, touchesWorkflows: true }).action, 'skip', 'not parked either');
  assert.deepEqual(classifyPr(pr({ labels: [LABEL, NEEDS_COORDINATOR], labeledBy: 'stranger' }), config), { action: 'skip', reason: 'labelled needs-coordinator' });
  assert.equal(classifyPr(pr({ labels: [LABEL] }), config).action, 'candidate', 'removing blocked puts it back');
  assert.ok(!(BLOCKED in LABELS), 'the manager does not create the label: people manage it');
});

test('classifyPr: a label from someone outside MERGE_TRAIN_LABELERS is revoked', () => {
  const r = classifyPr(pr({ labeledBy: 'stranger' }), config);
  assert.equal(r.action, 'revoke');
  assert.match(r.reason, /@stranger/);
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
  const c = (number, labels = [LABEL]) => ({ number, labels });
  assert.deepEqual(pickTrain([c(9), c(3), c(5)], 2).map((x) => x.number), [3, 5]);
  assert.deepEqual(pickTrain([c(9), c(3), c(5, [LABEL, SOLO])], 6).map((x) => x.number), [5]);
});

test('main may move under a train only by regeneration-bot commits on generated files', () => {
  const bot = { author: BOT, subject: 'chore(generated): regenerate derived files for abc', files: ['README.md', 'site/index.html', 'site/og/groq.png'] };
  assert.equal(movedOnlyByBot([], BOT), true);
  assert.equal(movedOnlyByBot([bot], BOT), true);
  assert.equal(movedOnlyByBot([{ ...bot, author: 'Paco Cartones' }], BOT), false);
  assert.equal(movedOnlyByBot([{ ...bot, subject: 'feat: x' }], BOT), false);
  assert.equal(movedOnlyByBot([{ ...bot, files: ['data/providers.json'] }], BOT), false);
  assert.equal(movedOnlyByBot([bot], ''), false, 'without an App nothing counts as the bot');
});

const STATE = { base: sha('b'), members: [{ number: 3, head: sha('c') }, { number: 5, head: sha('d') }] };
const trainOf = (over = {}) => ({ number: 50, author: 'free-llm-api-hub-regen', createdAt: '2026-11-27T10:00:00Z', state: STATE, checks: GREEN, ...over });
const membersMap = (over = {}) => new Map([[3, pr({ number: 3, headOid: sha('c') })], [5, pr({ number: 5, headOid: sha('d'), ...over })]]);
const NOW = Date.parse('2026-11-27T11:00:00Z');

test('evaluateTrain: green, heads unchanged and main fine means merge', () => {
  assert.equal(evaluateTrain({ train: trainOf(), members: membersMap(), mainOk: true, now: NOW, botLogin: BOT }).action, 'merge');
});

test('evaluateTrain: a moved head, a lost label, a parked member, main moved or a foreign author abandon the train', () => {
  const ev = (over) => evaluateTrain({ train: trainOf(), members: membersMap(), mainOk: true, now: NOW, botLogin: BOT, ...over });
  assert.equal(ev({ members: membersMap({ headOid: sha('e') }) }).action, 'abandon');
  assert.equal(ev({ members: new Map([[3, pr({ number: 3, headOid: sha('c') })]]) }).action, 'abandon');
  assert.equal(ev({ members: membersMap({ labels: [LABEL, NEEDS_COORDINATOR] }) }).action, 'abandon');
  assert.equal(ev({ mainOk: false }).action, 'abandon');
  assert.equal(ev({ train: trainOf({ author: 'someone' }) }).action, 'abandon');
  assert.equal(ev({ train: trainOf({ state: null }) }).action, 'abandon');
});

test('evaluateTrain: a member marked blocked abandons the train; needs-coordinator keeps its reason', () => {
  const ev = (labels) => evaluateTrain({ train: trainOf(), members: membersMap({ labels }), mainOk: true, now: NOW, botLogin: BOT });
  assert.deepEqual(ev([LABEL, BLOCKED]), { action: 'abandon', reason: '#5 was marked blocked' });
  assert.deepEqual(ev([LABEL, NEEDS_COORDINATOR]), { action: 'abandon', reason: '#5 was handed to the coordinator' });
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

const snap = (over = {}) => ({ prs: [], trains: [], orphanBranches: [], main: sha('b'), mainCommitsSince: () => [], missingLabels: [], ...over });
const types = (plan) => plan.actions.map((a) => a.type);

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

test('planRun: a red train of several marks its members solo; labels, orphans and extra trains are cleaned up', () => {
  const red = checksState([{ name: 'Dataset integrity', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  const mk = (number) => ({ number, branch: `ci/merge-train-${number}`, author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(STATE), checks: red });
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d') })];
  const plan = planRun(snap({ prs, trains: [mk(40), mk(50)], orphanBranches: ['ci/merge-train-old'], missingLabels: [SOLO] }), config, NOW);
  assert.deepEqual(types(plan).slice(0, 4), ['ensure-labels', 'delete-branch', 'close-train', 'close-train']);
  const closeRed = plan.actions.find((a) => a.type === 'close-train' && a.train.number === 50);
  assert.deepEqual(closeRed.solo, [3, 5]);
  assert.equal(plan.actions.find((a) => a.type === 'close-train' && a.train.number === 40).reason, 'more than one train was open');
  const next = plan.actions.find((a) => a.type === 'build-train');
  assert.deepEqual(next.candidates.map((c) => c.number), [3], 'the same run retries the first member alone, not the same train');
  assert.equal(next.candidates[0].solo, true);
});

test('planRun: a red train of one parks its member and starts nothing with it', () => {
  const red = checksState([{ name: 'Dataset integrity', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  const one = { base: sha('b'), members: [{ number: 3, head: sha('c') }] };
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(one), checks: red };
  const plan = planRun(snap({ prs: [pr({ number: 3, headOid: sha('c') })], trains: [train] }), config, NOW);
  assert.deepEqual(types(plan), ['close-train']);
  assert.deepEqual(plan.actions[0].park.map((p) => p.number), [3]);
});

test('planRun: a blocked member closes the train, the next one is built without it, and the log says why', () => {
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(STATE), checks: GREEN };
  const prs = [pr({ number: 3, headOid: sha('c') }), pr({ number: 5, headOid: sha('d'), labels: [LABEL, BLOCKED], labeledBy: 'stranger' })];
  const plan = planRun(snap({ prs, trains: [train] }), config, NOW);
  assert.deepEqual(types(plan), ['close-train', 'merge']);
  assert.equal(plan.actions[0].reason, '#5 was marked blocked');
  assert.deepEqual(plan.actions[0].park, []);
  assert.equal(plan.actions[1].number, 3);
  assert.ok(plan.log.includes('#5: skip (labelled blocked)'));
});

test('planRun: parks, revokes and fork approvals become actions; waiting pull requests only reach the log', () => {
  const prs = [pr({ number: 1, unresolvedThreads: 1 }), pr({ number: 2, labeledBy: 'x' }), pr({ number: 3, isFork: true, checks: checksState([], DEFAULT_REQUIRED_CHECKS), actionRequired: true }), pr({ number: 4, isDraft: true })];
  const plan = planRun(snap({ prs }), config, NOW);
  assert.deepEqual(types(plan), ['park', 'revoke', 'approve']);
  assert.ok(plan.log.some((l) => l.startsWith('#4: wait')));
});

// --- re-read just before each merge (scripts/merge-train.mjs act) -----------------------------------------------

// A mock of what the act job reaches: `now` is what GitHub says about each pull request when it is read again (the
// plan saw every member open, labelled merge-train only, at its train head); `merge` records the merge calls.
const actClient = (now = {}) => {
  const calls = { read: [], merge: [] };
  let main = sha('b');
  const client = {
    readPr: async (number) => { calls.read.push(number); return number in now ? now[number] : { state: 'OPEN', headOid: STATE3.members.find((m) => m.number === number).head, labels: [LABEL] }; },
    merge: async (number, head) => { calls.merge.push([number, head]); main = sha(String(number % 10)); return { ok: true, sha: main }; },
    mainAt: async (expected) => main === expected,
  };
  return { client, calls };
};
const STATE3 = { base: sha('b'), members: [{ number: 3, head: sha('c') }, { number: 5, head: sha('d') }, { number: 7, head: sha('e') }] };

test('recheckBeforeMerge: a clean member may merge; blocked, needs-coordinator, a lost label, a moved head or a closed one may not', () => {
  const m = { number: 5, head: sha('d') };
  const now = (over = {}) => ({ state: 'OPEN', headOid: sha('d'), labels: [LABEL], ...over });
  assert.equal(recheckBeforeMerge(m, now()), null);
  assert.equal(recheckBeforeMerge(m, now({ labels: [LABEL, BLOCKED] })), '#5 was marked blocked before its merge');
  assert.equal(recheckBeforeMerge(m, now({ labels: [LABEL, NEEDS_COORDINATOR] })), '#5 was handed to the coordinator before its merge');
  assert.equal(recheckBeforeMerge(m, now({ labels: [] })), '#5 lost the merge-train label before its merge');
  assert.equal(recheckBeforeMerge(m, now({ headOid: sha('f') })), '#5 has new commits since the plan');
  assert.equal(recheckBeforeMerge(m, now({ state: 'CLOSED' })), '#5 was closed before its merge');
  assert.equal(recheckBeforeMerge(m, null), '#5 could not be read again before its merge', 'a failed read merges nothing');
});

test('act: a clean train re-reads each member just before its merge and merges them all', async () => {
  const { client, calls } = actClient();
  const res = await mergeTrainMembers(STATE3.members, client);
  assert.deepEqual(res, { merged: [3, 5, 7], reason: 'merged #3, #5, #7' });
  assert.deepEqual(calls.read, [3, 5, 7]);
  assert.deepEqual(calls.merge, STATE3.members.map((m) => [m.number, m.head]));
});

test('act: a member marked blocked between plan and act is not merged, nor the members after it; the train closes with that reason', async () => {
  const { client, calls } = actClient({ 5: { state: 'OPEN', headOid: sha('d'), labels: [LABEL, BLOCKED] } });
  const res = await mergeTrainMembers(STATE3.members, client);
  assert.deepEqual(calls.merge.map(([n]) => n), [3], '#3 stays merged; #5 and #7 are not merged');
  assert.deepEqual(calls.read, [3, 5], '#7 is not even read');
  assert.deepEqual(res, { merged: [3], reason: '#5 was marked blocked before its merge (merged before it: #3)' });
});

test('act: the same for a member handed to the coordinator between plan and act', async () => {
  const { client, calls } = actClient({ 3: { state: 'OPEN', headOid: sha('c'), labels: [LABEL, NEEDS_COORDINATOR] } });
  const res = await mergeTrainMembers(STATE3.members, client);
  assert.deepEqual(calls.merge, [], 'nothing is merged');
  assert.deepEqual(res, { merged: [], reason: '#3 was handed to the coordinator before its merge' });
});

test('act: the same for a member whose head moved, or that lost merge-train, between plan and act', async () => {
  const moved = actClient({ 7: { state: 'OPEN', headOid: sha('f'), labels: [LABEL] } });
  const res = await mergeTrainMembers(STATE3.members, moved.client);
  assert.deepEqual(moved.calls.merge.map(([n]) => n), [3, 5]);
  assert.deepEqual(res, { merged: [3, 5], reason: '#7 has new commits since the plan (merged before it: #3, #5)' });
  const unlabelled = actClient({ 5: { state: 'OPEN', headOid: sha('d'), labels: [] } });
  assert.equal((await mergeTrainMembers(STATE3.members, unlabelled.client)).reason, '#5 lost the merge-train label before its merge (merged before it: #3)');
  assert.deepEqual(unlabelled.calls.merge.map(([n]) => n), [3]);
});

test('act: a refused merge or main moving still stops the train as before', async () => {
  const refused = actClient();
  refused.client.merge = async (number) => { refused.calls.merge.push([number]); return { ok: false }; };
  assert.deepEqual(await mergeTrainMembers(STATE3.members, refused.client), { merged: [], reason: '#3 could not be merged' });
  const moved = actClient();
  moved.client.mainAt = async () => false;
  assert.deepEqual(await mergeTrainMembers(STATE3.members, moved.client), { merged: [3], reason: 'main moved while merging (after #3); the rest goes in the next train' });
  assert.deepEqual(moved.calls.read, [3], 'main is checked before the member is read');
});

test('act: the executor reads one pull request with a small GraphQL query and uses the re-check for trains and direct merges', async () => {
  const { readPrNow } = await import('./merge-train.mjs');
  const realFetch = globalThis.fetch;
  const sent = [];
  try {
    globalThis.fetch = async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ data: { repository: { pullRequest: { state: 'OPEN', headRefOid: sha('d'), labels: { nodes: [{ name: LABEL }, { name: BLOCKED }] } } } } }));
    };
    assert.deepEqual(await readPrNow(5), { state: 'OPEN', headOid: sha('d'), labels: [LABEL, BLOCKED] });
    assert.equal(sent.length, 1, 'one query per pull request');
    assert.match(sent[0].url, /\/graphql$/);
    assert.equal(sent[0].body.variables.number, 5);
    assert.match(sent[0].body.query, /pullRequest\(number: \$number\)[\s\S]*state headRefOid labels\(first: 100\)/);
    globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{ message: 'x' }] }));
    assert.equal(await readPrNow(5), null, 'a failed read is null, so nothing is merged');
    globalThis.fetch = async () => { throw new Error('network'); };
    assert.equal(await readPrNow(5), null);
  } finally { globalThis.fetch = realFetch; }
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const train = src.split('async function doMergeTrain(')[1].split('\n}\n')[0];
  assert.match(train, /mergeTrainMembers\(a\.members, \{[\s\S]*readPr: readPrNow, merge: mergePr/);
  assert.match(train, /await closeTrain\(a\.train, reason\)/);
  const direct = src.split('async function doMerge(')[1].split('\n}\n')[0];
  assert.match(direct, /recheckBeforeMerge\(\{ number: a\.number, head: a\.head \}, await readPrNow\(a\.number\)\)[\s\S]*if \(why\) return[\s\S]*await mergePr/);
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
    createdAt: '2026-01-01T00:00:00Z', author: { login: 'someone' }, labels: { nodes: [{ name: LABEL }] },
    reviewThreads: { nodes: threads, pageInfo: { hasNextPage } }, timelineItems: { nodes: [] },
    commits: { nodes: [{ commit: { oid: sha('a'), statusCheckRollup: { contexts: { nodes: [] } } } }] },
  });
  const resolved = Array.from({ length: 100 }, () => ({ isResolved: true }));
  const more = normalizePr(node(resolved, true));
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

test('conflictStrategy: union, stamp, main for generated outputs, manual for the rest', () => {
  assert.equal(conflictStrategy('site/styles.css'), 'union');
  assert.equal(conflictStrategy('scripts/build.test.mjs'), 'union');
  assert.equal(conflictStrategy('site/index.html'), 'stamp');
  for (const p of ['derived-fingerprints.json', 'README.md', 'site/sitemap.xml', 'site/providers/groq.html', 'site/og/groq.png', 'collections/free-chat.md']) assert.equal(conflictStrategy(p), 'main', p);
  for (const p of ['data/providers.json', 'site/app.js', 'scripts/build.mjs', 'CHANGELOG.md', '.github/workflows/x.yml']) assert.equal(conflictStrategy(p), 'manual', p);
});

test('resolveStampConflicts takes main only where the sides differ in ?v= stamps', () => {
  const file = (a, b) => `<head>\n<<<<<<< HEAD\n${a}\n=======\n${b}\n>>>>>>> refs/remotes/origin/main\n</head>`;
  const ok = resolveStampConflicts(file('<link href="/styles.css?v=aaa1">', '<link href="/styles.css?v=bbb2">'));
  assert.deepEqual(ok, { ok: true, text: '<head>\n<link href="/styles.css?v=bbb2">\n</head>' });
  assert.equal(resolveStampConflicts(file('<p>ours</p>', '<p>theirs</p>')).ok, false);
  assert.equal(resolveStampConflicts('no conflict').ok, false, 'nothing to resolve is not a resolution');
  assert.equal(resolveStampConflicts('<<<<<<< HEAD\nx\n=======\n').ok, false, 'an unterminated hunk');
  const diff3 = '<<<<<<< HEAD\na?v=1\n||||||| base\na?v=0\n=======\na?v=2\n>>>>>>> main';
  assert.deepEqual(resolveStampConflicts(diff3), { ok: true, text: 'a?v=2' });
});

const runGit = (cwd, args) => {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', env: testGitEnv() });
  return r;
};

test('on a real repository, .git/info/attributes unions styles.css and ignores a branch asking for its own driver', () => {
  const dir = makeTmpDir('flah-merge-train-');
  const w = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  assert.equal(runGit(dir, ['init', '-q', '-b', 'main']).status, 0);
  w('site/styles.css', 'a {}\n'); w('data/x.json', '1\n');
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'base']);
  runGit(dir, ['checkout', '-qb', 'feature']);
  w('site/styles.css', 'a {}\n.feature {}\n'); w('data/x.json', '2\n');
  w('.gitattributes', 'data/x.json merge=union\n'); // a branch must not choose how its conflicts resolve
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'feature']);
  runGit(dir, ['checkout', '-q', 'main']);
  w('site/styles.css', 'a {}\n.main {}\n'); w('data/x.json', '3\n');
  runGit(dir, ['add', '-A']); runGit(dir, ['commit', '-qm', 'main moves']);
  runGit(dir, ['checkout', '-q', 'feature']);
  writeFileSync(join(dir, '.git/info/attributes'), infoAttributes());
  const merge = runGit(dir, ['merge', '--no-edit', 'main']);
  assert.notEqual(merge.status, 0, 'data/x.json still conflicts');
  const unmerged = runGit(dir, ['diff', '--name-only', '--diff-filter=U']).stdout.trim().split('\n');
  assert.deepEqual(unmerged, ['data/x.json']);
  const css = readFileSync(join(dir, 'site/styles.css'), 'utf8');
  assert.ok(css.includes('.feature {}') && css.includes('.main {}') && !css.includes('<<<<<<<'), css);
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

test('merge-train-kick.yml: no checkout, no repository code, and the revoke job is never cancelled by a kick', () => {
  const wf = workflow('merge-train-kick.yml');
  assert.doesNotMatch(wf, /actions\/checkout|node scripts\/|npm /);
  assert.match(wf, /gh workflow run merge-train\.yml --ref main/);
  const revoke = wf.split('\n  revoke:\n')[1];
  assert.ok(revoke, 'a revoke job exists');
  assert.doesNotMatch(revoke, /concurrency:/);
  assert.match(revoke, /head\.repo\.full_name != github\.repository/);
  // Each CI workflow the kick listens to exists under that name.
  const names = wf.match(/workflows: \[([^\]]+)\]/)[1].split(',').map((s) => s.trim().replace(/'/g, ''));
  const all = ['verify.yml', 'commit-policy.yml', 'lighthouse.yml', 'codeql.yml'].map((f) => workflow(f).match(/^name: (.+)$/m)[1].trim());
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

test('a merge made by the App is regenerated and deployed; the App\'s own commits still are not', () => {
  const merge = 'Merge pull request #12 from pacocartones/data/x\n\nUpdate x';
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: merge }).run, true);
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: 'chore(generated): x' }).run, false);
  assert.equal(loopGuard({ mode: 'push', event: 'push', actor: BOT, botLogin: BOT, headMessage: 'anything else' }).run, false);
  const base = { mode: 'push', event: 'push', actor: BOT, botLogin: BOT };
  assert.equal(pagesDeploy({ ...base, headMessage: merge, changed: ['data/providers.json'] }).deploy, false, 'the bot run that follows deploys');
  assert.equal(pagesDeploy({ ...base, headMessage: merge, changed: ['site/app.js'] }).deploy, true);
  assert.equal(pagesDeploy({ ...base, headMessage: 'chore(generated): x', changed: ['site/app.js'] }).deploy, false);
});

// --- healing a conflicting branch (scripts/merge-train.mjs mergeMainInto) ---------------------------------------

test('merging main into a branch resolves generated files, stamps and union files, and stops on anything else', async () => {
  const { useRepo, prepareMerges, mergeMainInto, resetTree } = await import('./merge-train.mjs');
  const dir = makeTmpDir('flah-merge-train-heal-');
  const w = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  const g = (...args) => { const r = runGit(dir, args); assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  g('init', '-q', '-b', 'main');
  g('config', 'user.name', 'bot'); g('config', 'user.email', 'bot@example.invalid'); g('config', 'core.autocrlf', 'false');
  g('config', 'commit.gpgsign', 'false');
  w('site/index.html', '<link href="/styles.css?v=0">\n<p>home</p>\n'); w('site/styles.css', 'a {}\n');
  w('derived-fingerprints.json', '{"a":0}\n'); w('data/p.json', '0\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  g('checkout', '-qb', 'data/x');
  w('site/index.html', '<link href="/styles.css?v=1">\n<p>home</p>\n'); w('site/styles.css', 'a {}\n.x {}\n'); w('derived-fingerprints.json', '{"a":1}\n');
  g('commit', '-qam', 'branch');
  const branchHead = g('rev-parse', 'HEAD');
  g('checkout', '-q', 'main');
  w('site/index.html', '<link href="/styles.css?v=2">\n<p>home</p>\n'); w('site/styles.css', 'a {}\n.m {}\n'); w('derived-fingerprints.json', '{"a":2}\n');
  g('commit', '-qam', 'main');
  useRepo(dir); prepareMerges();
  g('checkout', '-q', '--detach', branchHead);
  const ok = mergeMainInto('data/x', 'main');
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.resolved.sort(), ['derived-fingerprints.json', 'site/index.html']);
  assert.equal(readFileSync(join(dir, 'derived-fingerprints.json'), 'utf8'), '{"a":2}\n', 'a generated file takes main');
  assert.equal(readFileSync(join(dir, 'site/index.html'), 'utf8'), '<link href="/styles.css?v=2">\n<p>home</p>\n');
  assert.match(readFileSync(join(dir, 'site/styles.css'), 'utf8'), /\.x \{\}[\s\S]*\.m \{\}|\.m \{\}[\s\S]*\.x \{\}/);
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

// --- the auto-merge signal (MERGE_TRAIN_SIGNAL both | automerge) -------------------------------------------------

const AM = await import('./lib/merge-train.mjs');
const configBoth = parseConfig({ GITHUB_REPOSITORY: 'pacocartones/free-llm-api-hub', MERGE_TRAIN_MODE: 'on', REGEN_APP_SLUG: 'free-llm-api-hub-regen', MERGE_TRAIN_SIGNAL: 'both' });
const configAuto = { ...configBoth, signal: 'automerge' };
const enabled = (by = 'pacocartones', at = '2026-12-01T10:00:00Z') => ({ enabledAt: at, enabledBy: by });
// An open pull request with auto-merge enabled and no merge-train label, as plan() hands it to planRun.
const apr = (over = {}) => pr({ labels: [], id: `PR_${over.number ?? 10}`, autoMerge: enabled(), labeledBy: null, ...over });
const PENDING = checksState([], DEFAULT_REQUIRED_CHECKS);
const RED = checksState([{ name: 'Windows tests', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);

test('MERGE_TRAIN_SIGNAL: label by default and for anything unknown; both and automerge turn the auto-merge path on', () => {
  assert.equal(config.signal, 'label');
  for (const v of [undefined, '', 'label', 'on', 'auto', 'yes']) assert.equal(AM.parseSignal(v), 'label', String(v));
  assert.equal(AM.parseSignal(' Both '), 'both');
  assert.equal(AM.parseSignal('automerge'), 'automerge');
  assert.equal(AM.automergeOn(config), false);
  assert.equal(AM.automergeOn(configBoth), true);
  assert.equal(AM.automergeOn(configAuto), true);
});

test('label signal: auto-merge pull requests in the snapshot are ignored and the label path is unchanged', () => {
  const plan = planRun(snap({ prs: [pr({ number: 7 })], autoPrs: [apr({ number: 8, upToDate: false })] }), config, NOW);
  assert.deepEqual(types(plan), ['merge']);
  assert.ok(!plan.log.some((l) => /auto-merge/.test(l)));
  // A labelled pull request read with auto-merge fields changes nothing either.
  const parked = planRun(snap({ prs: [pr({ number: 7, unresolvedThreads: 1, id: 'PR_7', autoMerge: enabled() })] }), config, NOW);
  assert.deepEqual(parked.actions, [{ type: 'park', number: 7, reason: '1 unresolved review thread(s)' }]);
});

test('both: a label-only, an auto-merge-only and a pull request with both are each handled once, on their own path', () => {
  const prs = [pr({ number: 3 }), pr({ number: 5, id: 'PR_5', autoMerge: enabled(), upToDate: false })];
  const plan = planRun(snap({ prs, autoPrs: [apr({ number: 9, upToDate: false })] }), configBoth, NOW);
  assert.deepEqual(types(plan), ['update-branch', 'build-train']);
  assert.deepEqual(plan.actions[1].candidates.map((c) => c.number), [3, 5], 'the one with both rides the label path');
  assert.deepEqual(plan.actions[0].candidates.map((c) => c.number), [9], 'only the auto-merge-only one gets a branch update');
  assert.ok(plan.log.includes('#5: has merge-train and auto-merge (enabled by @pacocartones): the label path only'));
  assert.equal(planRun(snap({ prs, autoPrs: [apr({ number: 9, upToDate: false })] }), configAuto, NOW).actions.length, 2, 'automerge mode still runs the label path for labelled pull requests');
});

test('auto-merge enabled by someone outside MERGE_TRAIN_LABELERS is only mentioned in the summary', () => {
  const stranger = apr({ number: 4, autoMerge: enabled('stranger'), upToDate: false });
  const plan = planRun(snap({ autoPrs: [stranger] }), configBoth, NOW);
  assert.deepEqual(plan.actions, [], 'no comment, no label, no disabling, no update');
  assert.match(plan.log.join('\n'), /#4 \(auto-merge\): ignore \(auto-merge was enabled by @stranger, who is not in MERGE_TRAIN_LABELERS/);
  assert.equal(AM.classifyAutoMergePr(stranger, configBoth).action, 'ignore');
  const both = planRun(snap({ prs: [pr({ number: 6, labels: [LABEL], id: 'PR_6', autoMerge: enabled('stranger') })] }), configBoth, NOW);
  assert.deepEqual(both.actions.filter((a) => a.type === 'disable-automerge'), [], 'not on a labelled one either');
});

test('blocked or needs-coordinator turns auto-merge off whoever enabled it', () => {
  for (const by of ['stranger', null]) {
    const blocked = AM.classifyAutoMergePr(apr({ number: 4, autoMerge: enabled(by), upToDate: false, labels: [BLOCKED] }), configBoth);
    assert.deepEqual(blocked, { action: 'disable', reason: 'labelled blocked: auto-merge is turned off; enable it again after unblocking' }, String(by));
    const handed = AM.classifyAutoMergePr(apr({ number: 4, autoMerge: enabled(by), upToDate: false, labels: [NEEDS_COORDINATOR] }), configBoth);
    assert.deepEqual(handed, { action: 'disable', reason: 'labelled needs-coordinator: auto-merge is turned off' }, String(by));
  }
  const auto = planRun(snap({ autoPrs: [
    apr({ number: 4, autoMerge: enabled('stranger'), upToDate: false, labels: [BLOCKED] }),
    apr({ number: 5, autoMerge: enabled('stranger'), upToDate: false, labels: [NEEDS_COORDINATOR] }),
  ] }), configBoth, NOW);
  assert.deepEqual(auto.actions, [
    { type: 'disable-automerge', number: 4, id: 'PR_4', reason: 'labelled blocked: auto-merge is turned off; enable it again after unblocking' },
    { type: 'disable-automerge', number: 5, id: 'PR_5', reason: 'labelled needs-coordinator: auto-merge is turned off' },
  ], 'no update, no park, no comment');
  for (const hold of [BLOCKED, NEEDS_COORDINATOR]) {
    const labelled = planRun(snap({ prs: [pr({ number: 6, labels: [LABEL, hold], id: 'PR_6', autoMerge: enabled('stranger') })] }), configBoth, NOW);
    assert.deepEqual(labelled.actions.filter((a) => a.type === 'disable-automerge'), [
      { type: 'disable-automerge', number: 6, id: 'PR_6', reason: `labelled ${hold}: auto-merge is turned off` },
    ], `${hold} with merge-train`);
  }
});

test('auto-merge: one pull request up to date with its checks running means no branch update this run', () => {
  const autoPrs = [apr({ number: 2, upToDate: false, autoMerge: enabled('pacocartones', '2026-11-01T00:00:00Z') }), apr({ number: 8, checks: PENDING, upToDate: true })];
  const plan = planRun(snap({ autoPrs }), configBoth, NOW);
  assert.deepEqual(plan.actions, []);
  assert.ok(plan.log.includes('auto-merge: #8 is up to date with main and its checks are running; no branch is updated this run'));
  assert.ok(plan.log.some((l) => l.startsWith('#8 (auto-merge): waiting')));
});

test('auto-merge: the oldest enabled behind pull request is updated first; up-to-date green ones are left to GitHub', () => {
  const autoPrs = [
    apr({ number: 2, upToDate: false, autoMerge: enabled('pacocartones', '2026-12-02T00:00:00Z') }),
    apr({ number: 9, upToDate: false, autoMerge: enabled('pacocartones', '2026-11-30T00:00:00Z'), headOid: sha('9') }),
    apr({ number: 5, upToDate: true }),
  ];
  const plan = planRun(snap({ autoPrs }), configBoth, NOW);
  assert.deepEqual(types(plan), ['update-branch']);
  assert.deepEqual(plan.actions[0].candidates, [{ number: 9, head: sha('9'), id: 'PR_9' }, { number: 2, head: sha('a'), id: 'PR_2' }]);
  assert.ok(plan.log.includes('#5 (auto-merge): ready (up to date and green: GitHub merges it)'));
});

test('auto-merge: a conflicting pull request is parked with auto-merge turned off, never updated', () => {
  const plan = planRun(snap({ autoPrs: [apr({ number: 4, mergeable: 'CONFLICTING', upToDate: false }), apr({ number: 6, upToDate: false })] }), configBoth, NOW);
  assert.deepEqual(plan.actions, [
    { type: 'park', number: 4, reason: 'it conflicts with main', autoMergeId: 'PR_4' },
    { type: 'update-branch', candidates: [{ number: 6, head: sha('a'), id: 'PR_6' }], reason: 'auto-merge approved and behind main, oldest enabled first' },
  ]);
});

test('auto-merge: a failed required check on an up-to-date head parks it (auto-merge off)', () => {
  const plan = planRun(snap({ autoPrs: [apr({ number: 4, checks: RED, upToDate: true })] }), configBoth, NOW);
  assert.deepEqual(plan.actions, [{ type: 'park', number: 4, reason: 'failing on a head that already contains main: Windows tests', autoMergeId: 'PR_4' }]);
  // Red but behind main: the update may fix it, so it is updated instead.
  assert.deepEqual(types(planRun(snap({ autoPrs: [apr({ number: 4, checks: RED, upToDate: false })] }), configBoth, NOW)), ['update-branch']);
});

test('blocked: left alone on the label path; with auto-merge, auto-merge is turned off and nothing else', () => {
  assert.deepEqual(planRun(snap({ prs: [pr({ number: 5, labels: [LABEL, BLOCKED] })] }), configBoth, NOW).actions, [], 'label path, no auto-merge: left alone');
  const labelled = planRun(snap({ prs: [pr({ number: 5, labels: [LABEL, BLOCKED], id: 'PR_5', autoMerge: enabled() })] }), configBoth, NOW);
  assert.deepEqual(labelled.actions, [{ type: 'disable-automerge', number: 5, id: 'PR_5', reason: 'labelled blocked: auto-merge is turned off' }]);
  const auto = planRun(snap({ autoPrs: [apr({ number: 6, labels: [BLOCKED], upToDate: false }), apr({ number: 7, labels: [NEEDS_COORDINATOR], upToDate: false })] }), configBoth, NOW);
  assert.deepEqual(auto.actions.map((a) => [a.type, a.number]), [['disable-automerge', 6], ['disable-automerge', 7]], 'no update, no park, no comment');
  assert.match(auto.actions[0].reason, /enable it again after unblocking/);
  assert.equal(planRun(snap({ autoPrs: [apr({ number: 8, isDraft: true, upToDate: false })] }), configBoth, NOW).actions.length, 0, 'a draft is left alone');
});

test('auto-merge is turned off on every pull request the label path parks, when a maintainer enabled it', () => {
  const plan = planRun(snap({ prs: [pr({ number: 7, unresolvedThreads: 1, id: 'PR_7', autoMerge: enabled() })] }), configBoth, NOW);
  assert.deepEqual(plan.actions, [{ type: 'park', number: 7, reason: '1 unresolved review thread(s)', autoMergeId: 'PR_7' }]);
  const red = checksState([{ name: 'Dataset integrity', result: 'fail', at: '1' }], DEFAULT_REQUIRED_CHECKS);
  const one = { base: sha('b'), members: [{ number: 3, head: sha('c') }] };
  const train = { number: 50, branch: 'ci/merge-train-1', author: BOT, createdAt: '2026-11-27T10:30:00Z', body: formatTrainState(one), checks: red };
  const failed = planRun(snap({ prs: [pr({ number: 3, headOid: sha('c'), id: 'PR_3', autoMerge: enabled() })], trains: [train] }), configBoth, NOW);
  assert.deepEqual(failed.actions[0].park, [{ number: 3, reason: 'its merge train failed (failing: Dataset integrity)', autoMergeId: 'PR_3' }]);
  assert.match(AM.parkComment('x', 'off'), /turned auto-merge off/);
  assert.match(AM.parkComment('x', 'failed'), /GitHub refused/);
});

// The act side of the auto-merge path, with every GitHub call injected as a function.
const updateClient = (now = {}, answers = {}) => {
  const calls = { read: [], update: [], park: [], disable: [] };
  const client = {
    readPr: async (number) => { calls.read.push(number); return number in now ? now[number] : { id: `PR_${number}`, state: 'OPEN', headOid: sha(String(number % 10)), labels: [], mergeable: 'MERGEABLE', autoMerge: { enabledBy: 'pacocartones' } }; },
    updateBranch: async (number, head) => { calls.update.push([number, head]); return answers[number] ?? { ok: true, status: 202, message: 'Updating pull request branch.' }; },
    park: async (number, reason, id) => { calls.park.push([number, reason, id]); },
    disable: async (number, id, reason) => { calls.disable.push([number, id, reason]); },
  };
  return { client, calls };
};
const CANDS = [{ number: 2, head: sha('2'), id: 'PR_2' }, { number: 4, head: sha('4'), id: 'PR_4' }, { number: 6, head: sha('6'), id: 'PR_6' }];

test('update-branch: the first candidate is read again, then updated with expected_head_sha = the head read; one per run', async () => {
  const { client, calls } = updateClient();
  const res = await AM.updateOneBranch(CANDS, client, configBoth);
  assert.equal(res.updated, 2);
  assert.deepEqual(calls.read, [2]);
  assert.deepEqual(calls.update, [[2, sha('2')]], 'only one branch is updated');
  assert.deepEqual(calls.park, []);
});

test('update-branch: a refusal (fork without maintainer edits, a change the App may not push) parks it and moves on', async () => {
  const { client, calls } = updateClient({}, { 2: { ok: false, status: 403, message: 'Resource not accessible by integration' }, 4: { ok: false, status: 422, message: 'merge conflict between base and head' } });
  const res = await AM.updateOneBranch(CANDS, client, configBoth);
  assert.equal(res.updated, 6);
  assert.deepEqual(calls.update.map(([n]) => n), [2, 4, 6]);
  assert.deepEqual(calls.park, [
    [2, 'GitHub refused to update its branch with main: Resource not accessible by integration', 'PR_2'],
    [4, 'GitHub refused to update its branch with main: merge conflict between base and head', 'PR_4'],
  ]);
});

test('update-branch: a moved head or a GitHub outage stops the run without parking anything', async () => {
  const moved = updateClient({}, { 2: { ok: false, status: 422, message: 'expected head sha didn’t match current head ref.' } });
  assert.equal((await AM.updateOneBranch(CANDS, moved.client, configBoth)).updated, null);
  assert.deepEqual(moved.calls.update.map(([n]) => n), [2]);
  assert.deepEqual(moved.calls.park, []);
  const down = updateClient({}, { 2: { ok: false, status: 502, message: 'Bad gateway' } });
  assert.equal((await AM.updateOneBranch(CANDS, down.client, configBoth)).updated, null);
  assert.deepEqual(down.calls.park, []);
  const pushed = updateClient({ 2: { id: 'PR_2', state: 'OPEN', headOid: sha('f'), labels: [], mergeable: 'MERGEABLE', autoMerge: { enabledBy: 'pacocartones' } } });
  const r = await AM.updateOneBranch(CANDS, pushed.client, configBoth);
  assert.deepEqual([r.updated, pushed.calls.update], [null, []], 'new commits since the plan: nothing is updated this run');
  assert.deepEqual(r.log, ['#2 has new commits since the plan']);
  const unread = updateClient({ 2: null });
  assert.deepEqual([(await AM.updateOneBranch(CANDS, unread.client, configBoth)).updated, unread.calls.update], [null, []]);
});

test('update-branch: the re-read catches a conflict, blocked, needs-coordinator, a label or auto-merge turned off since the plan', async () => {
  const now = (n, over) => ({ id: `PR_${n}`, state: 'OPEN', headOid: sha(String(n)), labels: [], mergeable: 'MERGEABLE', autoMerge: { enabledBy: 'pacocartones' }, ...over });
  const { client, calls } = updateClient({
    2: now(2, { mergeable: 'CONFLICTING' }),
    4: now(4, { labels: [BLOCKED] }),
    6: now(6, { autoMerge: null }),
  });
  const res = await AM.updateOneBranch(CANDS, client, configBoth);
  assert.equal(res.updated, null);
  assert.deepEqual(calls.update, [], 'nothing is updated');
  assert.deepEqual(calls.park, [[2, 'it conflicts with main', 'PR_2']]);
  assert.deepEqual(calls.disable, [[4, 'PR_4', '#4 was marked blocked before its branch update']]);
  const more = updateClient({ 2: now(2, { labels: [NEEDS_COORDINATOR] }), 4: now(4, { labels: [LABEL] }), 6: now(6, { autoMerge: { enabledBy: 'stranger' } }) });
  await AM.updateOneBranch(CANDS, more.client, configBoth);
  assert.deepEqual(more.calls.disable.map(([n]) => n), [2]);
  assert.deepEqual(more.calls.update, [], 'a labelled one goes to the label path; one enabled by a stranger is left alone');
});

test('a train member merged by GitHub (auto-merge) outside the train counts as merged, not as a failure', async () => {
  const merged = actClient({ 5: { state: 'MERGED', headOid: sha('d'), labels: [LABEL] } });
  const res = await mergeTrainMembers(STATE3.members, { ...merged.client, acceptMerged: true });
  assert.deepEqual(res.merged, [3, 5]);
  assert.deepEqual(res.outside, [5]);
  assert.equal(res.reason, '#5 was already merged by GitHub (auto-merge), outside the train, so main moved; the rest goes in the next train');
  assert.deepEqual(merged.calls.merge.map(([n]) => n), [3], '#5 is not merged again and #7 waits for the next train');
  const last = actClient({ 7: { state: 'MERGED', headOid: sha('e'), labels: [LABEL] } });
  const all = await mergeTrainMembers(STATE3.members, { ...last.client, acceptMerged: true });
  assert.deepEqual([all.merged, all.reason], [[3, 5, 7], 'merged #3, #5, #7 (#7 was already merged by GitHub (auto-merge), outside the train)']);
  // GitHub merged it between the re-read and the merge call: the executor reports mergedElsewhere instead of parking.
  const race = actClient();
  race.client.merge = async (number) => (number === 3 ? { ok: false, mergedElsewhere: true } : { ok: true, sha: sha('9') });
  assert.deepEqual((await mergeTrainMembers(STATE3.members, { ...race.client, acceptMerged: true })).merged, [3]);
  // The label signal keeps today's behaviour: a merged member stops the train with the old reason.
  const label = actClient({ 5: { state: 'MERGED', headOid: sha('d'), labels: [LABEL] } });
  assert.deepEqual(await mergeTrainMembers(STATE3.members, label.client), { merged: [3], reason: '#5 was merged before its merge (merged before it: #3)' });
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  assert.match(src.split('async function mergePr(')[1].split('\n}\n')[0], /state === 'MERGED'[\s\S]*mergedElsewhere: true[\s\S]*await park\(/, 'checked before parking');
});

test('fork waiting runs: approved only for an auto-merge approved pull request, and only on the head read in that run', () => {
  const fork = (over) => apr({ number: 4, isFork: true, checks: PENDING, upToDate: true, actionRequired: true, headOid: sha('4'), ...over });
  assert.deepEqual(planRun(snap({ autoPrs: [fork()] }), configBoth, NOW).actions, [{ type: 'approve', number: 4, head: sha('4'), autoMergeId: 'PR_4' }]);
  assert.deepEqual(planRun(snap({ autoPrs: [fork({ autoMerge: enabled('stranger') })] }), configBoth, NOW).actions, [], 'not enabled by a maintainer: not approved');
  const runs = [
    { id: 1, head_sha: sha('4'), event: 'pull_request' }, { id: 2, head_sha: sha('5'), event: 'pull_request' },
    { id: 3, head_sha: sha('4'), event: 'pull_request_target' },
  ];
  assert.deepEqual(AM.runsToApprove(runs, sha('4')).map((r) => r.id), [1], 'a newer head the manager has not read is never approved');
  assert.deepEqual(AM.runsToApprove(runs, ''), []);
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  assert.match(src.split('async function doApprove(')[1].split('\n}\n')[0], /runsToApprove\(res\.data\?\.workflow_runs, a\.head\)/);
});

test('the executor: update-branch and disabling auto-merge use the App token; the snapshot reads auto-merge only when asked', () => {
  const src = readFileSync(join(ROOT, 'scripts/merge-train.mjs'), 'utf8');
  const update = src.split('async function doUpdateBranch(')[1].split('\n}\n')[0];
  assert.match(update, /app\('PUT', `\/pulls\/\$\{number\}\/update-branch`, \{ expected_head_sha: head \}\)/);
  assert.match(update, /readPr: readPrForUpdate/);
  const disable = src.split('async function disableAutoMerge(')[1].split('\n}\n')[0];
  assert.match(disable, /api\(env\.APP_TOKEN, 'POST', '\/graphql', \{ query: DISABLE_AUTO_MERGE/);
  assert.match(src, /disablePullRequestAutoMerge\(input: \{pullRequestId: \$id\}\)/);
  assert.doesNotMatch(src, /enablePullRequestAutoMerge|\/pulls\/\$\{[^}]+\}\/merge`[^\n]*auto/, 'the manager never enables auto-merge');
  assert.match(src, /const AUTO_FIELDS = AUTO \? ' id autoMergeRequest \{ enabledAt enabledBy \{ login \} \}' : '';/);
  const fragment = src.split('fragment P on PullRequest {')[1].split('}`;')[0];
  assert.match(fragment, /createdAt\$\{AUTO_FIELDS\}\n/);
});

test('workflows: MERGE_TRAIN_SIGNAL reaches both jobs; the kick wakes the manager on auto-merge events in both and automerge only', () => {
  const wf = workflow('merge-train.yml');
  assert.equal(wf.match(/MERGE_TRAIN_SIGNAL: \$\{\{ vars\.MERGE_TRAIN_SIGNAL \}\}/g).length, 2);
  const kick = workflow('merge-train-kick.yml');
  assert.match(kick, /types: \[labeled, synchronize, ready_for_review, auto_merge_enabled, auto_merge_disabled\]/);
  const cond = kick.split('\n  kick:\n')[1].split('\n    runs-on:')[0];
  const branches = cond.split(/\n {8}\|\| /);
  assert.equal(branches.length, 3, 'workflow_run, the merge-train label, and the new auto-merge branch');
  assert.match(branches[1], /github\.event\.label\.name == 'merge-train'/);
  assert.match(branches[1], /!startsWith\(github\.event\.action, 'auto_merge_'\)/, 'auto-merge events never kick through the label branch');
  assert.match(branches[2], /vars\.MERGE_TRAIN_SIGNAL == 'both' \|\| vars\.MERGE_TRAIN_SIGNAL == 'automerge'/);
  assert.match(branches[2], /auto_merge_enabled[\s\S]*auto_merge_disabled/);
  assert.match(branches[2], /github\.event\.pull_request\.auto_merge[\s\S]*'blocked'[\s\S]*'needs-coordinator'/);
  assert.doesNotMatch(kick.split('\n  revoke:\n')[1], /auto_merge|MERGE_TRAIN_SIGNAL/, 'the revoke job is unchanged');
});
