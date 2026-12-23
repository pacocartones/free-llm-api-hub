// The /take and /release bot: the parser and decisions (scripts/lib/issue-assign.mjs) and the runner
// (scripts/issue-assign.mjs) against a small in-memory GitHub. No network and no gh: every call is injected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RETRIES, readEvent, run } from './issue-assign.mjs';
import { keptIssues, missingEvents, latestAssigned, compareEvents, parseCommand, isUnclaimedData, actionable } from './lib/issue-assign.mjs';

const workflow = readFileSync(new URL('../.github/workflows/issue-assign.yml', import.meta.url), 'utf8');
const contributing = readFileSync(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8');
const MAX_OPEN = Number(workflow.match(/^\s+MAX_OPEN: '(\d+)'$/m)?.[1]);
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];
const REPO = 'test/repo';
const T = '2026-12-05T10:00:00Z';

// --- an in-memory GitHub -------------------------------------------------------------------------------------------

class GitHub {
  constructor({ issues = {}, time = T } = {}) {
    this.issues = new Map();
    this.events = new Map();
    this.comments = [];
    this.calls = [];
    this.nextId = 1000;
    this.time = time;
    this.hidden = new Map(); // event id -> reads of its issue's events still to answer without it
    this.reads = new Map();
    this.fail = () => 0;
    for (const [n, issue] of Object.entries(issues)) this.add(Number(n), issue);
  }

  add(number, { state = 'open', pr = false, labels = [], type = null, assignees = [] } = {}) {
    this.issues.set(number, { number, state, pr, labels, type, assignees: [...assignees] });
    this.events.set(number, []);
    for (const login of assignees) this.event(number, 'assigned', login, '2026-11-01T00:00:00Z');
  }

  event(number, kind, login, at = this.time) {
    const e = { id: this.nextId++, event: kind, assignee: { login }, created_at: at };
    this.events.get(number).push(e);
    return e;
  }

  view(issue) {
    return {
      number: issue.number, state: issue.state, labels: issue.labels.map((name) => ({ name })),
      type: issue.type ? { name: issue.type } : null, assignees: issue.assignees.map((login) => ({ login })),
      ...(issue.pr ? { pull_request: { url: 'x' } } : {}),
    };
  }

  api = async (method, path, body) => {
    this.calls.push({ method, path, body });
    const status = this.fail(method, path);
    if (status) throw Object.assign(new Error(`HTTP ${status}`), { status });
    const url = new URL(path, 'https://api.test');
    const parts = url.pathname.split('/').slice(5); // after /repos/test/repo/issues
    const n = Number(parts[0]);
    if (method === 'GET' && !parts[0]) {
      const who = url.searchParams.get('assignee');
      if (url.searchParams.get('page') !== '1') return [];
      return [...this.issues.values()].filter((i) => i.state === 'open' && i.assignees.includes(who)).map((i) => this.view(i));
    }
    const issue = this.issues.get(n);
    if (!issue) throw Object.assign(new Error('HTTP 404'), { status: 404 });
    if (method === 'GET' && parts.length === 1) return this.view(issue);
    if (parts[1] === 'assignees') {
      for (const login of body.assignees) {
        if (method === 'POST' && !issue.assignees.includes(login)) { issue.assignees.push(login); this.event(n, 'assigned', login); }
        if (method === 'DELETE' && issue.assignees.includes(login)) { issue.assignees = issue.assignees.filter((a) => a !== login); this.event(n, 'unassigned', login); }
      }
      return this.view(issue);
    }
    if (method === 'GET' && parts[1] === 'events') {
      if (url.searchParams.get('page') !== '1') return [];
      const read = (this.reads.get(n) ?? 0) + 1;
      this.reads.set(n, read);
      return this.events.get(n).filter((e) => !(this.hidden.get(e.id) >= read));
    }
    if (method === 'POST' && parts[1] === 'comments') { this.comments.push({ number: n, body: body.body }); return { id: 1 }; }
    throw new Error(`unexpected ${method} ${path}`);
  };

  assigned(login) { return [...this.issues.values()].filter((i) => i.assignees.includes(login)).map((i) => i.number).sort((a, b) => a - b); }
  replies(re) { return this.comments.filter((c) => re.test(c.body)); }
}

/** Runs the bot for one comment. `event` replaces the event file's text (null: no file at all). */
async function take(gh, number, body, { author = 'newcomer', type = 'User', createdAt = T, event, api = gh.api, sleep = async () => { } } = {}) {
  const out = [];
  const text = event !== undefined ? event
    : JSON.stringify({ comment: { body, created_at: createdAt, user: { login: author, type } }, issue: { number } });
  const code = await run({
    env: { MAX_OPEN: String(MAX_OPEN), RULES: 'https://example.test/rules', GITHUB_REPOSITORY: REPO, GITHUB_EVENT_PATH: '/event.json' },
    api, sleep,
    readFile: () => { if (text === null) throw new Error('ENOENT'); return text; },
    log: (s) => out.push(s), error: (s) => out.push(s),
  });
  return { code, out: out.join('\n') };
}

const writes = (gh) => gh.calls.filter((c) => c.method !== 'GET');

// --- the limit and the command --------------------------------------------------------------------------------------

test('the per-person limit is set once in the workflow and matches CONTRIBUTING', () => {
  assert.ok(Number.isInteger(MAX_OPEN) && MAX_OPEN > 0, 'issue-assign.yml sets MAX_OPEN in its step env');
  const word = WORDS[MAX_OPEN];
  assert.match(contributing, new RegExp(`fewer than ${word} open issues assigned`), 'Claiming an issue states the limit');
  assert.match(contributing, new RegExp(`at most ${word} open assigned issues`), 'the Programs section states the limit');
  assert.equal(MAX_OPEN, 2, 'the tests below are written for a limit of two');
});

test('the command: the first word of the first line wins, else a line of its own outside code, comments and quotes', () => {
  const cases = [
    ['/take', '/take'], ['/TAKE please', '/take'], ['  /release now', '/release'], ['/release\r\nthanks', '/release'],
    ['thanks, I will /take a look', null], ['I would like this\n/take', '/take'], ['I would like this\r\n/take\r\n', '/take'],
    ['Hi\n   /take', '/take'], ['Hi\n/take  \t', '/take'], ['Hi\n/TAKE', '/take'], ['Hi\n/Release', '/release'],
    ['Hi\n    /take', null], ['Hi\n\t/take', null], ['Hi\n> /take', null], ['Hi\n>/take', null],
    ['Hi\n```\n/take\n```', null], ['Hi\n~~~\n/take\n~~~', null], ['Hi\n```\n/take', null], ['Hi\n````\n```\n/take\n````', null],
    ['Hi\n```\n```\n/take', '/take'], ['Hi\n<!--\n/take\n-->', null], ['Hi\n<!-- note\n/take', null], ['Hi\n<!-- x -->\n/take', '/take'],
    ['Hi\n/take\n/release', null], ['Hi\n/take\nmore\n/release', null], ['/take\n/release', '/take'], ['/release\n/take', '/release'],
    ['Hi\n/take it', null], ['Hi\nplease /take', null], ['Hi\n/takes', null], ['', null], ['Hi\n/take\n/TAKE', '/take'],
  ];
  for (const [body, want] of cases) assert.equal(parseCommand(body), want, JSON.stringify(body));
});

test('the command scan is linear in the size of the comment', () => {
  const huge = `Hi\n${'<!--'.repeat(50_000)}\n${'`'.repeat(100_000)}\n${' '.repeat(100_000)}x\n/take`;
  const start = process.hrtime.bigint();
  parseCommand(huge);
  parseCommand(`Hi\n${'/take '.repeat(100_000)}`);
  assert.ok(Number(process.hrtime.bigint() - start) / 1e6 < 1000, 'well under a second');
});

// --- /take and /release on one issue --------------------------------------------------------------------------------

test('/take assigns while the commenter is under the limit, and replies once', async () => {
  const gh = new GitHub({ issues: { 7: {}, 1: { assignees: ['newcomer'] } } });
  const { code } = await take(gh, 7, '/take');
  assert.equal(code, 0);
  assert.deepEqual(gh.assigned('newcomer'), [1, 7]);
  assert.equal(gh.comments.length, 1);
  assert.match(gh.comments[0].body, /^@newcomer assigned to you\. .*7 days during a program .*\(https:\/\/example\.test\/rules\)\.$/);
});

test('/take refuses at the limit with the limit message, and a person already over it by a maintainer keeps their issues', async () => {
  const gh = new GitHub({ issues: { 7: {}, 1: { assignees: ['newcomer'] }, 2: { assignees: ['newcomer'] }, 3: { assignees: ['newcomer'] } } });
  await take(gh, 7, '/take please');
  assert.deepEqual(gh.assigned('newcomer'), [1, 2, 3], 'nothing is assigned, and nothing of theirs is undone');
  assert.deepEqual(gh.comments.map((c) => c.body), [`@newcomer you already have 3 open issues assigned, and the limit is ${MAX_OPEN} per person. Finish or /release one of them first.`]);
  assert.ok(!writes(gh).some((c) => c.method === 'DELETE'));
});

test('/take never assigns an issue of type Data labelled good first issue or help wanted, nor an issue someone else has', async () => {
  for (const labels of [['good first issue'], ['help wanted'], ['good first issue', 'help wanted']]) {
    const data = new GitHub({ issues: { 7: { labels, type: 'Data' } } });
    await take(data, 7, '/take');
    assert.deepEqual(data.assigned('newcomer'), [], labels.join());
    assert.deepEqual(data.comments.map((c) => c.body),
      ["@newcomer no need to claim this one: open a pull request when it's ready. The first correct, sourced PR is merged."], labels.join());
    assert.ok(!data.calls.some((c) => /assignee=/.test(c.path)), 'no list is read for it');
  }
  for (const issue of [{ labels: ['good first issue', 'data'] }, { labels: ['help wanted'], type: 'Task' }, { labels: [], type: 'Data' }]) {
    const gh = new GitHub({ issues: { 7: issue } });
    await take(gh, 7, '/take');
    assert.deepEqual(gh.assigned('newcomer'), [7], JSON.stringify(issue));
  }
  const taken = new GitHub({ issues: { 7: { assignees: ['someone'] } } });
  await take(taken, 7, '/take');
  assert.deepEqual(taken.assigned('newcomer'), []);
  assert.deepEqual(taken.comments.map((c) => c.body),
    ['@newcomer this issue is already assigned to @someone. Any other open issue without an assignee is free.'], 'the reply reads no labels');
  const own = new GitHub({ issues: { 7: { assignees: ['newcomer'] } } });
  await take(own, 7, '/take');
  assert.deepEqual(own.comments.map((c) => c.body),
    ["@newcomer this issue is already assigned to you. If you can't continue, comment `/release`."], 'taking your own issue again is answered');
  assert.deepEqual(writes(own).filter((c) => !c.path.endsWith('/comments')), [], 'no assignee is written');
  assert.ok(!own.calls.some((c) => /assignee=/.test(c.path)), 'no list is read for it');
});

test('/release still frees an unclaimed Data issue assigned by hand (decideRelease reads no labels)', async () => {
  const gh = new GitHub({ issues: { 7: { labels: ['help wanted'], type: 'Data', assignees: ['newcomer'] } } });
  await take(gh, 7, '/release');
  assert.deepEqual(gh.assigned('newcomer'), []);
  assert.match(gh.comments.at(-1).body, /^@newcomer released/);
});

test('/take never assigns a tracker and reads no list for it; its holder can still /release it', async () => {
  const reply = "@newcomer trackers aren't claimed: comment here with what you found, or take one of the tasks it links to.";
  for (const issue of [{ labels: ['tracker'] }, { labels: ['help wanted', 'tracker'], type: 'Data' }]) {
    const gh = new GitHub({ issues: { 7: issue } });
    await take(gh, 7, '/take');
    assert.deepEqual(gh.assigned('newcomer'), [], JSON.stringify(issue));
    assert.deepEqual(gh.comments.map((c) => c.body), [reply], JSON.stringify(issue));
    assert.ok(!gh.calls.some((c) => /assignee=/.test(c.path)), 'no list is read for it');
  }
  const held = new GitHub({ issues: { 7: { labels: ['help wanted', 'tracker'], assignees: ['newcomer'] } } });
  await take(held, 7, '/take');
  assert.deepEqual(held.comments.map((c) => c.body), [reply], 'a tracker assigned by hand is not taken again either');
  assert.ok(!held.calls.some((c) => /assignee=/.test(c.path)), 'no list is read for it');
  await take(held, 7, '/release');
  assert.deepEqual(held.assigned('newcomer'), [], 'its holder releases it');
  assert.match(held.comments.at(-1).body, /^@newcomer released/);
});

test('two people on one issue: the second finds it assigned (runs of one issue wait for each other)', async () => {
  const gh = new GitHub({ issues: { 7: {} } });
  await take(gh, 7, '/take', { author: 'ana' });
  await take(gh, 7, '/take', { author: 'bo' });
  assert.deepEqual(gh.issues.get(7).assignees, ['ana']);
  assert.match(gh.comments[1].body, /^@bo this issue is already assigned to @ana\./);
});

test('/release unassigns only the commenter; on a closed issue, a pull request or from a bot nothing happens', async () => {
  const gh = new GitHub({ issues: { 7: { assignees: ['newcomer'] }, 8: { assignees: ['someone'] } } });
  await take(gh, 7, 'Sorry, no time after all\n/release');
  assert.deepEqual(gh.assigned('newcomer'), []);
  assert.match(gh.comments[0].body, /^@newcomer released, thanks for saying so/);
  await take(gh, 8, '/release');
  assert.deepEqual(gh.issues.get(8).assignees, ['someone']);
  assert.deepEqual(gh.comments.slice(1).map((c) => c.body),
    ["@newcomer this issue isn't assigned to you, so there was nothing to release."], 'a /release that is not yours is answered');
  for (const issue of [{ state: 'closed' }, { pr: true }]) {
    const other = new GitHub({ issues: { 7: issue } });
    for (const body of ['/take', 'Hi\n/take']) await take(other, 7, body);
    assert.deepEqual(writes(other), [], JSON.stringify(issue));
  }
  const bot = new GitHub({ issues: { 7: {} } });
  await take(bot, 7, '/take', { type: 'Bot' });
  assert.deepEqual(bot.calls, []);
});

test('a command after other text works like the first word, and a command that is not one does nothing', async () => {
  for (const body of ['I can do this one.\n/take', 'I can do this one.\r\n/take\r\n', 'Hi\n   /TAKE \t', 'Hi\n/take\t']) {
    const gh = new GitHub({ issues: { 7: {} } });
    await take(gh, 7, body);
    assert.deepEqual(gh.assigned('newcomer'), [7], JSON.stringify(body));
    assert.equal(gh.comments.length, 1);
  }
  const none = ['I will /take a look', 'Hi\n```\n/take\n```', 'Hi\n```\n/take', 'Hi\n<!-- /take\n/take\n-->', 'Hi\n<!--\n/take',
    'Hi\n    /take', 'Hi\n\t/take', 'Hi\n> /take', 'Hi\n/take\n/release'];
  for (const body of none) {
    const gh = new GitHub({ issues: { 7: {} } });
    await take(gh, 7, body);
    assert.deepEqual(gh.calls, [], JSON.stringify(body));
  }
  const first = new GitHub({ issues: { 7: {} } });
  await take(first, 7, '/take\nand if not, I will\n/release');
  assert.deepEqual(first.assigned('newcomer'), [7], 'the first word of the first line wins');
});

test('latestAssigned() returns the latest assignment for the requested user', () => {
  const events = [
    { id: 1, event: 'assigned', assignee: { login: 'prince' }, created_at: '2026-12-01T10:00:00Z' },
    { id: 2, event: 'assigned', assignee: { login: 'rahul' }, created_at: '2026-12-03T10:00:00Z' },
    { id: 3, event: 'unassigned', assignee: { login: 'prince' }, created_at: '2026-12-04T10:00:00Z' },
    { id: 4, event: 'assigned', assignee: { login: 'prince' }, created_at: '2026-12-05T10:00:00Z' },
  ];

  assert.equal(latestAssigned(events, 'prince'), events[3]);
});

test('latestAssigned() uses the numeric event id when assignment times are equal', () => {
  const events = [
    { id: 10, event: 'assigned', assignee: { login: 'prince' }, created_at: T },
    { id: 20, event: 'assigned', assignee: { login: 'prince' }, created_at: T },
  ];

  assert.equal(latestAssigned(events, 'prince'), events[1]);
});

test('latestAssigned() returns null when no matching assignment exists', () => {
  const events = [
    { id: 1, event: 'assigned', assignee: { login: 'rahul' }, created_at: T },
    { id: 2, event: 'unassigned', assignee: { login: 'prince' }, created_at: T },
  ];

  assert.equal(latestAssigned(events, 'prince'), null);
  assert.equal(latestAssigned([], 'prince'), null);
  assert.equal(latestAssigned(null, 'prince'), null);
});

test('latestAssigned() ignores events without a string created_at', () => {
  const invalid = { id: 1, event: 'assigned', assignee: { login: 'prince' }, created_at: null };

  assert.equal(latestAssigned([invalid], 'prince'), null);
});

test('compareEvents() compares timestamps first and numeric ids when timestamps are equal', () => {
  const earlier = { id: 100, created_at: '2026-12-05T09:00:00Z' };
  const later = { id: 1, created_at: '2026-12-05T10:00:00Z' };

  assert.ok(compareEvents(later, earlier) > 0);
  assert.ok(compareEvents(earlier, later) < 0);

  const sameTimeHigherId = { id: 10, created_at: T };
  const sameTimeLowerId = { id: 2, created_at: T };

  assert.ok(compareEvents(sameTimeHigherId, sameTimeLowerId) > 0);
  assert.ok(compareEvents(sameTimeLowerId, sameTimeHigherId) < 0);
  assert.equal(compareEvents(sameTimeHigherId, sameTimeHigherId), 0);
});

// --- the recount ------------------------------------------------------------------------------------------------------

test('the order of a recount: time, then event id, then issue number', () => {
  const e = (id, at = T) => ({ id, created_at: at });
  assert.deepEqual(keptIssues([{ number: 30, event: e(1) }, { number: 10, event: e(3) }, { number: 20, event: e(2) }], 2), [30, 20]);
  assert.deepEqual(keptIssues([{ number: 1, event: e(9, '2026-12-05T10:00:01Z') }, { number: 2, event: e(5) }], 1), [2]);
  assert.deepEqual(keptIssues([{ number: 2, event: e(5) }, { number: 1, event: e(5) }], 1), [1]);
  assert.deepEqual(missingEvents([{ number: 1, event: null }, { number: 2, event: e(1, '2026-12-05T09:00:00Z') }, { number: 3, event: e(1, '2026-12-05T09:00:00Z') }], { own: 2, since: T }), [1, 2]);
});

/**
 * Runs several /take of one person at once, in a given order of their phases: P (read the issue and the list), A (assign)
 * and R (count again, and what follows). `order` lists run indices; each occurrence starts that run's next phase, and a
 * phase runs alone until the run starts its next one or ends. A function in `order` runs between two phases.
 */
async function interleave(gh, numbers, order, options = {}) {
  let pos = 0;
  let active = null;
  const waiting = new Map();
  const done = new Set();
  const advance = () => {
    while (active === null && pos < order.length) {
      const r = order[pos];
      if (typeof r === 'function') { pos++; r(); continue; }
      if (done.has(r)) { pos++; continue; }
      const go = waiting.get(r);
      if (!go) return;
      waiting.delete(r);
      pos++;
      active = r;
      go();
    }
  };
  const enter = (r) => new Promise((go) => { if (active === r) active = null; waiting.set(r, go); advance(); });
  const results = await Promise.all(numbers.map((number, r) => {
    let assigned = false;
    let counting = false;
    const api = async (method, path, body) => {
      if (method === 'GET' && path === `/repos/${REPO}/issues/${number}`) await enter(r);
      else if (method === 'POST' && path.endsWith('/assignees')) { assigned = true; await enter(r); }
      else if (assigned && !counting && method === 'GET') { counting = true; await enter(r); }
      return gh.api(method, path, body);
    };
    return take(gh, number, '/take', { ...options, api }).finally(() => { done.add(r); if (active === r) active = null; advance(); });
  }));
  return results;
}

function* orders(counts) {
  if (counts.every((c) => c === 0)) { yield []; return; }
  for (let r = 0; r < counts.length; r++) {
    if (!counts[r]) continue;
    counts[r]--;
    for (const rest of orders(counts)) yield [r, ...rest];
    counts[r]++;
  }
}

const PERMUTATIONS = [[10, 20, 30], [10, 30, 20], [20, 10, 30], [20, 30, 10], [30, 10, 20], [30, 20, 10]];

test('three /take in the same second on three issues end with two assigned and one limit reply, in every interleaving', { timeout: 60_000 }, async () => {
  let runs = 0;
  for (const numbers of PERMUTATIONS) {
    for (const order of orders([3, 3, 3])) {
      const gh = new GitHub({ issues: { 10: {}, 20: {}, 30: {} } });
      const results = await interleave(gh, numbers, order);
      const where = `issues ${numbers} order ${order.join('')}`;
      assert.deepEqual(results.map((r) => r.code), [0, 0, 0], where);
      assert.equal(gh.assigned('newcomer').length, 2, where);
      assert.equal(gh.replies(/the limit is 2 per person/).length, 1, where);
      assert.equal(gh.replies(/assigned to you/).length, 2, where);
      runs++;
    }
  }
  assert.equal(runs, 6 * 1680);
});

test('equal times and an early recount: a lower issue number assigned later is the one undone', async () => {
  const gh = new GitHub({ issues: { 10: {}, 20: {}, 30: {} } });
  // runs: 0 -> #30, 1 -> #20, 2 -> #10. Every check first, then #30 and #20 assigned, #30 counts (two), #10 assigned, the rest count.
  await interleave(gh, [30, 20, 10], [0, 1, 2, 0, 1, 0, 2, 1, 2]);
  assert.deepEqual(gh.assigned('newcomer'), [20, 30]);
  assert.deepEqual(gh.replies(/the limit is/).map((c) => c.number), [10]);
});

test('a missing assigned event is read again; one that never appears ends in a clear failure and undoes nothing', async () => {
  const gh = new GitHub({ issues: { 10: {}, 20: {}, 30: {} } });
  const real = gh.event.bind(gh);
  gh.event = (number, kind, login, at) => { const e = real(number, kind, login, at); if (number === 20 && kind === 'assigned') gh.hidden.set(e.id, 2); return e; };
  let pauses = 0;
  await interleave(gh, [10, 20, 30], [0, 1, 2, 0, 1, 2, 0, 1, 2], { sleep: async () => { pauses++; } });
  assert.deepEqual(gh.assigned('newcomer'), [10, 20]);
  assert.ok(pauses > 0, 'it paused before reading again');
  assert.equal(gh.replies(/the limit is/).length, 1);

  const never = new GitHub({ issues: { 10: {}, 20: {}, 30: {} } });
  const realNever = never.event.bind(never);
  never.event = (number, kind, login, at) => { const e = realNever(number, kind, login, at); if (number === 20 && kind === 'assigned') never.hidden.set(e.id, 99); return e; };
  let sleeps = 0;
  const results = await interleave(never, [10, 20, 30], [0, 1, 2, 0, 1, 2, 0, 1, 2], { sleep: async () => { sleeps++; } });
  assert.deepEqual(never.assigned('newcomer'), [10, 20, 30], 'nothing is undone without an order');
  assert.ok(results.every((r) => r.code === 1), 'every run that counted three fails');
  assert.equal(never.comments.length, 0, 'no reply at all');
  assert.equal(sleeps, 3 * RETRIES, `${RETRIES} reads again per run, no more`);
  assert.match(results[2].out, /::error::Assigned #30 to newcomer, but GitHub does not return the assignment of #20 yet.*stays assigned/);
});

test('a person over the limit by a maintainer, with two /take at once: only the issues of the /take are undone', async () => {
  const gh = new GitHub({ issues: { 1: { assignees: ['newcomer'] }, 2: {}, 8: {}, 9: {} } });
  const maintainer = () => { gh.issues.get(2).assignees.push('newcomer'); gh.event(2, 'assigned', 'newcomer', '2026-12-05T09:59:00Z'); };
  const results = await interleave(gh, [8, 9], [0, 1, 0, 1, maintainer, 0, 1]);
  assert.deepEqual(results.map((r) => r.code), [0, 0]);
  assert.deepEqual(gh.assigned('newcomer'), [1, 2], 'the maintainer\'s assignments stay, both of this /take are undone');
  assert.deepEqual(gh.calls.filter((c) => c.method === 'DELETE').map((c) => c.path), [`/repos/${REPO}/issues/8/assignees`, `/repos/${REPO}/issues/9/assignees`]);
  assert.deepEqual(gh.replies(/the limit is 2 per person/).map((c) => c.number), [8, 9]);
});

test('a third /take after a /release is assigned', async () => {
  const gh = new GitHub({ issues: { 1: { assignees: ['newcomer'] }, 2: { assignees: ['newcomer'] }, 3: {} } });
  await take(gh, 3, '/take');
  assert.deepEqual(gh.assigned('newcomer'), [1, 2]);
  await take(gh, 2, '/release');
  await take(gh, 3, '/take');
  assert.deepEqual(gh.assigned('newcomer'), [1, 3]);
});

test('the /take of an issue released before: the old assigned event counts as missing until the new one shows', async () => {
  // #5 was taken and released an hour ago; one issue is assigned already; #5 and #6 are taken at once, #6 assigned first.
  const gh = new GitHub({ issues: { 1: { assignees: ['newcomer'] }, 5: {}, 6: {} } });
  gh.event(5, 'assigned', 'newcomer', '2026-12-05T09:00:00Z');
  gh.event(5, 'unassigned', 'newcomer', '2026-12-05T09:05:00Z');
  const real = gh.event.bind(gh);
  gh.event = (number, kind, login, at) => { const e = real(number, kind, login, at); if (number === 5 && kind === 'assigned') gh.hidden.set(e.id, 1); return e; };
  const results = await interleave(gh, [5, 6], [0, 1, 1, 0, 0, 1]);
  assert.deepEqual(results.map((r) => r.code), [0, 0]);
  assert.deepEqual(gh.assigned('newcomer'), [1, 6], '#6 was assigned first, so #5 is undone');
  assert.deepEqual(gh.replies(/the limit is/).map((c) => c.number), [5]);
});

// --- failures ---------------------------------------------------------------------------------------------------------

test('an API error after assigning leaves a clear failure, the issue assigned and no reply', async () => {
  const gh = new GitHub({ issues: { 7: {} } });
  let lists = 0;
  gh.fail = (method, path) => (method === 'GET' && /assignee=/.test(path) && ++lists === 2 ? 502 : 0);
  const { code, out } = await take(gh, 7, '/take');
  assert.equal(code, 1);
  assert.deepEqual(gh.assigned('newcomer'), [7]);
  assert.equal(gh.comments.length, 0);
  assert.match(out, /^::error::Assigned #7 to newcomer, but could not count their open issues again \(HTTP 502\)\. The issue stays assigned/);
});

test('if the limit reply fails after unassigning, the error does not say the issue stayed assigned', async () => {
  const gh = new GitHub({ issues: { 10: {}, 20: {}, 30: {} } });
  gh.fail = (method, path) => (method === 'POST' && path === `/repos/${REPO}/issues/30/comments` ? 500 : 0);
  const results = await interleave(gh, [10, 20, 30], [0, 1, 2, 0, 1, 2, 0, 1, 2]);
  assert.deepEqual(gh.assigned('newcomer'), [10, 20]);
  assert.equal(results[2].code, 1);
  assert.match(results[2].out, /::error::Unassigned #30 from newcomer \(over the limit\), but the reply failed \(HTTP 500\)/);
  assert.doesNotMatch(results[2].out, /still assigned|stays assigned/);
});

test('if the reply to a /release that is not yours fails, nothing is changed and one ::error:: line says so', async () => {
  const gh = new GitHub({ issues: { 8: { assignees: ['someone'] } } });
  gh.fail = (method, path) => (method === 'POST' && path === `/repos/${REPO}/issues/8/comments` ? 500 : 0);
  const { code, out } = await take(gh, 8, '/release');
  assert.equal(code, 1);
  assert.deepEqual(gh.issues.get(8).assignees, ['someone']);
  assert.equal(gh.comments.length, 0);
  assert.ok(!gh.calls.some((c) => c.path.endsWith('/assignees')), 'no assignee is written');
  assert.equal(out, '::error::Could not reply on #8 (HTTP 500); nothing was changed.');
});

// --- the event file ---------------------------------------------------------------------------------------------------

test('readEvent parses comments and rejects invalid events', () => {
  const comment = { body: '/take', user: { login: 'ana', type: 'User' }, created_at: T };
  const issue = { number: 7 };
  const cases = [
    [JSON.stringify({ comment, issue }), { body: '/take', author: 'ana', userType: 'User', createdAt: T, issue: 7 }],
    [JSON.stringify({ comment: {}, issue }), { body: '', author: '', userType: '', createdAt: '', issue: 7 }],
    ['not json', null],
    ['{}', null],
    ['{"comment":"x"}', null],
    ['{"comment":{"body":5}}', null],
  ];
  for (const [text, expected] of cases) assert.deepEqual(readEvent(text), expected, text);
});

const MARKER = 'zq-marker-5e1c';

test('a body of several lines, with quotes and shell characters, is parsed and nothing of it is printed or sent', async () => {
  const tricky = `/Take now "${MARKER}" $(touch pwned) \`id\` ; rm -rf / 'x'\r\nsecond line ${MARKER}\n/release`;
  const gh = new GitHub({ issues: { 7: {} } });
  const taken = await take(gh, 7, tricky);
  assert.equal(taken.code, 0);
  assert.deepEqual(gh.assigned('newcomer'), [7]);
  assert.doesNotMatch(taken.out + JSON.stringify(gh.calls), new RegExp(MARKER));
  const other = new GitHub({ issues: { 7: {} } });
  const res = await take(other, 7, `"${MARKER}" /take\n/take\n/release`);
  assert.equal(res.code, 0);
  assert.deepEqual(other.calls, [], 'both commands on lines of their own: nothing');
  assert.doesNotMatch(res.out, new RegExp(MARKER));
});

test('a missing or invalid event file ends with one ::error:: line that quotes nothing', async () => {
  for (const event of [null, `{"comment": {"body": "/take ${MARKER}"`, '', '[]', '{"comment": {"body": 5}}']) {
    const gh = new GitHub({ issues: { 7: {} } });
    const result = await take(gh, 7, '/take', { event });
    assert.equal(result.code, 1, String(event));
    assert.deepEqual(gh.calls, [], 'nothing is called');
    assert.equal(result.out, '::error::Could not read the comment from the event file.');
  }
});
test('actionable()', () => {
  assert.equal(actionable({ state: 'open' }), true);
  assert.equal(actionable({ state: 'closed' }), false);
  assert.equal(
    actionable({ state: 'open', pull_request: {} }),
    false
  );

  assert.equal(actionable(null), false);
});

test('isUnclaimedData()', () => {
  assert.equal(isUnclaimedData({ type: { name: 'Data' }, labels: [{ name: 'help wanted' }] }), true);
  assert.equal(isUnclaimedData({ type: { name: 'Data' }, labels: ['good first issue']}), true);
  assert.equal(isUnclaimedData({ type: { name: 'Data' }}), false);
  assert.equal(isUnclaimedData({ type: { name: 'Task' }, labels: [{ name: 'help wanted' }] }), false);
  assert.equal(isUnclaimedData(null), false);
});
