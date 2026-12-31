// The reminder after 7 days (scripts/take-reminder.mjs, scripts/lib/take-reminder.mjs), against injected GitHub calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run } from './take-reminder.mjs';
import { marker, maintainers, parseMode, reminderText, remindersFor, worthReading } from './lib/take-reminder.mjs';

const REPO = 'test/repo';
const NOW = Date.parse('2026-12-05T12:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86_400_000).toISOString().replace(/\.000Z$/, 'Z');
const TEAM = maintainers(readFileSync(new URL('../MAINTAINERS.md', import.meta.url), 'utf8'));

let ids = 100;
const assigned = (login, days) => ({ event: 'assigned', id: ids++, assignee: { login }, created_at: daysAgo(days) });
const commented = (login, days, body = 'hi') => ({ event: 'commented', id: ids++, user: { login }, body, created_at: daysAgo(days) });
const pr = (login, { state = 'open', merged = null } = {}) => ({
  event: 'cross-referenced', created_at: daysAgo(1),
  source: { type: 'issue', issue: { number: 900 + ids++, state, user: { login }, pull_request: { merged_at: merged } } },
});
const issue = (number, logins, labels = []) => ({ number, state: 'open', labels: labels.map((name) => ({ name })), assignees: logins.map((login) => ({ login })) });

/** Runs the reminder over { number: { issue, timeline } }; returns the comments posted, the summary and the calls. */
async function remind(world, { mode = 'on', fail = () => 0 } = {}) {
  const calls = [];
  const posted = [];
  let summary = '';
  const out = [];
  const code = await run({
    env: { TAKE_REMINDER_MODE: mode, GITHUB_REPOSITORY: REPO }, now: NOW,
    summary: (t) => { summary += t; }, log: (s) => out.push(s), error: (s) => out.push(s),
    api: async (method, path, body) => {
      calls.push(`${method} ${path}`);
      const status = fail(method, path);
      if (status) throw Object.assign(new Error('x'), { status });
      const url = new URL(path, 'https://api.test');
      if (url.searchParams.get('page') && url.searchParams.get('page') !== '1') return [];
      const parts = url.pathname.split('/').slice(5);
      if (method === 'GET' && !parts[0]) return Object.values(world).map((w) => w.issue);
      if (method === 'GET' && parts[1] === 'timeline') return world[parts[0]].timeline;
      if (method === 'POST' && parts[1] === 'comments') { posted.push({ number: Number(parts[0]), body: body.body }); return {}; }
      throw new Error(`unexpected ${method} ${path}`);
    },
  });
  return { code, posted, summary, calls, out: out.join('\n') };
}

const one = (timeline, logins = ['ana'], labels = []) => ({ 7: { issue: issue(7, logins, labels), timeline } });

test('the reminder text is exactly the approved one, with the marker on its own line', () => {
  assert.equal(reminderText('ana', 123), "@ana this issue has been assigned to you for a week and we don't see a pull request for it yet. If you're working on it, a draft pull request or a short comment here is enough. If you can't continue, comment `/release` and it's free for someone else. Thanks!\n<!-- take-reminder assigned-event:123 -->");
  assert.equal(marker(123), '<!-- take-reminder assigned-event:123 -->');
  assert.deepEqual(TEAM, ['pacocartones', 'leonmag']);
  assert.deepEqual(['on', 'shadow', 'off', '', undefined, 'ON', 'yes'].map(parseMode), ['on', 'shadow', 'off', 'off', 'off', 'off', 'off']);
});

test('a reminder after 7 days without a pull request or a comment, and each condition on its own stops it', async () => {
  const base = assigned('ana', 8);
  const yes = await remind(one([base]));
  assert.equal(yes.code, 0);
  assert.deepEqual(yes.posted, [{ number: 7, body: reminderText('ana', base.id) }]);
  const cases = {
    'assigned 6 days ago': one([assigned('ana', 6)]),
    'an open pull request of theirs': one([assigned('ana', 8), pr('ana')]),
    'a pull request of theirs merged after the assignment': one([assigned('ana', 8), pr('ana', { state: 'closed', merged: daysAgo(2) })]),
    'a comment of theirs since the assignment': one([assigned('ana', 8), commented('ana', 3)]),
    'label blocked': one([assigned('ana', 8)], ['ana'], ['blocked']),
    'label tracker': one([assigned('ana', 8)], ['ana'], ['tracker']),
    'an assignee who is a maintainer': one([assigned('LeonMAG', 30)], ['LeonMAG']),
  };
  for (const [what, world] of Object.entries(cases)) assert.deepEqual((await remind(world)).posted, [], what);
  // An open pull request opened before the assignment still counts.
  const early = { event: 'cross-referenced', created_at: daysAgo(20), source: { issue: { state: 'open', user: { login: 'ana' }, pull_request: { merged_at: null } } } };
  assert.deepEqual((await remind(one([early, assigned('ana', 8)]))).posted, [], 'an open pull request opened before the assignment');
});

test('what does not stop it: a pull request by somebody else, one closed without merging, one merged before, a comment before', async () => {
  const cases = {
    'a pull request by somebody else': [assigned('ana', 8), pr('bo')],
    'closed without merging': [assigned('ana', 8), pr('ana', { state: 'closed' })],
    'merged before the assignment': [pr('ana', { state: 'closed', merged: daysAgo(20) }), assigned('ana', 8)],
    'their comment before the assignment': [commented('ana', 9, '/take'), assigned('ana', 8)],
    'a comment by somebody else': [assigned('ana', 8), commented('bo', 2)],
  };
  for (const [what, timeline] of Object.entries(cases)) assert.equal((await remind(one(timeline))).posted.length, 1, what);
});

test('one reminder per assignment: the marker stops a second, a reassignment after a reminder gets its own', async () => {
  const first = assigned('ana', 20);
  const reminder = commented('github-actions[bot]', 12, reminderText('ana', first.id));
  assert.deepEqual((await remind(one([first, reminder]))).posted, [], 'the marker of this assignment');
  const fake = commented('mallory', 12, reminderText('ana', first.id));
  assert.equal((await remind(one([first, fake]))).posted.length, 1, 'only the bot\'s marker counts');
  const again = assigned('ana', 8);
  const later = await remind(one([first, reminder, { event: 'unassigned', assignee: { login: 'ana' }, created_at: daysAgo(10) }, again]));
  assert.deepEqual(later.posted, [{ number: 7, body: reminderText('ana', again.id) }]);
  assert.deepEqual((await remind(one([first, reminder, assigned('ana', 2)]))).posted, [], 'a reassignment two days ago');
});

test('at most 10 comments per run, oldest assignment first; maintainers and skipped labels cost no timeline read', async () => {
  const world = {};
  for (let n = 1; n <= 13; n++) world[n] = { issue: issue(n, ['ana']), timeline: [assigned('ana', 8 + (n % 13))] };
  world[50] = { issue: issue(50, ['pacocartones']), timeline: [] };
  world[51] = { issue: issue(51, ['ana'], ['tracker']), timeline: [] };
  world[52] = { issue: { ...issue(52, ['ana']), pull_request: {} }, timeline: [] };
  const { posted, calls } = await remind(world);
  assert.equal(posted.length, 10);
  assert.deepEqual(posted.map((p) => p.number), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3], 'oldest first; the three newest (#2, #1, #13) wait');
  assert.ok(!calls.some((c) => /issues\/(50|51|52)\//.test(c)), 'no timeline read for them');
  assert.equal(calls.filter((c) => c.startsWith('GET /repos/test/repo/issues?')).length, 1, 'one list');
});

test('the modes: on posts, shadow lists in the summary only, anything else does nothing at all', async () => {
  const base = assigned('ana', 8);
  const shadow = await remind(one([base]), { mode: 'shadow' });
  assert.deepEqual(shadow.posted, []);
  assert.match(shadow.summary, /shadow: nothing posted/);
  assert.match(shadow.summary, /\| #7 \| @ana \|/);
  const on = await remind(one([base]), { mode: 'on' });
  assert.equal(on.posted.length, 1);
  assert.match(on.summary, /1 of 1 reminder\(s\) posted/);
  for (const mode of ['', 'off', 'On', 'true']) {
    const off = await remind(one([base]), { mode });
    assert.equal(off.code, 0);
    assert.deepEqual(off.calls, [], `mode ${JSON.stringify(mode)}`);
  }
});

test('the reminder never unassigns, closes or labels: its only write is a comment; a failed timeline read is skipped and fails the run', async () => {
  const world = { 7: { issue: issue(7, ['ana']), timeline: [assigned('ana', 8)] }, 8: { issue: issue(8, ['bo']), timeline: [assigned('bo', 9)] } };
  const res = await remind(world, { fail: (m, p) => (p.includes('/issues/8/timeline') ? 502 : 0) });
  assert.equal(res.code, 1);
  assert.deepEqual(res.posted.map((p) => p.number), [7]);
  assert.deepEqual(res.calls.filter((c) => !c.startsWith('GET ')), ['POST /repos/test/repo/issues/7/comments']);
  assert.match(res.out, /::warning::Could not read the timeline of #8 \(HTTP 502\)/);
  const source = readFileSync(new URL('./take-reminder.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /'(DELETE|PATCH|PUT)'|\/labels|\/assignees/);
});

test('remindersFor ignores a closed issue or a pull request', () => {
  const tl = [assigned('ana', 8)];
  assert.equal(remindersFor(issue(7, ['ana']), tl, { now: NOW, team: TEAM }).length, 1);
  assert.deepEqual(remindersFor({ ...issue(7, ['ana']), state: 'closed' }, tl, { now: NOW, team: TEAM }), []);
  assert.deepEqual(remindersFor({ ...issue(7, ['ana']), pull_request: {} }, tl, { now: NOW, team: TEAM }), []);
});

test('worthReading selects only open issues with at least one non-maintainer assignee', () => {
  const I = (over) => ({
    state: 'open',
    labels: [],
    assignees: [{ login: 'someone' }],
    ...over,
  });

  assert.equal(worthReading(I(), TEAM), true);

  assert.equal(worthReading(I({ state: 'closed' }), TEAM), false);
  assert.equal(worthReading(I({ pull_request: {} }), TEAM), false);
  assert.equal(worthReading(I({ labels: ['blocked'] }), TEAM), false);
  assert.equal(worthReading(I({ labels: [{ name: 'tracker' }] }), TEAM), false);

  assert.equal(worthReading(I({ assignees: [{ login: TEAM[0] }] }), TEAM), false);
  assert.equal(worthReading(I({ assignees: [{ login: TEAM[0].toUpperCase() }] }), TEAM), false);

  assert.equal(
    worthReading(I({ assignees: [{ login: TEAM[0] }, { login: 'someone' }] }), TEAM),
    true,
  );

  assert.equal(worthReading(I({ assignees: [] }), TEAM), false);
  assert.equal(worthReading({ state: 'open', labels: [] }, TEAM), false);
  assert.equal(worthReading(null, TEAM), false);
});