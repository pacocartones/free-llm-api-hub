// The monthly "Free LLM API changes" report (lib/monthly-report-data.mjs): the figures are computed from two month-end
// snapshots, the editorial file can only quote them ({{key}}), and a reviewed month gets a feed item.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { changesRss, changesAtom } from './lib/changes.mjs';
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

