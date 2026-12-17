// The one-off thank-you to past contributors (scripts/thank-past-contributors.mjs, its lib), against injected GitHub calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './thank-past-contributors.mjs';
import {
  DEFAULT_LIMIT, MAX_LIMIT, claimSentence, listedIn, marker, openGoodFirst, parseLimit, recipients, suggestionsFor, thankedLogins, thanksText,
} from './lib/thank-past-contributors.mjs';

const REPO = 'test/repo';
const BOT = 'github-actions[bot]';
const MAINTAINERS = '| [@pacocartones](https://github.com/pacocartones) | Maintainer |\n| [@LeonMAG](https://github.com/LeonMAG) | Maintainer |\n';
const CONTRIBUTORS = '| [@Ana](https://github.com/Ana) | 1 |\n| [@bo](https://github.com/bo) | 2 |\n';

const pull = (login, number, merged, extra = {}) => ({ number, user: { login, type: 'User' }, merged_at: merged, locked: false, ...extra });
const gfi = (number, extra = {}) => ({ number, state: 'open', labels: [{ name: 'good first issue' }], assignees: [], type: { name: 'Task' }, ...extra });

test('parseLimit: a whole number from 1, capped at the maximum; anything else is the default', () => {
  assert.deepEqual(['1', '15', ' 7 ', '30', '99'].map(parseLimit), [1, 15, 7, 30, MAX_LIMIT]);
  assert.deepEqual(['0', '-3', '2.5', 'ten', '', undefined].map(parseLimit), Array(6).fill(DEFAULT_LIMIT));
});

test('recipients: one per outside person, on the latest merged pull request, oldest first; maintainers, bots, the thanked and locked left out', () => {
  const pulls = [
    pull('Ana', 10, '2026-10-01T00:00:00Z'), pull('Ana', 30, '2026-11-01T00:00:00Z'), pull('Ana', 40, null),
    pull('bo', 20, '2026-09-01T00:00:00Z'),
    pull('PacoCartones', 50, '2026-08-01T00:00:00Z'), pull('dependabot[bot]', 51, '2026-08-01T00:00:00Z', { user: { login: 'dependabot[bot]', type: 'Bot' } }),
    pull('cy', 60, '2026-08-01T00:00:00Z'), pull('dee', 70, '2026-08-02T00:00:00Z', { locked: true }),
  ];
  const got = recipients(pulls, { team: ['pacocartones', 'leonmag'], thanked: new Set(['cy']) });
  assert.deepEqual(got, [{ login: 'bo', number: 20, mergedAt: '2026-09-01T00:00:00Z' }, { login: 'Ana', number: 30, mergedAt: '2026-11-01T00:00:00Z' }]);
});

test('thankedLogins reads the marker from the bot only', () => {
  const got = thankedLogins([
    { user: { login: BOT }, body: `hi\n${marker('Ana')}` },
    { user: { login: 'someone' }, body: marker('bo') },
    { user: { login: BOT }, body: 'no marker' },
  ]);
  assert.deepEqual([...got], ['ana']);
});

test('good first issues: open, unassigned, not blocked or a tracker, not a pull request; suggestions rotate', () => {
  const pool = openGoodFirst([gfi(1), gfi(2, { assignees: [{ login: 'x' }] }), gfi(3, { labels: [{ name: 'good first issue' }, { name: 'blocked' }] }),
    gfi(4, { pull_request: {} }), gfi(5, { labels: [{ name: 'help wanted' }] }), gfi(6, { type: { name: 'Data' } }), gfi(7), gfi(8)]);
  assert.deepEqual(pool.map((p) => p.number), [1, 6, 7, 8]);
  assert.deepEqual(suggestionsFor(pool, 0).map((p) => p.number), [1, 6, 7]);
  assert.deepEqual(suggestionsFor(pool, 1).map((p) => p.number), [8, 1, 6]);
  assert.deepEqual(suggestionsFor([], 0), []);
  assert.deepEqual(suggestionsFor(pool.slice(0, 1), 3).map((p) => p.number), [1]);
});

test('the claim sentence follows CONTRIBUTING.md for code and data issues', () => {
  assert.equal(claimSentence([{ number: 1, data: false }]), 'Comment `/take` on one to claim it.');
  assert.match(claimSentence([{ number: 6, data: true }]), /^Data issues are not claimed/);
  assert.match(claimSentence([{ number: 1, data: false }, { number: 6, data: true }]), /^Comment `\/take` to claim #1; #6 is a data issue/);
});

test('the comment is exactly the approved text, with the marker on its own line', () => {
  const body = thanksText({ login: 'Ana', number: 30, listed: true, contributors: 'https://c', picks: [{ number: 1, data: false }], list: 'https://l' });
  assert.equal(body, [
    'Hi @Ana, thank you again for #30. Work like yours is what keeps this hub accurate, and you\'re listed in [CONTRIBUTORS.md](https://c).',
    'We\'d love to have you back. These good first issues are open and unassigned:\n\n- #1\n\nComment `/take` on one to claim it. Or pick any from the [full list](https://l).',
    'If the project is useful to you and you haven\'t already, a ⭐ helps other people find it. We appreciate you.',
  ].join('\n\n') + '\n<!-- past-contributor-thanks:v1 login:ana -->');
  const unlisted = thanksText({ login: 'zed', number: 9, listed: false, contributors: 'https://c', picks: [], list: 'https://l' });
  assert.doesNotMatch(unlisted, /CONTRIBUTORS/);
  assert.match(unlisted, /the \[open good first issues\]\(https:\/\/l\) are a good place to start/);
  assert.equal(listedIn(CONTRIBUTORS, 'ana'), true);
  assert.equal(listedIn(CONTRIBUTORS, 'zed'), false);
});

async function thank(world, { mode = 'on', limit = '15', fail = () => 0 } = {}) {
  const posted = []; let summary = ''; const out = [];
  const code = await run({
    env: { MODE: mode, LIMIT: limit, GITHUB_REPOSITORY: REPO },
    readFile: (p) => (p.endsWith('MAINTAINERS.md') ? MAINTAINERS : CONTRIBUTORS),
    summary: (t) => { summary += t; }, log: (s) => out.push(s), error: (s) => out.push(s),
    api: async (method, path, body) => {
      const status = fail(method, path);
      if (status) throw Object.assign(new Error('x'), { status });
      const url = new URL(path, 'https://api.test');
      if (method === 'GET' && url.searchParams.get('page') !== '1') return [];
      if (method === 'GET' && url.pathname.endsWith('/pulls')) return world.pulls;
      if (method === 'GET' && url.pathname.endsWith('/issues/comments')) return world.comments;
      if (method === 'GET' && url.pathname.endsWith('/issues')) return world.issues;
      if (method === 'POST') { posted.push({ number: Number(url.pathname.split('/')[5]), body: body.body }); return {}; }
      throw new Error(`unexpected ${method} ${path}`);
    },
  });
  return { code, posted, summary, out: out.join('\n') };
}

const WORLD = {
  pulls: [pull('Ana', 30, '2026-11-01T00:00:00Z'), pull('bo', 20, '2026-09-01T00:00:00Z'), pull('cy', 60, '2026-08-01T00:00:00Z')],
  comments: [{ user: { login: BOT }, body: marker('cy') }],
  issues: [gfi(1), gfi(2)],
};

test('a run posts one comment per person not thanked yet, oldest first, up to the limit', async () => {
  const r = await thank(WORLD, { limit: '1' });
  assert.equal(r.code, 0);
  assert.equal(r.posted.length, 1);
  assert.equal(r.posted[0].number, 20);
  assert.match(r.posted[0].body, /^Hi @bo, thank you again for #20\./);
  assert.match(r.posted[0].body, /- #1\n- #2/);
  assert.match(r.summary, /2 people not thanked yet; this run: 1 \(limit 1\)/);
});

test('shadow posts nothing and shows the list and the first comment; off does nothing at all', async () => {
  const s = await thank(WORLD, { mode: 'shadow' });
  assert.equal(s.code, 0);
  assert.deepEqual(s.posted, []);
  assert.match(s.summary, /\| #20 \| @bo \| 2026-09-01 \| yes \|\n\| #30 \| @Ana \| 2026-11-01 \| yes \|/);
  assert.match(s.summary, /The first comment, as it would be posted[\s\S]*Hi @bo/);
  const off = await thank(WORLD, { mode: '' });
  assert.equal(off.code, 0);
  assert.equal(off.summary, '');
});

test('a failed read posts nothing; a failed post is reported and the run fails', async () => {
  const read = await thank(WORLD, { fail: (m, p) => (p.includes('/issues/comments') ? 502 : 0) });
  assert.equal(read.code, 1);
  assert.deepEqual(read.posted, []);
  const post = await thank(WORLD, { fail: (m, p) => (m === 'POST' && p.includes('/20/') ? 500 : 0) });
  assert.equal(post.code, 1);
  assert.deepEqual(post.posted.map((p) => p.number), [30]);
  assert.match(post.out, /Could not post the thank-you on #20 \(HTTP 500\)/);
});
