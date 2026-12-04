// merge-train.mjs — the pure decisions of the merge manager (scripts/merge-train.mjs, .github/workflows/merge-train.yml).
//
// Nothing here touches the network, git or the clock: every function takes plain data and returns plain data (the one
// async helper, mergeTrainMembers, only calls the functions it is given), so the whole state machine is unit-tested (scripts/merge-train.test.mjs). The design is in docs/maintenance/merge-train.md.
//
// Vocabulary:
//   approved   an open pull request on which an account of MERGE_TRAIN_LABELERS clicked "Enable auto-merge" (GitHub's
//              native auto-merge): the only approval the manager acts on
//   candidate  an approved pull request, green and mergeable
//   train      a branch ci/merge-train-<ts> = main + candidates merged in order, opened as a pull request so the
//              required checks run once on the combination; when it is green the original pull requests are merged.
//              A train is recognised by its branch prefix and its author (the App); its state (base, members, the
//              pull requests still to be retried alone) lives in a JSON block in its body
//   park       hand a pull request to the coordinator: auto-merge off, label `needs-coordinator`, one short comment,
//              never touch it again until a human removes the label
import { isGeneratedOutput } from '../generated-targets.mjs';

export const NEEDS_COORDINATOR = 'needs-coordinator';
// Set by a person when a pull request waits on something outside it; never merged, never touched. Not in LABELS: the
// manager does not create or remove it.
export const BLOCKED = 'blocked';
export const TRAIN_PREFIX = 'ci/merge-train-';
// The one label the manager sets. It no longer creates it (it exists in the repository); .github/labels.extra.tsv
// keeps the same name, color and description.
export const LABELS = Object.freeze({
  [NEEDS_COORDINATOR]: { color: 'd93f0b', description: 'The merge manager stopped: a human must look at this pull request' },
});

export const DEFAULT_REQUIRED_CHECKS = Object.freeze([
  'Dataset integrity', 'Windows tests', 'commits / Commit policy', 'Lighthouse accessibility and performance', 'Analyze (javascript-typescript)',
]);
export const DEFAULT_MAX_TRAIN = 6;
export const TRAIN_TIMEOUT_MS = 4 * 60 * 60 * 1000; // a train still pending after 4 h is closed and rebuilt
export const STATE_MARKER = 'merge-train-state';
export const BOT_COMMIT_PREFIX = 'chore(generated):';

// --- configuration -----------------------------------------------------------------------------------------------

/** MERGE_TRAIN_MODE: `on` acts, `shadow` only logs its decisions, anything else (unset included) does nothing. */
export const parseMode = (value) => {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'on' || v === 'shadow' ? v : 'off';
};

const list = (value) => String(value ?? '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

/** The configuration from the environment of the workflow (repository variables), with safe defaults.
 * MERGE_TRAIN_SIGNAL is gone (native auto-merge is the only approval): if it is still set, it is ignored and
 * `signalIgnored` makes the run summary say so once. */
export function parseConfig(env = {}) {
  const max = Number.parseInt(env.MERGE_TRAIN_MAX ?? '', 10);
  const owner = String(env.GITHUB_REPOSITORY ?? '').split('/')[0];
  const labelers = list(env.MERGE_TRAIN_LABELERS);
  return {
    mode: parseMode(env.MERGE_TRAIN_MODE),
    signalIgnored: String(env.MERGE_TRAIN_SIGNAL ?? '').trim() !== '',
    requiredChecks: list(env.MERGE_TRAIN_REQUIRED_CHECKS).length ? list(env.MERGE_TRAIN_REQUIRED_CHECKS) : [...DEFAULT_REQUIRED_CHECKS],
    maxTrain: Number.isInteger(max) && max >= 1 && max <= 20 ? max : DEFAULT_MAX_TRAIN,
    labelers: labelers.length ? labelers : (owner ? [owner] : []),
    mergeMethod: ['merge', 'squash', 'rebase'].includes(env.MERGE_TRAIN_METHOD) ? env.MERGE_TRAIN_METHOD : 'merge',
    botLogin: env.REGEN_APP_SLUG ? `${env.REGEN_APP_SLUG}[bot]` : '',
  };
}

// --- checks ------------------------------------------------------------------------------------------------------

const GOOD = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const BAD = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE', 'ERROR']);

/** GraphQL statusCheckRollup context nodes (CheckRun or StatusContext) as { name, result: 'pass'|'fail'|'pending', at }. */
export function normalizeContexts(nodes = []) {
  return (nodes ?? []).filter(Boolean).map((n) => {
    if (n.__typename === 'StatusContext' || ('context' in n && !('name' in n))) {
      const state = String(n.state ?? '').toUpperCase();
      return { name: n.context, result: GOOD.has(state) ? 'pass' : BAD.has(state) ? 'fail' : 'pending', at: n.createdAt ?? '' };
    }
    const status = String(n.status ?? '').toUpperCase();
    const conclusion = String(n.conclusion ?? '').toUpperCase();
    const result = status !== 'COMPLETED' ? 'pending' : GOOD.has(conclusion) ? 'pass' : 'fail';
    return { name: n.name, result, at: n.completedAt || n.startedAt || '' };
  });
}

/** The verdict of the required checks: green (all pass), red (one failed), pending (one missing or running). The
 * latest run of a name wins, so a re-run that passed clears an earlier failure. */
export function checksState(contexts, required) {
  const latest = new Map();
  for (const c of contexts) {
    const prev = latest.get(c.name);
    if (!prev || String(c.at) >= String(prev.at)) latest.set(c.name, c);
  }
  const failing = []; const missing = [];
  for (const name of required) {
    const c = latest.get(name);
    if (!c || c.result === 'pending') missing.push(name);
    else if (c.result === 'fail') failing.push(name);
  }
  return { state: failing.length ? 'red' : missing.length ? 'pending' : 'green', failing, missing };
}

// --- one pull request --------------------------------------------------------------------------------------------

/** Approved: auto-merge is enabled and the account that enabled it is in MERGE_TRAIN_LABELERS. The only approval:
 * any label a pull request carries (the retired merge-train label included) is not one. `pr.autoMerge`: { enabledAt, enabledBy }
 * or null. */
export const autoMergeApproved = (pr, config) => Boolean(pr?.autoMerge && pr.autoMerge.enabledBy && config.labelers.includes(pr.autoMerge.enabledBy));

/**
 * What to do with one open pull request that has auto-merge enabled. `pr`:
 *   number, isDraft, isFork, mergeable ('MERGEABLE'|'CONFLICTING'|'UNKNOWN'), labels [names], unresolvedThreads,
 *   moreThreads (the snapshot did not read every review thread: treated as unresolved),
 *   checks (checksState), autoMerge ({ enabledAt, enabledBy } or null), upToDate (head contains main: true|false|null
 *   when unknown), touchesWorkflows (bool), inTrain (member of the train in flight)
 * Returns { action, reason } with action one of:
 *   disable   labelled `blocked` or `needs-coordinator`: turn auto-merge off (GitHub would merge it whatever its
 *             labels), whoever enabled it, nothing else
 *   ignore    auto-merge enabled by someone outside MERGE_TRAIN_LABELERS: only the run summary mentions it
 *   skip      a member of the train in flight: nothing to do
 *   wait      draft, mergeability being computed, checks running
 *   park      needs a human (conflict outside the auto-resolvable files, red on an up-to-date head, review threads…);
 *             auto-merge is turned off with it
 *   sync      merge main into the branch (behind and red, or conflicting): same-repository branches only
 *   approve   first-time contributor runs from a fork wait for approval
 *   candidate green and mergeable: may join the next train
 */
export function classifyPr(pr, config) {
  const labels = new Set(pr.labels ?? []);
  // A person set `blocked`, and removing it (then enabling auto-merge again) puts the pull request back: never parked
  // or commented on.
  if (labels.has(BLOCKED)) return { action: 'disable', reason: `labelled ${BLOCKED}: auto-merge is turned off; enable it again after unblocking` };
  if (labels.has(NEEDS_COORDINATOR)) return { action: 'disable', reason: `labelled ${NEEDS_COORDINATOR}: auto-merge is turned off` };
  if (!autoMergeApproved(pr, config)) {
    return { action: 'ignore', reason: `auto-merge was enabled by @${pr.autoMerge?.enabledBy ?? 'unknown'}, who is not in MERGE_TRAIN_LABELERS; left alone` };
  }
  if (pr.inTrain) return { action: 'skip', reason: 'in the train in flight' };
  if (pr.isDraft) return { action: 'wait', reason: 'draft' };
  if (pr.touchesWorkflows) {
    return { action: 'park', reason: 'it changes .github/workflows/, which the App token cannot push or merge (no `workflows` permission); merge it by hand' };
  }
  if (pr.moreThreads) {
    return { action: 'park', reason: 'unresolved review thread(s): more review threads than the snapshot reads, so the unread ones count as unresolved' };
  }
  if (pr.unresolvedThreads > 0) return { action: 'park', reason: `${pr.unresolvedThreads} unresolved review thread(s)` };
  if (pr.mergeable === 'CONFLICTING') {
    return pr.isFork
      ? { action: 'park', reason: 'it conflicts with main and its branch is in a fork' }
      : { action: 'sync', reason: 'it conflicts with main: merge main into it' };
  }
  if (pr.mergeable !== 'MERGEABLE') return { action: 'wait', reason: 'GitHub is still computing mergeability' };
  const { state, failing, missing } = pr.checks;
  if (state === 'red') {
    if (pr.isFork) return { action: 'park', reason: `failing: ${failing.join(', ')} (branch in a fork)` };
    if (pr.upToDate === false) return { action: 'sync', reason: `failing: ${failing.join(', ')}; behind main, so merge main in once` };
    if (pr.upToDate !== true) return { action: 'wait', reason: 'failing, and whether the head contains main is not known' };
    return { action: 'park', reason: `failing on a head that already contains main: ${failing.join(', ')}` };
  }
  if (state === 'pending') {
    if (pr.isFork && pr.actionRequired) return { action: 'approve', reason: 'fork runs wait for a maintainer approval' };
    return { action: 'wait', reason: `checks not finished: ${missing.join(', ')}` };
  }
  return { action: 'candidate', reason: 'green and mergeable' };
}

// --- trains ------------------------------------------------------------------------------------------------------

/** The train branch for a moment: ci/merge-train-YYYYMMDD-HHMMSS (passes the commit-policy branch rule). */
export const trainBranch = (date) => `${TRAIN_PREFIX}${date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}`;

/** The machine-readable block in a train pull request's body: { base, members: [{ number, head }], solo? }. `solo`
 * (optional, absent when empty) lists the pull requests that must each travel alone (a train with them failed); the
 * manager carries it from train to train, and writes it into a train's body when it closes it, so a run with no open
 * train reads it from the last closed one. */
export const formatTrainState = (state) => `<!-- ${STATE_MARKER} ${JSON.stringify(state.solo?.length ? state : { base: state.base, members: state.members })} -->`;

const isNumber = (x) => Number.isInteger(x) && x > 0;

export function parseTrainState(body) {
  const m = String(body ?? '').match(new RegExp(`<!-- ${STATE_MARKER} (\\{.*?\\}) -->`));
  if (!m) return null;
  try {
    const s = JSON.parse(m[1]);
    const sha = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
    if (!sha(s.base) || !Array.isArray(s.members) || !s.members.length) return null;
    if (!s.members.every((x) => isNumber(x.number) && sha(x.head))) return null;
    if (s.solo !== undefined && !(Array.isArray(s.solo) && s.solo.every(isNumber))) return null;
    const state = { base: s.base, members: s.members.map(({ number, head }) => ({ number, head })) };
    return s.solo?.length ? { ...state, solo: [...new Set(s.solo)] } : state;
  } catch { return null; }
}

/** A train body with its state block replaced by `state` (the record written when the train is closed). */
export const withTrainState = (body, state) => String(body ?? '').replace(new RegExp(`<!-- ${STATE_MARKER} \\{.*?\\} -->`), formatTrainState(state));

/** The candidates of the next train, oldest pull request first. A candidate in `solo` (a train with it failed)
 * travels alone. */
export function pickTrain(candidates, maxTrain, solo = new Set()) {
  const sorted = [...candidates].sort((a, b) => a.number - b.number);
  const alone = sorted.find((c) => solo.has(c.number));
  if (alone) return [alone];
  return sorted.slice(0, maxTrain);
}

/** Main moved since `base` only by the regeneration bot: every commit is the bot's, with the bot subject, and only
 * touches generated files. `commits`: [{ author, subject, files }] (from git log base..main). */
export function movedOnlyByBot(commits, botLogin) {
  if (!botLogin) return commits.length === 0;
  return commits.every((c) => c.author === botLogin && c.subject.startsWith(BOT_COMMIT_PREFIX)
    && c.files.every((f) => isGeneratedOutput(f) || /^site\/og\/[^/]+\.(png|svg)$/.test(f)));
}

// GraphQL gives an App's login without the `[bot]` suffix that REST and git use.
const bare = (login) => String(login ?? '').replace(/\[bot\]$/, '');

/**
 * What to do with the open train. `train`: { number, author, createdAt, state (parseTrainState), checks }.
 * `now`: ms. `members`: Map number -> the approved pull request as it is now (or undefined when it closed or is no
 * longer approved). `mainOk`: main is still the train's base, or moved only by the bot.
 * Returns { action: 'wait'|'merge'|'abandon'|'fail', reason }.
 */
export function evaluateTrain({ train, members, mainOk, now, botLogin }) {
  if (!train.state) return { action: 'abandon', reason: 'the train pull request has no readable state block' };
  if (botLogin && bare(train.author) !== bare(botLogin)) return { action: 'abandon', reason: `opened by @${train.author}, not by the merge manager` };
  for (const m of train.state.members) {
    const pr = members.get(m.number);
    if (!pr) return { action: 'abandon', reason: `#${m.number} closed or no longer has auto-merge enabled by a maintainer` };
    if (pr.headOid !== m.head) return { action: 'abandon', reason: `#${m.number} has new commits` };
    if ((pr.labels ?? []).includes(NEEDS_COORDINATOR)) return { action: 'abandon', reason: `#${m.number} was handed to the coordinator` };
    if ((pr.labels ?? []).includes(BLOCKED)) return { action: 'abandon', reason: `#${m.number} was marked ${BLOCKED}` };
  }
  if (train.checks.state === 'red') return { action: 'fail', reason: `failing: ${train.checks.failing.join(', ')}` };
  if (train.checks.state === 'pending') {
    const age = now - Date.parse(train.createdAt);
    if (age > TRAIN_TIMEOUT_MS) return { action: 'abandon', reason: `still pending after ${Math.round(age / 3600000)} h` };
    return { action: 'wait', reason: `checks not finished: ${train.checks.missing.join(', ')}` };
  }
  if (!mainOk) return { action: 'abandon', reason: 'main moved since the train was built (not only by the regeneration bot)' };
  return { action: 'merge', reason: 'green on main + every member' };
}

/** After a red train: one member is to blame and is parked; several are retried one at a time. */
export const blameFailedTrain = (state, reason) => (state.members.length === 1
  ? { park: [{ number: state.members[0].number, reason: `its merge train failed (${reason})` }], solo: [] }
  : { park: [], solo: state.members.map((m) => m.number) });

// --- just before each merge --------------------------------------------------------------------------------------

/**
 * Why pull request `expected` ({ number, head }) must not be merged now, from what GitHub says about it right before
 * the merge call (`current`: { state, headOid, labels, autoMerge } or null when it could not be read); null when it
 * may be merged. The plan decided from a snapshot: a person may have added `blocked` or `needs-coordinator`, disabled
 * auto-merge or pushed since.
 */
export function recheckBeforeMerge(expected, current, config) {
  const n = `#${expected.number}`;
  if (!current) return `${n} could not be read again before its merge`;
  if (current.state && current.state !== 'OPEN') return `${n} was ${String(current.state).toLowerCase()} before its merge`;
  const labels = new Set(current.labels ?? []);
  if (labels.has(BLOCKED)) return `${n} was marked ${BLOCKED} before its merge`;
  if (labels.has(NEEDS_COORDINATOR)) return `${n} was handed to the coordinator before its merge`;
  if (!autoMergeApproved(current, config)) return `${n} no longer has auto-merge enabled by a maintainer before its merge`;
  if (current.headOid !== expected.head) return `${n} has new commits since the plan`;
  return null;
}

/**
 * Merge the members of a green train in order. No I/O of its own: the executor passes
 *   readPr(number)        -> { state, headOid, labels, autoMerge } as GitHub has it now, or null
 *   merge(number, head)   -> { ok, sha } (mergedElsewhere: true when GitHub refused because it was already merged)
 *   mainAt(expected)      -> true while main is still `expected` (where the previous merge left it)
 * Before each merge, main must be where the previous merge left it and the member is read again
 * (recheckBeforeMerge); the first member that fails stops the train, and nothing after it is merged. Members merged
 * before it stay merged. Returns { merged: [numbers], reason } with the reason to close the train with.
 *
 * Every member has auto-merge enabled, so GitHub can merge one itself while the train runs (it was up to date and
 * green). Such a member, found MERGED, counts as merged, not as a failure, and `outside` lists it. Where main is after
 * that merge is not known here, so the members after it go in the next train.
 */
export async function mergeTrainMembers(members, { readPr, merge, mainAt }, config) {
  const merged = []; const outside = [];
  let expected = null;
  const before = () => (merged.length ? ` (merged before it: ${merged.map((n) => `#${n}`).join(', ')})` : '');
  const done = (reason) => (outside.length ? { merged, outside, reason } : { merged, reason });
  const byGitHub = (n) => `#${n} was already merged by GitHub (auto-merge), outside the train`;
  for (const m of members) {
    if (outside.length) return done(`${byGitHub(outside[0])}, so main moved; the rest goes in the next train`);
    if (merged.length && !(await mainAt(expected))) {
      return done(`main moved while merging (after ${merged.map((n) => `#${n}`).join(', ')}); the rest goes in the next train`);
    }
    const current = await readPr(m.number);
    if (current?.state === 'MERGED') { merged.push(m.number); outside.push(m.number); continue; }
    const why = recheckBeforeMerge(m, current, config);
    if (why) return done(`${why}${before()}`);
    const res = await merge(m.number, m.head);
    if (!res.ok && res.mergedElsewhere) { merged.push(m.number); outside.push(m.number); continue; }
    if (!res.ok) return done(`#${m.number} could not be merged${before()}`);
    merged.push(m.number); expected = res.sha;
  }
  if (outside.length) return done(`merged ${merged.map((n) => `#${n}`).join(', ')} (${outside.map(byGitHub).join('; ')})`);
  return done(`merged ${merged.map((n) => `#${n}`).join(', ')}`);
}

/** The waiting workflow runs to approve for a fork pull request: runs of a pull_request event on exactly `head`, the
 * head the manager read in this run (never a newer one it has not seen). */
export const runsToApprove = (runs = [], head = '') => (runs ?? []).filter((r) => head && r.head_sha === head && r.event === 'pull_request');

/** A train pull request: its branch starts with TRAIN_PREFIX, it comes from this repository (not a fork) and the
 * manager's App opened it (when the App is known). No label marks it. `pr`: { headRef, isFork, author }. */
export const isTrainPr = (pr, botLogin) => String(pr?.headRef ?? '').startsWith(TRAIN_PREFIX) && !pr.isFork
  && (!botLogin || bare(pr.author) === bare(botLogin));

// --- the whole run -----------------------------------------------------------------------------------------------

/**
 * The plan of one run, from a snapshot. `snapshot`:
 *   prs     open pull requests with auto-merge enabled (trains excluded), each with the fields classifyPr reads plus
 *           id, headOid, headRef
 *   trains  open train pull requests ({ number, branch, author, createdAt, body, checks })
 *   lastClosedTrain  when no train is open: the most recently closed train pull request ({ number, author, body }), whose
 *           state block holds the pull requests still to be retried alone; null or absent when there is none
 *   orphanBranches  ci/merge-train-* branches with no open train pull request
 *   main    main's tip; mainCommitsSince(base) -> commits for movedOnlyByBot
 * Returns { actions, log } where each action is a plain object the executor understands.
 */
export function planRun(snapshot, config, now) {
  const actions = []; const log = [];
  for (const branch of snapshot.orphanBranches ?? []) actions.push({ type: 'delete-branch', branch, reason: 'train branch without an open train pull request' });

  const approved = new Map(snapshot.prs.filter((p) => autoMergeApproved(p, config)).map((p) => [p.number, p]));
  const [train, ...extra] = [...(snapshot.trains ?? [])].sort((a, b) => b.number - a.number);
  for (const t of extra) actions.push({ type: 'close-train', train: t, reason: 'more than one train was open', park: [] });

  // The pull requests still to be retried alone: from the open train's state, else from the last closed train's.
  let soloIn = [];
  if (train) soloIn = parseTrainState(train.body)?.solo ?? [];
  else if (snapshot.lastClosedTrain) {
    const last = snapshot.lastClosedTrain;
    const fromBot = !config.botLogin || bare(last.author) === bare(config.botLogin);
    soloIn = fromBot ? (parseTrainState(last.body)?.solo ?? []) : [];
    if (soloIn.length) log.push(`solo record from closed train #${last.number}: ${soloIn.map((n) => `#${n}`).join(' ')}`);
  }

  let inFlight = null; let closing = null;
  const soloNow = new Set(soloIn); const parkedNow = new Set();
  if (train) {
    const state = parseTrainState(train.body);
    const mainOk = state ? (snapshot.main === state.base || movedOnlyByBot(snapshot.mainCommitsSince(state.base), config.botLogin)) : false;
    const verdict = evaluateTrain({ train: { ...train, state }, members: approved, mainOk, now, botLogin: config.botLogin });
    log.push(`train #${train.number}: ${verdict.action} (${verdict.reason})`);
    if (verdict.action === 'wait') inFlight = state;
    else if (verdict.action === 'merge') {
      closing = { type: 'merge-train', train, state, members: state.members, main: snapshot.main };
      inFlight = state;
    } else if (verdict.action === 'fail') {
      const blame = blameFailedTrain(state, verdict.reason);
      blame.solo.forEach((n) => soloNow.add(n));
      blame.park.forEach((p) => { parkedNow.add(p.number); soloNow.delete(p.number); });
      const park = blame.park.map((p) => (approved.has(p.number) ? { ...p, autoMergeId: approved.get(p.number).id } : p));
      closing = { type: 'close-train', train, state, reason: verdict.reason, park };
    } else {
      closing = { type: 'close-train', train, state, reason: verdict.reason, park: [] };
    }
  }
  // Only open, approved pull requests stay on the record; a merged, closed or parked one leaves it.
  const solo = [...soloNow].filter((n) => approved.has(n) && !parkedNow.has(n)).sort((a, b) => a - b);
  if (closing) {
    const { state, ...action } = closing;
    // The record goes into the body of the train being closed, so the next run finds it even if no train opens now.
    const body = state && (solo.length || state.solo?.length) ? withTrainState(train.body, { ...state, solo }) : undefined;
    actions.push({ ...action, ...(body ? { body } : {}) });
  }
  const members = new Set((inFlight?.members ?? []).map((m) => m.number));

  const candidates = [];
  for (const pr of snapshot.prs) {
    if (parkedNow.has(pr.number)) continue;
    const { action, reason } = classifyPr({ ...pr, inTrain: members.has(pr.number) }, config);
    log.push(`#${pr.number}: ${action} (${reason})`);
    if (action === 'candidate') candidates.push(pr);
    // GitHub merges a pull request with auto-merge enabled whatever its labels, so auto-merge goes off when it is
    // parked, blocked or handed over (blocked or handed over: whoever enabled it).
    else if (action === 'disable') actions.push({ type: 'disable-automerge', number: pr.number, id: pr.id, reason });
    else if (action === 'park') actions.push({ type: 'park', number: pr.number, reason, autoMergeId: pr.id });
    else if (action === 'sync') actions.push({ type: 'sync', number: pr.number, head: pr.headOid, branch: pr.headRef, reason, autoMergeId: pr.id });
    else if (action === 'approve') actions.push({ type: 'approve', number: pr.number, head: pr.headOid, autoMergeId: pr.id });
  }

  if (!inFlight && candidates.length) {
    const soloSet = new Set(solo);
    if (candidates.length === 1 && candidates[0].upToDate === true) {
      // Its checks already ran on main + this pull request: a train would test the same tree again.
      const [c] = candidates;
      actions.push({ type: 'merge', number: c.number, head: c.headOid, main: snapshot.main, reason: 'the only candidate, green and up to date with main' });
    } else {
      const picked = pickTrain(candidates, config.maxTrain, soloSet);
      actions.push({
        type: 'build-train', main: snapshot.main, solo,
        candidates: picked.map(({ number, headOid, headRef, isFork }) => ({ number, head: headOid, headRef, isFork, solo: soloSet.has(number) })),
      });
    }
  }
  return { actions, log };
}

// --- conflicts when main is merged into a pull request -----------------------------------------------------------

export const UNION_PATHS = Object.freeze(['site/styles.css', 'scripts/build.test.mjs']);
export const STAMP_PATHS = Object.freeze(['site/index.html']);

/** How a conflicted path is resolved when main is merged into a pull request branch:
 *   union   both sides kept (git's union driver; listed in .git/info/attributes)
 *   stamp   main's side, only where the two sides differ in nothing but ?v= cache stamps
 *   main    main's side: a generated output the regeneration bot rewrites after the merge anyway
 *   manual  a human resolves it (the pull request is parked) */
export function conflictStrategy(path) {
  if (UNION_PATHS.includes(path)) return 'union';
  if (STAMP_PATHS.includes(path)) return 'stamp';
  if (isGeneratedOutput(path) || /^site\/og\/[^/]+\.(png|svg)$/.test(path)) return 'main';
  return 'manual';
}

/** The .git/info/attributes the manager writes before merging: it overrides whatever a pull request's .gitattributes
 * says (no custom driver or filter from the branch), then turns on the union driver for UNION_PATHS. */
export const infoAttributes = () => ['* !merge !filter !diff', ...UNION_PATHS.map((p) => `/${p} merge=union`), ''].join('\n');

const STAMP = /\?v=[\w.-]+/g;

/** Resolve conflict markers in a file whose two sides may differ only in ?v= stamps: take main's side (the second side,
 * "theirs", when main is merged into the branch). Returns { ok, text } with ok false if any hunk differs otherwise. */
export function resolveStampConflicts(text) {
  const lines = text.split('\n');
  const out = []; let i = 0; let hunks = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('<<<<<<< ')) { out.push(lines[i]); i++; continue; }
    const ours = []; const theirs = []; let j = i + 1;
    while (j < lines.length && !lines[j].startsWith('=======') && !lines[j].startsWith('||||||| ')) ours.push(lines[j++]);
    if (j < lines.length && lines[j].startsWith('||||||| ')) while (j < lines.length && !lines[j].startsWith('=======')) j++;
    if (j >= lines.length) return { ok: false, text };
    j++;
    while (j < lines.length && !lines[j].startsWith('>>>>>>> ')) theirs.push(lines[j++]);
    if (j >= lines.length) return { ok: false, text };
    if (ours.join('\n').replace(STAMP, '?v=') !== theirs.join('\n').replace(STAMP, '?v=')) return { ok: false, text };
    out.push(...theirs); hunks++; i = j + 1;
  }
  return { ok: hunks > 0, text: out.join('\n') };
}

// --- messages ----------------------------------------------------------------------------------------------------

/** `autoMerge`: undefined (auto-merge was already off), 'off' (the manager turned it off) or 'failed' (GitHub refused). */
export const parkComment = (reason, autoMerge) => `The merge manager stopped on this pull request: ${reason}.\n\nIt added \`${NEEDS_COORDINATOR}\` and will not touch it again. Fix it, then remove \`${NEEDS_COORDINATOR}\` and enable auto-merge again to put it back in the queue (docs/maintenance/merge-train.md).${
  autoMerge === 'off' ? '\n\nIt also turned auto-merge off, so GitHub does not merge it meanwhile.'
    : autoMerge === 'failed' ? '\n\nIt tried to turn auto-merge off and GitHub refused: disable auto-merge by hand, or GitHub may still merge it.' : ''}`;

/** A branch name the manager is willing to pass to git (they come from GitHub, but are checked anyway). */
export const safeBranch = (name) => typeof name === 'string' && /^[A-Za-z0-9._/-]{1,200}$/.test(name) && !name.includes('..') && !name.startsWith('-');

// --- linked issues -----------------------------------------------------------------------------------------------

/** GitHub closes the issues a pull request links with closing keywords on behalf of the account that merges it; an
 * App token without the Issues permission merges fine but the close is silently skipped. So after each merge the
 * manager closes them itself with GITHUB_TOKEN. From the `closingIssuesReferences` nodes, the issue numbers to close:
 * issues of this repository (`repo`, owner/name) that are still open, once each. Closed issues, other repositories
 * and anything that is not an issue are skipped, so a rerun closes nothing twice and nothing is ever reopened. */
export function issuesToClose(nodes = [], repo = '') {
  const seen = new Set();
  const out = [];
  for (const n of nodes ?? []) {
    if (!n || (n.__typename && n.__typename !== 'Issue')) continue;
    if (n.state !== 'OPEN' || !Number.isInteger(n.number)) continue;
    if ((n.repository?.nameWithOwner ?? '').toLowerCase() !== repo.toLowerCase() || !repo) continue;
    if (seen.has(n.number)) continue;
    seen.add(n.number);
    out.push(n.number);
  }
  return out;
}

export const closedByMergeComment = (pr) => `Closed by #${pr}, merged by the merge queue.`;
