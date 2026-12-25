#!/usr/bin/env node
// merge-train.mjs — the merge manager that runs in GitHub Actions (.github/workflows/merge-train.yml).
//
//   node scripts/merge-train.mjs plan   read the state (two GraphQL queries + anonymous git fetches), decide, print the
//                                       decisions; writes `act` and `plan` to $GITHUB_OUTPUT
//   node scripts/merge-train.mjs act    carry out the plan in $PLAN: needs-coordinator and comments with GITHUB_TOKEN ($GH_TOKEN),
//                                       pushes, train pull requests and merges with the App token ($APP_TOKEN);
//                                       each pull request is read again just before its merge
//
// It never runs code from a pull request: it only fetches pull-request commits as git objects and merges them. It
// installs nothing and imports only Node built-ins and scripts/lib. The decisions are pure functions in
// scripts/lib/merge-train.mjs; the design, the failure modes and how to stop it are in docs/maintenance/merge-train.md.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEEDS_COORDINATOR, TRAIN_PREFIX, autoMergeApproved, checksState, closedByMergeComment, conflictStrategy,
  formatTrainState, infoAttributes, isTrainPr, issuesToClose, mergeTrainMembers, normalizeContexts, parkComment, parseConfig, planRun,
  recheckBeforeMerge, regenerationRunning, runsToApprove, safeBranch, trainBranch,
} from './lib/merge-train.mjs';

const env = process.env;
const REPO = env.GITHUB_REPOSITORY ?? '';
const [OWNER, NAME] = REPO.split('/');
const API = env.GITHUB_API_URL || 'https://api.github.com';
const config = parseConfig(env);
let calls = 0;
let closeFailures = 0; // linked issues the manager could not close after a merge (logged; the run goes on)
let parkFailures = 0; // labels or comments of a park GitHub refused (logged; the run goes on and ends red)

const summary = (text) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`); };
const output = (key, value) => {
  if (!env.GITHUB_OUTPUT) return;
  const delim = `EOF_${Math.random().toString(36).slice(2)}`;
  appendFileSync(env.GITHUB_OUTPUT, `${key}<<${delim}\n${value}\n${delim}\n`);
};

// --- GitHub API --------------------------------------------------------------------------------------------------

async function api(token, method, path, body) {
  calls++;
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
      'user-agent': 'merge-train', ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

// Native auto-merge is the only approval, and no label marks a train. One cheap list of the open pull requests says
// which have auto-merge enabled and which are trains; one cheap list of the recently closed ones finds the last closed
// train (its body holds the solo record when no train is open). A second query reads in detail the pull requests that
// matter (one alias each): those with auto-merge enabled, the open trains and, when no train is open, the last closed
// train's body.
const DETAIL_MAX = 50; // auto-merge pull requests read in detail per run, oldest enabled first
const LIST = 'number headRefName isCrossRepository author { login }';

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    open: pullRequests(states: OPEN, first: 100, orderBy: {field: CREATED_AT, direction: DESC}) { totalCount nodes { ${LIST} autoMergeRequest { enabledAt } } }
    closed: pullRequests(states: CLOSED, first: 30, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { ${LIST} } }
  }
  rateLimit { cost remaining }
}`;

/** The pull requests read in detail: one alias each. `numbers` get the full fragment (the trains also their body);
 * `closed`, a closed train, only its author and body. */
const detailQuery = (numbers, trains, closed) => `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    ${[
    ...numbers.map((n) => `p${Number(n)}: pullRequest(number: ${Number(n)}) { ...P }`),
    ...trains.map((n) => `t${Number(n)}: pullRequest(number: ${Number(n)}) { ...P body }`),
    ...(closed ? [`c${Number(closed)}: pullRequest(number: ${Number(closed)}) { number author { login } body }`] : []),
  ].join('\n    ')}
  }
  rateLimit { cost remaining }
}
${FRAGMENT_P()}`;

function FRAGMENT_P() {
  return `fragment P on PullRequest {
  number isDraft isCrossRepository headRefName headRefOid mergeable createdAt id autoMergeRequest { enabledAt enabledBy { login } }
  author { login }
  labels(first: 100) { nodes { name } }
  reviewThreads(first: 100) { nodes { isResolved } pageInfo { hasNextPage } }
  commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 60) { nodes {
    __typename
    ... on CheckRun { name status conclusion startedAt completedAt }
    ... on StatusContext { context state createdAt }
  } } } } } }
}`;
}

async function readState(token, query = QUERY) {
  const res = await api(token, 'POST', '/graphql', { query, variables: { owner: OWNER, name: NAME } });
  if (!res.ok || res.data?.errors) throw new Error(`GraphQL: ${res.status} ${JSON.stringify(res.data?.errors ?? res.data).slice(0, 500)}`);
  return res.data.data;
}

// --- git ---------------------------------------------------------------------------------------------------------

let cwd = process.cwd();
/** The repository the git helpers work in (the checkout of main in CI; a scratch repository in the tests). */
export const useRepo = (dir) => { cwd = dir; };
const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (args) => spawnSync('git', args, { cwd, stdio: 'ignore' }).status === 0;
const gitTry = (args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const nul = (s) => s.split('\0').filter(Boolean);
const remoteWithToken = (token) => `https://x-access-token:${token}@github.com/${REPO}.git`;

/** Fetch main and the given pull-request heads from the public remote (no token). */
function fetchRefs(numbers) {
  const specs = ['+refs/heads/main:refs/remotes/origin/main', ...numbers.map((n) => `+refs/pull/${n}/head:refs/remotes/pr/${n}`)];
  git(['fetch', '--quiet', '--no-tags', 'origin', ...specs]);
}
const revOf = (ref) => { const r = gitTry(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]); return r.status === 0 ? r.stdout.trim() : null; };
const lsRemote = (ref) => (git(['ls-remote', 'origin', ref]).split('\t')[0] || null);

function mainCommitsSince(base) {
  if (!revOf(base) || !gitOk(['merge-base', '--is-ancestor', base, 'refs/remotes/origin/main'])) {
    return [{ author: '', subject: '(the train base is not an ancestor of main)', files: [] }];
  }
  const out = git(['log', '--format=%H%x1f%an%x1f%s%x1e', `${base}..refs/remotes/origin/main`]);
  return out.split('\x1e').map((s) => s.trim()).filter(Boolean).map((line) => {
    const [sha, author, subject] = line.split('\x1f');
    return { author, subject, files: nul(git(['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', sha])) };
  });
}

// --- plan --------------------------------------------------------------------------------------------------------

/** One pull-request node of the snapshot as classifyPr's input (exported for the tests). */
export function normalizePr(node) {
  const head = node.commits?.nodes?.[0]?.commit;
  const contexts = normalizeContexts(head?.statusCheckRollup?.contexts?.nodes ?? []);
  return {
    number: node.number, isDraft: node.isDraft, isFork: node.isCrossRepository, headRef: node.headRefName,
    headOid: node.headRefOid, mergeable: node.mergeable, createdAt: node.createdAt, author: node.author?.login ?? '',
    labels: (node.labels?.nodes ?? []).map((l) => l.name),
    unresolvedThreads: (node.reviewThreads?.nodes ?? []).filter((t) => !t.isResolved).length,
    // Threads past the first 100 are not read: any of them could be unresolved, so classifyPr parks the pull request.
    moreThreads: Boolean(node.reviewThreads?.pageInfo?.hasNextPage),
    checks: checksState(head?.oid === node.headRefOid ? contexts : [], config.requiredChecks),
    body: node.body,
    id: node.id,
    autoMerge: node.autoMergeRequest ? { enabledAt: node.autoMergeRequest.enabledAt ?? '', enabledBy: node.autoMergeRequest.enabledBy?.login ?? null } : null,
  };
}

/** A list node ({ number, headRefName, isCrossRepository, author }) in the shape isTrainPr reads. */
const listPr = (n) => ({ number: n.number, headRef: n.headRefName ?? '', isFork: Boolean(n.isCrossRepository), author: n.author?.login ?? '' });

async function plan() {
  const data = await readState(env.GH_TOKEN);
  const repo = data.repository;
  const notes = [];
  const open = repo.open?.nodes ?? [];
  if ((repo.open?.totalCount ?? 0) > open.length) notes.push(`only the newest ${open.length} of ${repo.open.totalCount} open pull requests were checked for auto-merge and trains`);
  const trainNumbers = open.filter((n) => isTrainPr(listPr(n), config.botLogin)).map((n) => n.number);
  const enabled = open.filter((n) => n.autoMergeRequest && !trainNumbers.includes(n.number))
    .sort((a, b) => String(a.autoMergeRequest.enabledAt).localeCompare(String(b.autoMergeRequest.enabledAt)));
  if (enabled.length > DETAIL_MAX) notes.push(`${enabled.length} pull requests have auto-merge enabled; this run reads the ${DETAIL_MAX} enabled first`);
  const numbers = enabled.slice(0, DETAIL_MAX).map((n) => n.number);
  // The solo record is needed only to build a train, so the last closed train is read only with no train open and
  // some pull request to classify.
  const lastClosed = trainNumbers.length || !numbers.length ? null
    : ((repo.closed?.nodes ?? []).filter((n) => isTrainPr(listPr(n), config.botLogin)).sort((a, b) => b.number - a.number)[0]?.number ?? null);

  let detail = { repository: {}, rateLimit: { cost: 0 } };
  if (numbers.length || trainNumbers.length) detail = await readState(env.GH_TOKEN, detailQuery(numbers, trainNumbers, lastClosed));
  const prs = numbers.map((n) => detail.repository[`p${n}`]).filter(Boolean).map(normalizePr).filter((p) => p.autoMerge);
  const trains = trainNumbers.map((n) => detail.repository[`t${n}`]).filter(Boolean).map(normalizePr)
    .map((t) => ({ number: t.number, branch: t.headRef, author: t.author, createdAt: t.createdAt, body: t.body, checks: t.checks }));
  const closedNode = lastClosed ? detail.repository[`c${lastClosed}`] : null;
  const lastClosedTrain = closedNode ? { number: closedNode.number, author: closedNode.author?.login ?? '', body: closedNode.body } : null;

  fetchRefs(prs.map((p) => p.number));
  const main = revOf('refs/remotes/origin/main');
  for (const pr of prs) {
    const local = revOf(`refs/remotes/pr/${pr.number}`);
    if (local !== pr.headOid) { pr.upToDate = null; pr.touchesWorkflows = false; continue; }
    pr.upToDate = gitOk(['merge-base', '--is-ancestor', main, local]);
    pr.touchesWorkflows = nul(git(['diff', '--name-only', '-z', `${main}...${local}`])).some((f) => f.startsWith('.github/workflows/'));
  }
  const pendingForks = prs.filter((p) => autoMergeApproved(p, config))
    .filter((p) => p.isFork && p.checks.state === 'pending' && p.checks.missing.length === config.requiredChecks.length);
  if (pendingForks.length) {
    // One call, and only when an approved fork pull request has no required check at all yet.
    const res = await api(env.GH_TOKEN, 'GET', '/repos/' + REPO + '/actions/runs?status=action_required&per_page=100');
    if (!res.ok) notes.push(`could not read the fork runs waiting for approval (HTTP ${res.status}); next run`);
    const waiting = new Set((res.data?.workflow_runs ?? []).map((r) => r.head_sha));
    for (const p of pendingForks) p.actionRequired = waiting.has(p.headOid);
  }
  // A ci/merge-train-* branch that is the head of any open pull request of this repository is not an orphan.
  const openBranches = new Set(open.filter((n) => !n.isCrossRepository).map((n) => n.headRefName));
  const orphanBranches = git(['ls-remote', '--heads', 'origin', `${TRAIN_PREFIX}*`]).split('\n').filter(Boolean)
    .map((l) => l.split('\t')[1].replace('refs/heads/', '')).filter((b) => !openBranches.has(b));

  const { actions, log } = planRun({ prs, trains, lastClosedTrain, orphanBranches, main, mainCommitsSince }, config, Date.now());
  log.push(...notes);
  const compact = actions.map((a) => (a.train ? { ...a, train: { number: a.train.number, branch: a.train.branch } } : a));

  console.log(`mode ${config.mode}; ${prs.length} pull request(s) with auto-merge, ${trains.length} train(s); GraphQL cost ${data.rateLimit?.cost}${detail.rateLimit?.cost ? ` + ${detail.rateLimit.cost}` : ''}, remaining ${data.rateLimit?.remaining}; ${calls} API call(s)`);
  for (const line of log) console.log(`  ${line}`);
  for (const a of compact) console.log(`  -> ${describe(a)}`);
  summary([`### Merge manager (${config.mode})`, '', ...log.map((l) => `- ${l}`), '', '**Actions**', '',
    ...(compact.length ? compact.map((a) => `- ${describe(a)}`) : ['- none']),
    ...(config.mode === 'shadow' ? ['', 'Shadow mode: nothing was changed.'] : [])].join('\n'));
  output('act', String(config.mode === 'on' && compact.length > 0));
  output('plan', JSON.stringify(compact));
}

function describe(a) {
  switch (a.type) {
    case 'delete-branch': return `delete ${a.branch} (${a.reason})`;
    case 'close-train': return `close train #${a.train.number} (${a.reason})${a.park.length ? `; park ${a.park.map((p) => `#${p.number}`).join(' ')}` : ''}${a.body ? '; record the solo list in its body' : ''}`;
    case 'merge-train': return `merge train #${a.train.number}: ${a.members.map((m) => `#${m.number}`).join(', ')}`;
    case 'merge': return `merge #${a.number} directly (${a.reason})`;
    case 'build-train': return `build a train from ${a.candidates.map((c) => `#${c.number}`).join(', ')}${a.solo.length ? `; still to retry one at a time: ${a.solo.map((n) => `#${n}`).join(' ')}` : ''}`;
    case 'sync': return `merge main into #${a.number} (${a.reason})`;
    case 'approve': return `approve the waiting fork runs of #${a.number} on ${String(a.head).slice(0, 7)}`;
    case 'disable-automerge': return `turn auto-merge off on #${a.number} (${a.reason})`;
    case 'park': return `park #${a.number} (${a.reason})${a.autoMergeId ? ' and turn auto-merge off' : ''}`;
    default: return `${a.type} #${a.number} (${a.reason})`;
  }
}

// --- act ---------------------------------------------------------------------------------------------------------

const gh = (method, path, body) => api(env.GH_TOKEN, method, `/repos/${REPO}${path}`, body);
const app = (method, path, body) => api(env.APP_TOKEN, method, `/repos/${REPO}${path}`, body);
const comment = (number, body) => gh('POST', `/issues/${number}/comments`, { body });
// The only label the manager ever sets; it never removes one.
const addNeedsCoordinator = (number) => gh('POST', `/issues/${number}/labels`, { labels: [NEEDS_COORDINATOR] });

const DISABLE_AUTO_MERGE = `mutation($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }`;

/** Turn auto-merge off with the App token (never enabled again by the manager). A refusal is logged and written to
 * the run summary; it never stops the run. */
async function disableAutoMerge(number, id, reason) {
  const res = id ? await api(env.APP_TOKEN, 'POST', '/graphql', { query: DISABLE_AUTO_MERGE, variables: { id } }).catch((e) => ({ ok: false, data: { message: e.message } })) : { ok: false, data: { message: 'no pull request id' } };
  if (res.ok && !res.data?.errors) {
    console.log(`#${number}: auto-merge turned off (${reason})`);
    summary(`- #${number}: auto-merge turned off (${reason})`);
    return true;
  }
  const why = JSON.stringify(res.data?.errors ?? res.data?.message ?? res.status).slice(0, 300);
  console.log(`::warning title=Merge manager::#${number}: could not turn auto-merge off: ${why}`);
  summary(`- #${number}: could not turn auto-merge off (${why}); disable it by hand or GitHub may merge it`);
  return false;
}

/** Park: `needs-coordinator` and one comment. With `autoMergeId` (an auto-merge approved pull request), auto-merge is
 * turned off first, since GitHub merges it whatever its labels, and the comment says so. A refused label or comment
 * makes the run fail at its end: with auto-merge off, later runs no longer look at the pull request. */
async function park(number, reason, autoMergeId) {
  console.log(`park #${number}: ${reason}`);
  const off = autoMergeId ? ((await disableAutoMerge(number, autoMergeId, 'parked')) ? 'off' : 'failed') : undefined;
  let labelled = false;
  for (const [what, send] of [
    [`label ${NEEDS_COORDINATOR}`, () => addNeedsCoordinator(number)],
    ['comment', () => comment(number, parkComment(reason, off, labelled))],
  ]) {
    const res = await send().catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) { labelled = true; continue; }
    parkFailures++;
    const line = `#${number}: parked without its ${what} (${res.status} ${res.data?.message ?? ''}); add it by hand. Reason: ${reason}`;
    console.log(`::error title=Merge manager::${line}`);
    summary(`- ${line}`);
  }
}

let identity = null;
async function useBotIdentity() {
  if (identity) return;
  const slug = env.APP_SLUG;
  const res = await api(env.APP_TOKEN, 'GET', `/users/${encodeURIComponent(`${slug}[bot]`)}`);
  identity = { name: `${slug}[bot]`, email: `${res.data?.id}+${slug}[bot]@users.noreply.github.com` };
  git(['config', 'user.name', identity.name]);
  git(['config', 'user.email', identity.email]);
}

export function prepareMerges() {
  mkdirSync(join(cwd, '.git', 'info'), { recursive: true });
  writeFileSync(join(cwd, '.git', 'info', 'attributes'), infoAttributes());
  git(['config', 'merge.conflictStyle', 'merge']);
}

export const resetTree = () => { gitTry(['merge', '--abort']); git(['reset', '--quiet', '--hard']); git(['clean', '-fdq']); };

/** Merge main (`refs/remotes/origin/main`) into the checked-out branch, resolving the conflicts conflictStrategy allows. */
export function mergeMainInto(branch, main = 'refs/remotes/origin/main') {
  const r = gitTry(['merge', '--no-ff', '--no-edit', '-m', `Merge branch 'main' into ${branch}`, main]);
  if (r.status === 0) return { ok: true };
  const conflicted = nul(git(['diff', '--name-only', '--diff-filter=U', '-z']));
  if (!conflicted.length) return { ok: false, manual: ['(merge failed without conflicts)'] };
  const manual = [];
  for (const path of conflicted) {
    const strategy = conflictStrategy(path);
    const stages = git(['ls-files', '-u', '--', path]).split('\n').map((l) => l.split(/\s+/)[2]);
    if (strategy === 'main') {
      if (stages.includes('3')) { git(['checkout', '--theirs', '--', path]); git(['add', '--', path]); } else git(['rm', '--quiet', '--', path]);
    } else manual.push(path);
  }
  if (manual.length) return { ok: false, manual };
  git(['commit', '--no-edit', '--quiet']);
  return { ok: true, resolved: conflicted };
}

/** True while the regeneration bot is still working on main. Until it commits, Dataset integrity blames the derived
 * files main is missing on any pull request that edits a partly generated file (README.md), so nothing is built on
 * such a main. When the runs cannot be read the work goes on, with a warning, instead of stopping the queue. */
async function heldByRegeneration(what) {
  const res = await gh('GET', '/actions/workflows/regenerate.yml/runs?branch=main&per_page=20').catch((e) => ({ ok: false, status: e.message }));
  if (!res.ok) {
    console.log(`::warning title=Merge manager::could not read the regeneration runs (${res.status}); ${what} goes on without waiting`);
    return false;
  }
  const run = regenerationRunning(res.data?.workflow_runs, Date.now());
  if (!run) return false;
  const line = `${what} waits: the regeneration bot is still working on main (run ${run.id}); next run`;
  console.log(line);
  summary(`- ${line}`);
  return true;
}

async function doSync(a) {
  if (!safeBranch(a.branch)) return park(a.number, `the branch name ${JSON.stringify(a.branch)} is not one the merge manager handles`, a.autoMergeId);
  fetchRefs([a.number]);
  if (revOf(`refs/remotes/pr/${a.number}`) !== a.head) return console.log(`#${a.number}: head moved since the plan; next run`);
  if (await heldByRegeneration(`merging main into #${a.number}`)) return;
  await useBotIdentity();
  git(['checkout', '--quiet', '--detach', a.head]);
  const res = mergeMainInto(a.branch);
  if (!res.ok) { resetTree(); return park(a.number, `merging main conflicts in ${res.manual.join(', ')}`, a.autoMergeId); }
  const push = gitTry(['push', '--quiet', `--force-with-lease=refs/heads/${a.branch}:${a.head}`, remoteWithToken(env.APP_TOKEN), `HEAD:refs/heads/${a.branch}`]);
  if (push.status !== 0) { console.log(`#${a.number}: push refused (${push.stderr.trim().split('\n').pop()}); next run`); return; }
  console.log(`#${a.number}: merged main${res.resolved ? ` (resolved ${res.resolved.join(', ')})` : ''}`);
}

const CLOSING_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    closingIssuesReferences(first: 25) { nodes { __typename number state repository { nameWithOwner } } }
  } }
}`;

/** Close the open issues of this repository that pull request `number` links with closing keywords. GitHub would
 * close them on behalf of the merging account, but the App token has no Issues permission, so it silently does not;
 * GITHUB_TOKEN (issues: write in the act job) does it here. A failure is logged and counted, never fatal: the pull
 * request is already merged and the rest of the plan goes on. */
async function closeLinkedIssues(number) {
  try {
    const res = await api(env.GH_TOKEN, 'POST', '/graphql', { query: CLOSING_QUERY, variables: { owner: OWNER, name: NAME, number } });
    if (!res.ok || res.data?.errors) throw new Error(`reading its linked issues: ${res.status} ${JSON.stringify(res.data?.errors ?? res.data?.message ?? '')}`);
    const nodes = res.data?.data?.repository?.pullRequest?.closingIssuesReferences?.nodes ?? [];
    for (const issue of issuesToClose(nodes, REPO)) {
      const c = await comment(issue, closedByMergeComment(number));
      if (!c.ok) throw new Error(`commenting on #${issue}: ${c.status} ${c.data?.message ?? ''}`);
      const r = await gh('PATCH', `/issues/${issue}`, { state: 'closed', state_reason: 'completed' });
      if (!r.ok) throw new Error(`closing #${issue}: ${r.status} ${r.data?.message ?? ''}`);
      console.log(`#${number}: closed linked issue #${issue}`);
    }
  } catch (err) {
    closeFailures++;
    console.log(`::warning title=Merge manager::#${number} is merged, but closing its linked issues failed: ${err.message}`);
  }
}

async function mergePr(number, head) {
  const res = await app('PUT', `/pulls/${number}/merge`, { sha: head, merge_method: config.mergeMethod });
  if (res.ok) {
    console.log(`merged #${number}`);
    await closeLinkedIssues(number);
    return { ok: true, sha: res.data.sha };
  }
  const message = res.data?.message ?? `HTTP ${res.status}`;
  if (res.status === 409) { console.log(`#${number}: head changed (${message}); next run`); return { ok: false }; }
  const now = await readPrNow(number);
  if (now?.state === 'MERGED') {
    // GitHub's auto-merge got there first: merged, not a failure, nothing to park.
    console.log(`#${number}: already merged by GitHub (auto-merge)`);
    await closeLinkedIssues(number);
    return { ok: false, mergedElsewhere: true };
  }
  // GitHub merges a pull request with auto-merge enabled whatever its labels: turn it off with the park.
  await park(number, `GitHub refused the merge: ${message}`, now?.autoMerge ? now.id : undefined);
  return { ok: false };
}

const PR_NOW_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    id state headRefOid labels(first: 100) { nodes { name } } autoMergeRequest { enabledBy { login } }
  } }
}`;

/** Pull request `number` as GitHub has it now (state, head, labels, auto-merge), read just before its merge; null when
 * the read fails, which stops the merge (nothing is merged on a guess). */
export async function readPrNow(number) {
  try {
    const res = await api(env.GH_TOKEN, 'POST', '/graphql', { query: PR_NOW_QUERY, variables: { owner: OWNER, name: NAME, number } });
    const node = res.ok && !res.data?.errors ? res.data?.data?.repository?.pullRequest : null;
    if (!node) return null;
    return {
      id: node.id, state: node.state, headOid: node.headRefOid, labels: (node.labels?.nodes ?? []).map((l) => l.name),
      autoMerge: node.autoMergeRequest ? { enabledBy: node.autoMergeRequest.enabledBy?.login ?? null } : null,
    };
  } catch { return null; }
}

/** Close a train with one comment. `body` (optional): the train's body with the solo record in its state block, written
 * in the same call, so a later run with no open train can read it. */
async function closeTrain(train, reason, body) {
  const res = await gh('PATCH', `/pulls/${train.number}`, { state: 'closed', ...(body ? { body } : {}) });
  // Its branch stays: deleting it would close the pull request without the solo record. The next run tries again.
  if (!res.ok) throw new Error(`closing train #${train.number}: ${res.status} ${res.data?.message ?? ''}`);
  const c = await comment(train.number, `Closed by the merge manager: ${reason}.`);
  if (!c.ok) console.log(`::warning title=Merge manager::train #${train.number} is closed (${reason}), but the comment failed: ${c.status}`);
  if (safeBranch(train.branch) && train.branch.startsWith(TRAIN_PREFIX)) gitTry(['push', '--quiet', remoteWithToken(env.APP_TOKEN), '--delete', `refs/heads/${train.branch}`]);
}

async function doBuildTrain(a) {
  fetchRefs(a.candidates.map((c) => c.number));
  if (revOf('refs/remotes/origin/main') !== a.main) return console.log('main moved since the plan; next run');
  if (await heldByRegeneration('the train')) return;
  await useBotIdentity();
  git(['checkout', '--quiet', '--detach', a.main]);
  const members = []; const skipped = [];
  for (const c of a.candidates) {
    if (revOf(`refs/remotes/pr/${c.number}`) !== c.head) { skipped.push(`#${c.number} (new commits)`); continue; }
    const r = gitTry(['merge', '--no-ff', '--no-edit', '-m', `Merge #${c.number} into the merge train`, c.head]);
    if (r.status === 0) members.push({ number: c.number, head: c.head });
    else { gitTry(['merge', '--abort']); skipped.push(`#${c.number} (conflicts with an earlier member)`); }
  }
  if (!members.length) return console.log(`no train: ${skipped.join(', ')}`);
  const branch = trainBranch(new Date());
  const push = gitTry(['push', '--quiet', remoteWithToken(env.APP_TOKEN), `HEAD:refs/heads/${branch}`]);
  if (push.status !== 0) throw new Error(`push of ${branch} refused: ${push.stderr.trim()}`);
  const list = members.map((m) => `#${m.number}`).join(', ');
  const body = [
    `Merge train: main (\`${a.main.slice(0, 7)}\`) + ${list}, merged in this order. The required checks run once on the combination;`,
    'when they pass and main has not moved (except regeneration-bot commits), the merge manager merges each pull request',
    'with its tested head and closes this one. Do not push to this branch or merge this pull request.',
    '', ...(skipped.length ? [`Left for a later train: ${skipped.join(', ')}.`, ''] : []),
    'See docs/maintenance/merge-train.md.', '', formatTrainState({ base: a.main, members, solo: a.solo ?? [] }),
  ].join('\n');
  const pr = await app('POST', '/pulls', { title: `ci: merge train ${list}`, head: branch, base: 'main', body });
  if (!pr.ok) {
    gitTry(['push', '--quiet', remoteWithToken(env.APP_TOKEN), '--delete', `refs/heads/${branch}`]);
    throw new Error(`opening the train pull request failed: ${pr.status} ${pr.data?.message}`);
  }
  console.log(`train #${pr.data.number} (${branch}): ${list}${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}`);
}

async function doMergeTrain(a) {
  if (lsRemote('refs/heads/main') !== a.main) return console.log('main moved since the plan; next run');
  const { reason } = await mergeTrainMembers(a.members, {
    readPr: readPrNow, merge: mergePr, mainAt: async (sha) => lsRemote('refs/heads/main') === sha,
  }, config);
  await closeTrain(a.train, reason, a.body);
}

/** The direct merge of the only candidate, read again just before the merge call like a train member. */
async function doMerge(a) {
  if (lsRemote('refs/heads/main') !== a.main) return console.log('main moved since the plan; next run');
  const why = recheckBeforeMerge({ number: a.number, head: a.head }, await readPrNow(a.number), config);
  if (why) return console.log(`not merged: ${why}; next run`);
  await mergePr(a.number, a.head);
}

async function doApprove(a) {
  const res = await gh('GET', `/actions/runs?status=action_required&head_sha=${a.head}&per_page=20`);
  if (!res.ok) throw new Error(`reading its waiting workflow runs: ${res.status} ${res.data?.message ?? ''}`);
  const runs = runsToApprove(res.data?.workflow_runs, a.head);
  for (const run of runs) {
    const r = await gh('POST', `/actions/runs/${run.id}/approve`);
    if (!r.ok) return park(a.number, `approving its waiting workflow runs failed (${r.status} ${r.data?.message ?? ''}); approve them in the Actions tab`, a.autoMergeId);
  }
  console.log(`#${a.number}: approved ${runs.length} run(s)`);
}

async function act() {
  const actions = JSON.parse(env.PLAN || '[]');
  if (!env.GH_TOKEN || !env.APP_TOKEN || !env.APP_SLUG) throw new Error('GH_TOKEN, APP_TOKEN and APP_SLUG are required');
  prepareMerges();
  let failed = 0;
  for (const a of actions) {
    try {
      switch (a.type) {
        case 'delete-branch':
          if (a.branch.startsWith(TRAIN_PREFIX) && safeBranch(a.branch)) gitTry(['push', '--quiet', remoteWithToken(env.APP_TOKEN), '--delete', `refs/heads/${a.branch}`]);
          break;
        case 'close-train':
          for (const p of a.park) await park(p.number, p.reason, p.autoMergeId);
          await closeTrain(a.train, a.reason, a.body);
          break;
        case 'park': await park(a.number, a.reason, a.autoMergeId); break;
        case 'disable-automerge': await disableAutoMerge(a.number, a.id, a.reason); break;
        case 'sync': await doSync(a); break;
        case 'approve': await doApprove(a); break;
        case 'merge': await doMerge(a); break;
        case 'build-train': await doBuildTrain(a); break;
        case 'merge-train': await doMergeTrain(a); break;
        default: console.log(`unknown action ${a.type}`);
      }
    } catch (err) {
      failed++;
      console.log(`::error title=Merge manager::${a.type}${a.number ? ` #${a.number}` : ''}: ${err.message}`);
      resetTree();
    } finally {
      gitTry(['checkout', '--quiet', '--detach', 'refs/remotes/origin/main']);
    }
  }
  console.log(`${actions.length} action(s), ${failed} failed, ${parkFailures} park label(s) or comment(s) refused, ${closeFailures} linked-issue close(s) failed, ${calls} API call(s)`);
  if (closeFailures) summary(`Linked issues not closed after a merge: ${closeFailures} pull request(s); see the log and close them by hand.`);
  if (failed || parkFailures) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (!OWNER || !NAME) { console.error('GITHUB_REPOSITORY is required'); process.exit(2); }
  if (command === 'plan') await plan();
  else if (command === 'act') await act();
  else { console.error('usage: merge-train.mjs plan|act'); process.exit(2); }
}
