// The monthly "Free LLM API changes" report (lib/monthly-report-data.mjs): the figures are computed from two month-end
// snapshots, the editorial file can only quote them ({{key}}), and a reviewed month gets a feed item.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { changesRss, changesAtom } from './lib/changes.mjs';
import { monthlyReport, reportMonths, fillMonths, monthSummary, monthBrief } from './lib/state.mjs';
import { monthEndDate } from './lib/dates.mjs';
import { monthChanges } from './monthly-issues.mjs';
import {
  monthlyChangesReport, fillTokens, parseReportFile, releasesInMonth, removalReason, reportFeedItem, dayLabel,
} from './lib/monthly-report-data.mjs';

const SITE = 'https://freellmapihub.com';

// ---------- fixtures ----------
const prov = (slug, extra = {}) => ({
  slug, name: slug.toUpperCase(), category: 'ongoing', verified: true, last_verified: '2026-11-10', free_tier: `${slug} free`,
  notes: `${slug} notes`, docs_url: `https://${slug}.example/docs`, card_required: false, phone_required: null, commercial_ok: null,
  openai_compatible: false, modalities: ['text'], models_free: [], ...extra,
});
const BEFORE = { date: '2026-10-20', hash: 'a'.repeat(40), revisions: 3, providers: [
  prov('keep', { commercial_ok: true, phone_required: false, last_verified: '2026-10-01' }),
  prov('gone', { last_verified: '2026-10-05' }),
  prov('flip', { last_verified: '2026-10-09' }),
] };
const AFTER = { date: '2026-11-25', hash: 'b'.repeat(40), revisions: 7, providers: [
  prov('keep', { commercial_ok: null, phone_required: null, field_checks: { commercial_ok: { status: 'source_silent', checked: '2026-11-20', sources: ['https://keep.example/terms'], note: 'Terms say nothing' } } }),
  prov('flip', { verified: false, last_verified: '2026-11-12' }),
  prov('new', { openai_compatible: true, card_required: false, field_checks: { card_required: { status: 'stated', checked: '2026-11-21', sources: ['https://new.example'], quote: 'No card needed.' } }, data_policy: { trains_on_prompts: false, source: 'https://new.example/privacy' }, models_free: ['m1', 'm2'] }),
] };
const NOT_FREE = { entries: [
  { id: 'gone', name: 'Gone', group: 'removed', slug: null, short: 'paid plans only', checked: '2026-11-19', sources: [{ label: 'Pricing', url: 'https://gone.example/pricing' }] },
  { id: 'openai', name: 'OpenAI', group: 'no-free-tier', slug: null, short: 'prepaid', checked: '2026-11-20', sources: [] },
] };
const CHANGES = {
  month: '2026-11', added: [{ slug: 'new', name: 'NEW' }], removed: [{ slug: 'gone', name: 'GONE' }],
  fieldChanges: [{ date: '2026-11-20', slug: 'keep', field: 'commercial_ok' }, { date: '2026-11-20', slug: 'keep', field: 'phone_required' }, { date: '2026-11-21', slug: 'flip', field: 'notes' }],
};
const CHANGELOG = '## [Unreleased]\n\n## [2.14.0] — 2026-11-19\n\n## [2.13.0] — 2026-11-14\n\n## [2.11.0] — 2026-10-13\n';
const model = () => monthlyChangesReport({ month: '2026-11', before: BEFORE, after: AFTER, changes: CHANGES, notFree: NOT_FREE, changelog: CHANGELOG });

describe('figures come from the two snapshots', () => {
  test('counts, adds, removals, dates and flags', () => {
    const r = model();
    const f = r.figures;
    assert.equal(f.providers_before, 3);
    assert.equal(f.providers_after, 3);
    assert.equal(f.verified_after, 2);
    assert.equal(f.added_count, 1);
    assert.equal(f.added_names, 'NEW');
    assert.equal(f.added_openai_compatible, 1);
    assert.equal(f.removed_names, 'GONE');
    assert.equal(f.under_review_names, 'FLIP');
    assert.equal(f.field_changes, 3);
    assert.equal(f.providers_changed, 2);
    assert.equal(f.revisions, 7);
    assert.equal(f.before_hash, 'aaaaaaa');
    assert.equal(f.after_hash, 'bbbbbbb');
    assert.equal(f.data_as_of_day, '25 Nov 2026');
    assert.equal(f.newest_day_before, '9 Oct 2026');
    assert.equal(f.commercial_true_before, 1);
    assert.equal(f.commercial_true_after, 0);
    assert.equal(f.commercial_true_to_unknown, 'KEEP');
    assert.equal(f.data_policy_after, 1);
    assert.equal(f.no_train_after, 1);
    assert.equal(f.field_checks_after, 2);
    assert.equal(f.field_checks_stated_after, 1);
    assert.equal(f.phone_unknown_after, 3);
    assert.equal(f.model_ids_after, 2);
    assert.equal(f.releases, 'v2.13.0 (14 Nov 2026) and v2.14.0 (19 Nov 2026)');
    assert.deepEqual(r.toUnknown.map((x) => `${x.p.slug}:${x.field}`), ['keep:phone_required', 'keep:commercial_ok']);
    assert.deepEqual(r.policyChanged.map((p) => p.slug), ['new']);
  });

  test('helpers: release headings, removal reasons and day labels', () => {
    assert.deepEqual(releasesInMonth(CHANGELOG, '2026-10'), [{ version: 'v2.11.0', date: '2026-10-13' }]);
    assert.deepEqual(releasesInMonth(CHANGELOG, '2026-12'), []);
    assert.equal(removalReason({ slug: 'gone', name: 'GONE' }, NOT_FREE).id, 'gone');
    assert.equal(removalReason({ slug: 'hume-ai', name: 'Hume AI' }, { entries: [{ id: 'hume', name: 'Hume' }] }).id, 'hume');
    assert.equal(removalReason({ slug: 'x', name: 'X' }, NOT_FREE), null);
    assert.equal(dayLabel('2026-12-01'), '1 Dec 2026');
  });
});

describe('the editorial file can only quote the data', () => {
  test('an unknown figure fails instead of printing a guess, and the file needs its front matter', () => {
    assert.throws(() => fillTokens('{{nope}}', model().figures), /unknown figure \{\{nope\}\}/);
    assert.throws(() => parseReportFile('no front matter'), /front matter/);
    assert.throws(() => parseReportFile('---\ntitle: "x"\n---\nbody'), /description/);
  });

  test('where each "commercial use allowed" of the month before went', () => {
    const before = { ...BEFORE, providers: [...BEFORE.providers, prov('eval', { commercial_ok: true }), prov('cond', { commercial_ok: true }), prov('left', { commercial_ok: true })] };
    const after = { ...AFTER, providers: [...AFTER.providers, prov('eval', { commercial_ok: false }), prov('cond', { commercial_ok: 'conditional' })] };
    const changes = { ...CHANGES, removed: [...CHANGES.removed, { slug: 'left', name: 'LEFT' }] };
    const f = monthlyChangesReport({ month: '2026-11', before, after, changes, notFree: NOT_FREE, changelog: CHANGELOG }).figures;
    assert.equal(f.commercial_true_to_unknown, 'KEEP');
    assert.equal(f.commercial_true_to_false, 'EVAL');
    assert.equal(f.commercial_true_to_conditional, 'COND');
    assert.equal(f.commercial_true_removed, 'LEFT');
    assert.deepEqual([f.commercial_true_to_false_count, f.commercial_true_to_conditional_count, f.commercial_true_removed_count], [1, 1, 1]);
  });
});

describe('the feed', () => {
  test('a report is one item, dated the day after its month, between the weeks around it', () => {
    const item = reportFeedItem('2026-11', { title: 'Changes — November 2026', description: 'd' }, SITE);
    assert.deepEqual(item, { title: 'Changes — November 2026', description: 'd', link: `${SITE}/state/2026-11/`, guid: 'free-llm-api-hub-report-2026-11', date: '2026-12-01' });
    const weeks = [
      { week: '2026-W49', start: '2026-11-30', end: '2026-12-06', lastDate: '2026-12-03', count: 1, providers: 1, changes: [{ slug: 'a', name: 'A', field: 'notes', label: 'the catch' }] },
      { week: '2026-W48', start: '2026-11-23', end: '2026-11-29', lastDate: '2026-11-25', count: 1, providers: 1, changes: [{ slug: 'a', name: 'A', field: 'notes', label: 'the catch' }] },
    ];
    const xml = changesRss(weeks, { site: SITE, reports: [item] });
    const titles = [...xml.matchAll(/<item><title>([^<]*)<\/title>/g)].map((m) => m[1]);
    assert.equal(titles.length, 3);
    assert.equal(titles[1], 'Changes — November 2026');
    assert.ok(xml.includes('<guid isPermaLink="false">free-llm-api-hub-report-2026-11</guid>'));
    assert.equal(changesRss(weeks, { site: SITE }).match(/<item>/g).length, 2, 'no report, no extra item');
    // The Atom twin carries the same report entry, in the same place, with a stable tag id.
    const atom = changesAtom(weeks, { site: SITE, reports: [item] });
    const atomTitles = [...atom.matchAll(/<entry>\n {4}<id>[^<]*<\/id>\n {4}<title>([^<]*)<\/title>/g)].map((m) => m[1]);
    assert.equal(atomTitles.length, 3);
    assert.equal(atomTitles[1], 'Changes — November 2026');
    assert.ok(atom.includes('<id>tag:freellmapihub.com,2026:changes:report:2026-11</id>'));
    assert.ok(atom.includes(`<link rel="alternate" type="text/html" href="${SITE}/state/2026-11/"/>`));
    assert.equal(changesAtom(weeks, { site: SITE }).match(/<entry>/g).length, 2, 'no report, no extra entry');
  });
});

// ---------- the monthly state report of lib/state.mjs (moved from scripts/build.test.mjs, #1280) ----------
// In a block of its own: its provider fixture is not the one above.
{
const prov = (slug, extra = {}) => ({
  slug, name: slug.toUpperCase(), category: 'ongoing', free_type: 'perpetual', free_tier: 'x', rate_limits: '10 rpm',
  notes: '', modalities: ['text'], card_required: null, phone_required: null, commercial_ok: null, openai_compatible: null,
  verified: true, last_verified: '2026-01-01', ...extra,
});

test('the monthly state report computes its numbers from the snapshot and history', () => {
  const snapshot = [
    prov('a', { modalities: ['text', 'vision'], last_verified: '2026-07-01' }),
    prov('b', { category: 'trial', modalities: ['image'], last_verified: '2026-07-21' }),
    prov('c', { modalities: ['text', 'embeddings'], last_verified: '2026-06-01', added: '2026-07-15' }),
    prov('d', { verified: false, last_verified: null, category: 'trial', added: '2026-06-30' }),
  ];
  const history = {
    a: [{ date: '2026-07-02', kind: 'changed', fields: ['rate_limits', 'card_required'], text: 't' },
        { date: '2026-07-25', kind: 'changed', fields: ['rate_limits'], text: 't' },
        { date: '2026-08-01', kind: 'changed', fields: ['notes'], text: 't' }],
    b: [{ date: '2026-07-10', kind: 'added', text: 'Added' }],
    c: [{ date: '2026-06-30', kind: 'changed', fields: ['free_tier'], text: 't' }],
    gone: [{ date: '2026-07-03', kind: 'changed', fields: ['notes'], text: 't' }],
  };
  const r = monthlyReport({ month: '2026-07', asOf: monthEndDate('2026-07'), snapshot, historyBySlug: history, addedBySlug: { b: '2026-07-10' } });
  assert.equal(r.asOf, '2026-07-31');
  assert.equal(r.total, 4);
  assert.deepEqual(r.byCategory, { ongoing: 2, trial: 2 });
  assert.deepEqual(Object.fromEntries(r.byModality.map((m) => [m.modality, m.count])),
    { text: 3, vision: 1, image: 1, audio: 0, embeddings: 1, rerank: 0, ocr: 0 });
  assert.equal(r.verified, 3);
  assert.equal(r.verifiedShare, 0.75);
  // ages at 2026-07-31: a 30, b 10, c 60 → sorted [10, 30, 60]
  assert.deepEqual(r.freshness, { dated: 3, oldestDays: 60, medianDays: 30 });
  assert.equal(r.fieldChanges, 4, 'a: 2 + 1 in July, gone: 1; August and June events excluded');
  assert.deepEqual(r.providersChanged, [
    { slug: 'a', name: 'A', fields: ['rate_limits', 'card_required'] },
    { slug: 'gone', name: 'gone', fields: ['notes'] },
  ]);
  assert.deepEqual(r.added, [
    { slug: 'b', name: 'B', added: '2026-07-10' },
    { slug: 'c', name: 'C', added: '2026-07-15' },
  ], 'added comes from the `added` field (current data first), not from history events');

  const months = reportMonths({ '2026-08': { date: '2026-08-14', providers: [] }, '2026-07': { date: '2026-07-20', providers: snapshot } });
  assert.deepEqual(months.map((m) => [m.month, m.asOf]), [['2026-07', '2026-07-31'], ['2026-08', '2026-08-14']],
    'past months are measured at their end; the newest at its last revision');
  assert.equal(monthEndDate('2028-02'), '2028-02-29');
});

test('fillMonths: every month from the first to the last revision; a month without one repeats the month before', () => {
  const may = [{ slug: 'a' }], aug = [{ slug: 'a' }, { slug: 'b' }];
  const m = fillMonths({ '2026-05': { date: '2026-05-20', providers: may }, '2026-08': { date: '2026-08-14', providers: aug } });
  assert.deepEqual(m.map((x) => [x.month, x.carried]), [['2026-05', false], ['2026-06', true], ['2026-07', true], ['2026-08', false]]);
  // Mutant: copy the snapshot of the NEXT revision into a gap, and June would already know provider b.
  assert.equal(m[1].snapshot, may, 'June repeats May, not August');
  assert.equal(m[2].snapshot, may);
  assert.equal(m[1].snapshotDate, '2026-05-20');
  assert.deepEqual(m.map((x) => x.asOf), ['2026-05-31', '2026-06-30', '2026-07-31', '2026-08-14'], 'past months at their end, the newest at its last revision');
  assert.deepEqual(m.map((x) => x.inProgress), [false, false, false, true], 'only the newest month, and only before its end');
  assert.equal(fillMonths({ '2026-08': { date: '2026-08-31', providers: [] } })[0].inProgress, false, 'a revision on the last day closes the month');
  assert.deepEqual(fillMonths({ '2025-11': { date: '2025-11-02', providers: [] }, '2026-02': { date: '2026-02-03', providers: [] } }).map((x) => x.month),
    ['2025-11', '2025-12', '2026-01', '2026-02'], 'across the new year');
  assert.deepEqual(fillMonths({}), []);
  // The newest month is the month of the last revision, never the clock: the same input gives the same output.
  assert.deepEqual(fillMonths({ '2026-05': { date: '2026-05-20', providers: may } }), fillMonths({ '2026-05': { date: '2026-05-20', providers: may } }));
});

test('a carried month reports no change and nothing added, whatever the dates of its snapshot say', () => {
  const snapshot = [{ slug: 'a', name: 'A', verified: true, last_verified: '2026-05-10', added: '2026-06-10' }];
  const history = { a: [{ kind: 'changed', date: '2026-05-12', fields: ['rate_limits'], changes: [{ field: 'rate_limits', from: 'x', to: 'y' }] }] };
  const june = monthlyReport({ month: '2026-06', asOf: monthEndDate('2026-06'), snapshot, historyBySlug: history, addedBySlug: { a: '2026-06-10' }, carried: true });
  assert.equal(june.fieldChanges, 0);
  assert.deepEqual(june.added, [], 'a provider with an added date inside a month that has no revision is not "added in" it');
  assert.equal(june.carried, true);
  const may = monthlyReport({ month: '2026-05', asOf: monthEndDate('2026-05'), snapshot, historyBySlug: history, addedBySlug: { a: '2026-06-10' } });
  assert.equal(may.fieldChanges, 1);
  assert.ok(june.freshness.medianDays > may.freshness.medianDays, 'the age grows: it is measured at the end of the later month');
});

test('the summary of a month is built from the figures of its report: singular, plural, zero, the change in points, and carried', () => {
  const base = { month: '2026-07', carried: false, inProgress: false, fieldChanges: 3, providersChanged: [1, 2], added: [1], verifiedShare: 0.8 };
  const prev = { month: '2026-06', verifiedShare: 0.75 };
  assert.equal(monthSummary(base, prev), 'In July 2026 there were 3 field changes across 2 providers, 1 added, and 80% of the providers were verified (+5 points on June 2026).');
  assert.match(monthSummary({ ...base, fieldChanges: 1, providersChanged: [1] }, prev), /there was 1 field change across 1 provider, /);
  assert.match(monthSummary({ ...base, fieldChanges: 0, providersChanged: [], added: [] }, prev), /there were no field changes, none added, /);
  assert.match(monthSummary({ ...base, verifiedShare: 0.7 }, prev), /\(−5 points on June 2026\)/);
  assert.match(monthSummary({ ...base, verifiedShare: 0.7504 }, prev), /\(no change on June 2026\)/, 'under a tenth of a point is no change');
  assert.match(monthSummary({ ...base, verifiedShare: 0.76 }, prev), /\(\+1 point on June 2026\)/, 'one point is singular');
  assert.doesNotMatch(monthSummary(base, null), /points?|no change/, 'the first month has nothing to compare with');
  assert.match(monthSummary({ ...base, carried: true }, prev), /^No revision of providers\.json was committed in July 2026, so nothing changed/);
  assert.equal(monthBrief({ ...base, carried: true }), 'no changes');
  assert.equal(monthBrief(base), '3 field changes, 1 added');
  assert.equal(monthBrief({ ...base, fieldChanges: 0, added: [] }), 'no field changes');
  assert.equal(monthBrief({ ...base, inProgress: true, asOf: '2026-07-14' }), '3 field changes, 1 added · in progress, data to 14 Jul 2026');
});
}
