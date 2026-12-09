import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeTmpDir } from './lib/tmp.mjs';
import {
  collapseSameDay,
  readProviderRevisions,
  historyFromRevisions,
  mineProviderHistory,
  assertHistoryPlausible,
} from './lib/history.mjs';
import { needsHistory } from './lib/test-tools.mjs';

// A repository where two pull request branches are open at the same time and
// both edit data/providers.json: their commits interleave by date (A1, B1, A2)
// before main merges A, then B, with merge commits.
function overlappingBranches(t) {
  const cwd = makeTmpDir('history-');
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (date, ...args) => execFileSync('git', args, {
    cwd, encoding: 'utf8', env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com',
      GIT_AUTHOR_DATE: `${date}T10:00:00Z`, GIT_COMMITTER_DATE: `${date}T10:00:00Z`
    }
  }).trim();
  git('2026-10-30', 'init', '-q');
  git('2026-10-30', 'symbolic-ref', 'HEAD', 'refs/heads/main');
  mkdirSync(join(cwd, 'data'));
  // One field per line and a provider between the two edited ones, so git
  // merges the two branches without a conflict.
  const providers = {
    alpha: { slug: 'alpha', name: 'Alpha', rate_limits: '10 rpm', notes: 'none' },
    filler: { slug: 'filler', name: 'Filler', rate_limits: '1 rpm', notes: 'none' },
    beta: { slug: 'beta', name: 'Beta', rate_limits: '5 rpm', notes: 'none' },
  };
  const commit = (date, message, edit = {}) => {
    for (const [slug, fields] of Object.entries(edit)) Object.assign(providers[slug], fields);
    writeFileSync(join(cwd, 'data/providers.json'), JSON.stringify({ providers: Object.values(providers) }, null, 2) + '\n');
    git(date, 'add', '.');
    git(date, 'commit', '-qm', message);
  };
  commit('2026-10-30', 'base');
  const snapshot = () => JSON.parse(JSON.stringify(providers));
  const base = snapshot();
  git('2026-11-02', 'checkout', '-qb', 'branch-a');
  commit('2026-11-02', 'A1', { alpha: { rate_limits: '20 rpm' } });
  const afterA1 = snapshot();
  git('2026-11-03', 'checkout', '-q', 'main');
  Object.assign(providers.alpha, base.alpha); // branch B starts from main, without A1
  git('2026-11-03', 'checkout', '-qb', 'branch-b');
  commit('2026-11-03', 'B1', { beta: { notes: 'phone needed' } });
  git('2026-11-04', 'checkout', '-q', 'branch-a');
  Object.assign(providers.alpha, afterA1.alpha); Object.assign(providers.beta, base.beta);
  commit('2026-11-04', 'A2', { alpha: { notes: 'card needed' } });
  git('2026-11-05', 'checkout', '-q', 'main');
  git('2026-11-05', 'merge', '-q', '--no-ff', '-m', 'Merge branch-a', 'branch-a');
  git('2026-11-06', 'merge', '-q', '--no-ff', '-m', 'Merge branch-b', 'branch-b');
  return cwd;
}

test('the history follows main\'s first-parent line: two overlapping merged branches count each field change once, on the day it landed', (t) => {
  const cwd = overlappingBranches(t);
  const revisions = readProviderRevisions(cwd);
  assert.deepEqual(revisions.map((r) => r.date), ['2026-10-30', '2026-11-05', '2026-11-06'],
    'one revision per merge, none from inside the branches');
  const { historyBySlug, monthEnd } = historyFromRevisions(revisions);
  // Each change also carries the main commit that made it (api/v1/changes.json); the values are compared without it.
  const changes = (slug) => historyBySlug[slug].filter((e) => e.kind === 'changed').map((e) => ({ date: e.date, changes: e.changes.map(({ commit, ...c }) => c) }));
  assert.deepEqual(changes('alpha'), [{
    date: '2026-11-05', changes: [
      { field: 'rate_limits', from: '10 rpm', to: '20 rpm' },
      { field: 'notes', from: 'none', to: 'card needed' },
    ]
  }], 'no flip back to 10 rpm from branch B\'s revision');
  assert.deepEqual(historyBySlug.alpha.filter((e) => e.kind === 'changed').flatMap((e) => [e.commit, ...e.changes.map((c) => c.commit)]),
    Array(3).fill(revisions[1].hash), 'the commit is the merge on main, not a commit inside the branch');
  assert.deepEqual(changes('beta'), [{ date: '2026-11-06', changes: [{ field: 'notes', from: 'none', to: 'phone needed' }] }]);
  assert.deepEqual(changes('filler'), []);
  for (const slug of ['alpha', 'beta', 'filler']) {
    assert.deepEqual(historyBySlug[slug].filter((e) => e.kind === 'added').map((e) => e.date), ['2026-10-30'], `${slug} is added once`);
  }
  const november = monthEnd['2026-11'];
  assert.equal(november.date, '2026-11-06', 'the month-end snapshot is main after both merges');
  const bySlug = Object.fromEntries(november.providers.map((p) => [p.slug, p]));
  assert.equal(bySlug.alpha.rate_limits, '20 rpm');
  assert.equal(bySlug.alpha.notes, 'card needed');
  assert.equal(bySlug.beta.notes, 'phone needed');
});
test('collapseSameDay merges same-day changes correctly', () => {
  const events = [
    {
      date: '2026-11-24',
      kind: 'changed',
      commit: 'c1',
      changes: [
        { field: 'notes', from: 'a', to: 'b' },
        { field: 'card_required', from: true, to: null },
      ],
    },
    {
      date: '2026-11-24',
      kind: 'added',
      text: 'Added to the hub',
      changes: [],
    },

    {
      date: '2026-11-24',
      kind: 'changed',
      commit: 'c2',
      changes: [
        { field: 'notes', from: 'b', to: 'c' },
        { field: 'card_required', from: null, to: true },
      ],
    },
    {
      date: '2026-11-25',
      kind: 'changed',
      commit: 'c3',
      changes: [
        { field: 'openai_compatible', from: false, to: true },
        { field: 'free_tier', from: 'old', to: 'new' },
      ],
    },
    {
      date: '2026-11-26',
      kind: 'changed',
      commit: 'c4',
      changes: [
        { field: 'notes', from: 'a', to: 'b' },
      ],
    },
    {
      date: '2026-11-26',
      kind: 'changed',
      commit: 'c5',
      changes: [
        { field: 'notes', from: 'b', to: 'a' },
      ],
    },


  ];

  const actual = collapseSameDay(events);
  assert.deepEqual(actual[0], {
    date: '2026-11-24',
    kind: 'changed',
    fields: ['notes'],
    commit: 'c2',
    text: 'Updated the catch',
    changes: [
      {
        field: 'notes',
        from: 'a',
        to: 'c',
        commit: 'c2',
      },
    ],
  });
  assert.deepEqual(actual[1], events[1]);
  assert.equal(actual.length, 3);
  assert.deepEqual(actual[2], {
    date: '2026-11-25',
    kind: 'changed',
    fields: ['free_tier', 'openai_compatible'],
    commit: 'c3',
    text: 'Updated free tier, OpenAI compatibility',
    changes: [
      {
        field: 'free_tier',
        from: 'old',
        to: 'new',
        commit: 'c3',
      },
      {
        field: 'openai_compatible',
        from: false,
        to: true,
        commit: 'c3',
      },
    ],
  });
  assert.deepEqual(collapseSameDay(null), []);
  assert.deepEqual(collapseSameDay([]), []);

});

// Moved from scripts/build.test.mjs when the website left this repository (#1280). It reads the history of this
// repository, so a shallow clone gets the hint of needsHistory instead of a bare count.
const REPO = join(import.meta.dirname, '..');
test('the git-mined history miner is plausible directly (no build needed)', () => {
  // Same invariants as the CI step scripts/check-history.mjs, exercised from
  // the test suite without waiting for build.mjs to run (and without depending
  // on the idempotency test above having generated history.json).
  const history = mineProviderHistory({ cwd: REPO });
  try {
    assertHistoryPlausible(history);
  } catch (err) {
    err.message = needsHistory(err.message);
    throw err;
  }
});
