// The weekly community figures (scripts/community-health.mjs, its lib), against injected GitHub calls.

import {
  // ...purane naam jo pehle se likhe hain...
  mergesByPerson,
} from './lib/community-health.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './community-health.mjs';
import {
  LOW_MARKER, MARKER, communityTotals, freeGoodFirst, issueBody, lowComment, lowSupply, wasLow,
} from './lib/community-health.mjs';

const REPO = 'test/repo';
const BOT = 'github-actions[bot]';
const MAINTAINERS = '| [@pacocartones](https://github.com/pacocartones) | Maintainer |\n| [@LeonMAG](https://github.com/LeonMAG) | Maintainer |\n';
const NOW = Date.parse('2026-12-14T12:00:00Z');
const day = (d) => new Date(NOW - d * 86_400_000).toISOString();

const pull = (login, merged, type = 'User') => ({ user: { login, type }, merged_at: merged });
const gfi = (number, extra = {}) => ({ number, state: 'open', labels: [{ name: 'good first issue' }], assignees: [], type: { name: 'Task' }, ...extra });
const star = (login, d) => ({ user: { login }, starred_at: day(d) });

test('freeGoodFirst counts the free ones, Task and Data apart', () => {
  const got = freeGoodFirst([gfi(1), gfi(2, { type: { name: 'Data' } }), gfi(3, { assignees: [{ login: 'x' }] }),
    gfi(4, { labels: [{ name: 'good first issue' }, { name: 'blocked' }] }), gfi(5, { pull_request: {} }),
    gfi(6, { labels: [{ name: 'help wanted' }] }), gfi(7, { state: 'closed' }), gfi(8)]);
  assert.deepEqual(got, { task: 2, data: 1 });
  assert.equal(lowSupply(got), true);
  assert.equal(lowSupply({ task: 10, data: 0 }), false);
});

test('communityTotals: counts only, maintainers and bots left out, returning within 60 days of the first merge', () => {
  const pulls = [
    pull('Ana', day(100)), pull('Ana', day(70)), // returned 30 days after the first
    pull('bo', day(100)), pull('bo', day(10)), // merged again, but 90 days later
    pull('cy', day(20)), // too recent to count for returning
    pull('pacocartones', day(100)), pull('dependabot[bot]', day(100), 'Bot'), { user: { login: 'dee', type: 'User' }, merged_at: null },
  ];
  const t = communityTotals({ pulls, stargazers: [star('ana', 5), star('zed', 40), star('cy', 200)], team: ['pacocartones', 'leonmag'], now: NOW });
  assert.deepEqual(t, { contributors: 3, starred: 2, eligible: 2, returned: 1, stars: 3, starsLast30: 1 });
});

test('the issue body shows totals and the low-supply line, and the comment and marker match', () => {
  const totals = { contributors: 71, starred: 4, eligible: 50, returned: 20, stars: 170, starsLast30: 7 };
  const low = issueBody({ date: '2026-12-14', supply: { task: 3, data: 9 }, totals });
  assert.match(low, /\| Free good first issues claimed with `\/take` \| 3 \(below 10: add more\) \|/);
  assert.match(low, /\| … of them who starred the repository \| 4 \(6%\) \|/);
  assert.match(low, /\| … who merged again within 60 days of their first merge \| 20 of 50 \(40%\) \|/);
  assert.match(low, /\| Stars \| 170 \(7 in the last 30 days\) \|/);
  assert.ok(low.endsWith(MARKER));
  assert.equal(wasLow(low), true);
  const ok = issueBody({ date: '2026-12-14', supply: { task: 12, data: 9 }, totals: { ...totals, contributors: 0, starred: 0 } });
  assert.equal(wasLow(ok), false);
  assert.match(ok, /\| 0 \(n\/a\) \|/);
  assert.ok(lowComment({ task: 3 }).endsWith(LOW_MARKER));
});

async function report(world, { fail = () => 0 } = {}) {
  const calls = []; let summary = ''; const out = [];
  const code = await run({
    env: { GITHUB_REPOSITORY: REPO }, now: NOW, readFile: () => MAINTAINERS,
    summary: (t) => { summary += t; }, log: (s) => out.push(s), error: (s) => out.push(s),
    api: async (method, path, body) => {
      const status = fail(method, path);
      if (status) throw Object.assign(new Error('x'), { status });
      const url = new URL(path, 'https://api.test');
      if (method === 'GET') {
        if (url.pathname === '/repos/test/repo') return { stargazers_count: 162 };
        if (url.searchParams.get('page') !== '1') return [];
        if (url.pathname.endsWith('/pulls')) return world.pulls;
        if (url.pathname.endsWith('/stargazers')) return world.stars;
        if (url.searchParams.get('labels') === 'tracker') return world.trackers;
        return world.issues;
      }
      if (url.pathname === '/graphql') {
        const after = body.variables.after;
        const edges = (world.stars).slice(after ? 1 : 0, after ? undefined : 1).map((x) => ({ starredAt: x.starred_at, node: { login: x.user.login } }));
        return { data: { repository: { stargazers: { edges, pageInfo: { hasNextPage: !after && world.stars.length > 1, endCursor: 'c1' } } } } };
      }
      calls.push({ method, path: url.pathname, body });
      return method === 'POST' && url.pathname.endsWith('/issues') ? { number: 99 } : {};
    },
  });
  return { code, calls, summary, out: out.join('\n') };
}

const WORLD = { pulls: [pull('Ana', day(100))], stars: [star('ana', 5)], issues: [gfi(1)], trackers: [] };

test('the first run creates the tracker issue, and comments because the supply is low', async () => {
  const r = await report(WORLD);
  assert.equal(r.code, 0);
  assert.deepEqual(r.calls.map((c) => `${c.method} ${c.path}`), ['POST /repos/test/repo/issues', 'POST /repos/test/repo/issues/99/comments']);
  assert.equal(r.calls[0].body.title, 'Community health');
  assert.deepEqual(r.calls[0].body.labels, ['tracker']);
});

test('later runs rewrite the same issue; the low comment only when the supply has just gone low', async () => {
  const mine = (body) => ({ number: 4, user: { login: BOT }, body: `${body}\n${MARKER}` });
  const stillLow = await report({ ...WORLD, trackers: [{ number: 3, user: { login: 'someone' }, body: MARKER }, mine('**Good first issues are running low.**')] });
  assert.deepEqual(stillLow.calls.map((c) => `${c.method} ${c.path}`), ['PATCH /repos/test/repo/issues/4']);
  const justLow = await report({ ...WORLD, trackers: [mine('Good first issues: enough are free to take.')] });
  assert.deepEqual(justLow.calls.map((c) => `${c.method} ${c.path}`), ['PATCH /repos/test/repo/issues/4', 'POST /repos/test/repo/issues/4/comments']);
  const plenty = await report({ ...WORLD, issues: Array.from({ length: 10 }, (_, i) => gfi(i + 1)), trackers: [mine('x')] });
  assert.deepEqual(plenty.calls.map((c) => `${c.method} ${c.path}`), ['PATCH /repos/test/repo/issues/4']);
});

test('stargazers: REST refused, GraphQL pages through them; both refused, the repository count and not available', async () => {
  const world = { ...WORLD, stars: [star('ana', 5), star('zed', 40)] };
  const viaGraphql = await report(world, { fail: (m, p) => (p.includes('/stargazers') ? 403 : 0) });
  assert.equal(viaGraphql.code, 0);
  assert.match(viaGraphql.summary, /\| Stars \| 2 \(1 in the last 30 days\) \|/);
  assert.match(viaGraphql.summary, /\| … of them who starred the repository \| 1 \(100%\) \|/);
  assert.match(viaGraphql.out, /REST stargazers: HTTP 403; trying GraphQL/);
  const neither = await report(world, { fail: (m, p) => (p.includes('/stargazers') || p === '/graphql' ? 403 : 0) });
  assert.equal(neither.code, 0, 'the issue is still updated');
  assert.match(neither.summary, /\| Stars \| 162 \|/);
  assert.match(neither.summary, /\| … of them who starred the repository \| not available this run/);
  assert.equal(neither.calls[0].method, 'POST');
});

test('a failed read writes nothing and fails; the output names no person', async () => {
  const r = await report(WORLD, { fail: (m, p) => (p.includes('/pulls') ? 502 : 0) });
  assert.equal(r.code, 1);
  assert.deepEqual(r.calls, []);
  assert.match(r.out, /Could not read the pull requests \(HTTP 502\)/, 'the error names what it could not read');
  const ok = await report(WORLD);
  assert.doesNotMatch(ok.summary + ok.out, /ana/i, 'totals only');
});


test('mergesByPerson groups by lowercase login, sorts ascending, and excludes invalid entries', () => {
  // 1. Grouping, case-insensitive login, and ascending sort (oldest first)
  const grouped = mergesByPerson(
    [pull('Ana', day(10)), pull('ana', day(30)), pull('bo', day(5))],
    []
  );
  assert.deepEqual([...grouped.keys()], ['ana', 'bo']);
  assert.deepEqual(grouped.get('ana'), [Date.parse(day(30)), Date.parse(day(10))]);

  // 2. Exclusions: bot, unmerged PR, null user, and maintainer in team list
  assert.equal(mergesByPerson([pull('x[bot]', day(1), 'Bot')], []).size, 0);
  assert.equal(mergesByPerson([pull('ana', null)], []).size, 0);
  assert.equal(mergesByPerson([{ user: null, merged_at: day(1) }], []).size, 0);
  assert.equal(mergesByPerson([pull('LeonMAG', day(1))], ['leonmag']).size, 0);

  // 3. Null input returns an empty map
  assert.equal(mergesByPerson(null, []).size, 0);
});