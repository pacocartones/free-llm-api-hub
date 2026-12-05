import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  formatValue, weekSummary, weekTitle, isoWeek, flattenFieldChanges, groupChangesByWeek, changesRss, xmlEsc, reportChangeUrl,
} from './lib/changes.mjs';
import { historyFromRevisions } from './lib/history.mjs';
import { projectApiV1Changes } from './lib/api-v1.mjs';
import { NOT_STATED } from './lib/not-stated.mjs';

test('formatValue renders nulls, booleans, arrays, and scalars consistently', () => {
  assert.equal(formatValue(null), NOT_STATED);
  assert.equal(formatValue(undefined), NOT_STATED);
  assert.equal(formatValue(true), 'yes');
  assert.equal(formatValue(false), 'no');
  assert.equal(formatValue('conditional'), 'conditional');
  assert.equal(formatValue(0), '0');
  assert.equal(formatValue([]), '');
  assert.equal(formatValue(['a', 'b']), 'a, b');
});

test('weekSummary deduplicates labels per provider and preserves order', () => {
  assert.equal(
    weekSummary({
      changes: [
        { name: 'Groq', label: 'rate limits' },
        { name: 'Groq', label: 'free tier' },
      ],
    }),
    'Groq: rate limits, free tier.',
  );

  assert.equal(
    weekSummary({
      changes: [
        { name: 'Groq', label: 'rate limits' },
        { name: 'Groq', label: 'rate limits' },
        { name: 'Mistral', label: 'free tier' },
        { name: 'Mistral', label: 'the catch' },
      ],
    }),
    'Groq: rate limits; Mistral: free tier, the catch.',
  );
});

test('weekTitle uses singular and plural counts across providers and field changes', () => {
  assert.equal(
    weekTitle({
      week: '2026-W47',
      start: '2026-11-16',
      end: '2026-11-22',
      count: 1,
      providers: ['Groq'],
    }),
    '2026-W47 (2026-11-16 to 2026-11-22): 1 field change across 1 provider',
  );

  assert.equal(
    weekTitle({
      week: '2026-W48',
      start: '2026-11-23',
      end: '2026-11-29',
      count: 3,
      providers: ['Groq', 'Mistral'],
    }),
    '2026-W48 (2026-11-23 to 2026-11-29): 3 field changes across 2 providers',
  );
});

// ---------- moved from scripts/build.test.mjs when the website left this repository (#1280) ----------
const ROOT = join(import.meta.dirname, '..');
// fixture histories so the numbers are known by construction, not read off
// the live dataset.
const prov = (slug, extra = {}) => ({
  slug, name: slug.toUpperCase(), category: 'ongoing', free_type: 'perpetual', free_tier: 'x', rate_limits: '10 rpm',
  notes: '', modalities: ['text'], card_required: null, phone_required: null, commercial_ok: null, openai_compatible: null,
  verified: true, last_verified: '2026-01-01', ...extra,
});
const rev = (date, providers) => ({ date, parsed: { providers } });

test('isoWeek follows ISO-8601 at year boundaries', () => {
  assert.deepEqual(isoWeek('2021-01-03'), { key: '2020-W53', year: 2020, week: 53, start: '2020-12-28', end: '2021-01-03' });
  assert.equal(isoWeek('2024-12-30').key, '2025-W01');
  assert.equal(isoWeek('2026-01-01').key, '2026-W01');
  assert.deepEqual(isoWeek('2026-10-08'), { key: '2026-W41', year: 2026, week: 41, start: '2026-10-05', end: '2026-10-11' });
  assert.equal(isoWeek('2026-10-11').key, '2026-W41', 'Sunday closes the ISO week');
  assert.equal(isoWeek('2026-10-12').key, '2026-W42', 'Monday opens the next one');
});

test('history revisions carry field-level from/to values for the change feed', () => {
  const { historyBySlug, monthEnd } = historyFromRevisions([
    rev('2026-06-30', [prov('a'), prov('b')]),
    rev('2026-07-02', [prov('a', { rate_limits: '20 rpm', card_required: false }), prov('b')]),
    rev('2026-07-20', [prov('a', { rate_limits: '20 rpm', card_required: false }), prov('b', { notes: 'phone needed' }), prov('c')]),
  ]);
  assert.deepEqual(historyBySlug.a[1].changes, [
    { field: 'rate_limits', from: '10 rpm', to: '20 rpm' },
    { field: 'card_required', from: null, to: false },
  ]);
  assert.equal(historyBySlug.c[0].kind, 'added');
  assert.deepEqual(Object.keys(monthEnd), ['2026-06', '2026-07']);
  assert.equal(monthEnd['2026-07'].date, '2026-07-20', 'the month-end snapshot is the last revision of the month');
  assert.equal(monthEnd['2026-07'].providers.length, 3);
});

test('conditional commercial history keeps its reason and API v1 drops the projected null-to-null flag before grouping', () => {
  const before = prov('conditional');
  const after = prov('conditional', { commercial_ok: 'conditional', commercial_ok_condition: 'Per-model licence.' });
  const { historyBySlug } = historyFromRevisions([rev('2026-10-01', [before]), rev('2026-10-08', [after])]);
  assert.deepEqual(historyBySlug.conditional[1].changes, [
    { field: 'commercial_ok', from: null, to: 'conditional' },
    { field: 'commercial_ok_condition', from: null, to: 'Per-model licence.' },
  ]);
  const projected = projectApiV1Changes(flattenFieldChanges(historyBySlug, { conditional: 'Conditional' }));
  assert.deepEqual(projected.map(({ field, from, to }) => ({ field, from, to })), [
    { field: 'commercial_ok_condition', from: null, to: 'Per-model licence.' },
  ]);
  const weeks = groupChangesByWeek(projected);
  assert.equal(weeks[0].count, 1);
  assert.equal(weeks[0].changes.length, 1);
});

test('weekly grouping: newest week first, newest change first, 12-week window anchored on the newest change', () => {
  const ev = (date, field, from, to) => ({ date, kind: 'changed', fields: [field], text: 't', changes: [{ field, from, to }] });
  const history = {
    alpha: [{ date: '2026-01-01', kind: 'added', text: 'Added' }, ev('2026-10-05', 'rate_limits', '1', '2'), ev('2026-10-08', 'free_tier', 'a', 'b')],
    beta: [ev('2026-10-08', 'notes', '', 'catch'), ev('2026-09-30', 'card_required', null, true)],
    gamma: [ev('2026-07-13', 'free_tier', 'old', 'new'), ev('2026-07-12', 'free_tier', 'older', 'old')],
  };
  const flat = flattenFieldChanges(history, { alpha: 'Alpha', beta: 'Beta' });
  assert.equal(flat.length, 6, 'added events never enter the field feed');
  assert.deepEqual(flat.slice(0, 3).map((c) => [c.date, c.slug, c.field]), [
    ['2026-10-08', 'alpha', 'free_tier'], ['2026-10-08', 'beta', 'notes'], ['2026-10-05', 'alpha', 'rate_limits'],
  ]);
  assert.equal(flat.find((c) => c.slug === 'gamma').name, 'gamma', 'a provider no longer in the dataset falls back to its slug');

  const weeks = groupChangesByWeek(flat, { weeks: 12 });
  // 2026-W41 (Oct 5-11), 2026-W40 (Sep 28-Oct 4); 2026-W29 (Jul 13) is exactly 12 weeks
  // before W41 and falls outside, as does W28 (Jul 12). Empty weeks are omitted.
  assert.deepEqual(weeks.map((w) => [w.week, w.count]), [['2026-W41', 3], ['2026-W40', 1]]);
  assert.deepEqual(weeks[0].providers, ['Alpha', 'Beta']);
  assert.equal(weeks[0].lastDate, '2026-10-08');
  assert.equal(weeks[1].start, '2026-09-28');
  assert.deepEqual(groupChangesByWeek(flat, { weeks: 13 }).map((w) => w.week), ['2026-W41', '2026-W40', '2026-W29']);
  assert.deepEqual(groupChangesByWeek([], { weeks: 12 }), []);
});

// Minimal XML well-formedness: every tag balanced and properly nested, no
// stray '<', and every '&' starts a known entity or a numeric reference.
const assertWellFormedXml = (xml) => {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(body))) {
    const text = body.slice(last, m.index);
    assert.doesNotMatch(text, /</, `stray '<' before ${m[0]}`);
    assert.doesNotMatch(text, /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/, `bare '&' in "${text.slice(0, 60)}"`);
    if (m[1]) assert.equal(stack.pop(), m[2], `mismatched </${m[2]}>`);
    else if (!m[4]) stack.push(m[2]);
    last = tagRe.lastIndex;
  }
  assert.equal(body.slice(last).trim(), '', 'nothing after the root element');
  assert.deepEqual(stack, [], 'every element is closed');
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(xml, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/, 'no XML-forbidden control characters');
};

test('the weekly RSS is well-formed and escapes provider names and values', () => {
  const nasty = 'Tom & Jerry <script>alert("x")</script> \u0007AI';
  const history = {
    tj: [{ date: '2026-10-08', kind: 'changed', fields: ['free_tier'], text: 't', changes: [{ field: 'free_tier', from: 'a & b', to: '<b>c</b>' }] }],
    ok: [{ date: '2026-09-29', kind: 'changed', fields: ['rate_limits', 'notes'], text: 't', changes: [{ field: 'rate_limits', from: '1', to: '2' }, { field: 'notes', from: '', to: 'x' }] }],
  };
  const weeks = groupChangesByWeek(flattenFieldChanges(history, { tj: nasty, ok: 'OK Labs' }));
  const xml = changesRss(weeks, { site: 'https://example.test' });
  assertWellFormedXml(xml);
  assert.equal((xml.match(/<item>/g) || []).length, 2, 'one item per ISO week');
  assert.doesNotMatch(xml, /<script/);
  assert.match(xml, /Tom &amp; Jerry &lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; AI: free tier\./);
  assert.match(xml, /<guid isPermaLink="false">free-llm-api-hub-changes-2026-W41<\/guid>/);
  assert.match(xml, /<pubDate>Thu, 08 Oct 2026 00:00:00 GMT<\/pubDate>/);
  assert.match(xml, /<title>2026-W40 \(2026-09-28 to 2026-10-04\): 2 field changes across 1 provider<\/title>/);
  assert.ok(xml.indexOf('2026-W41') < xml.indexOf('2026-W40'), 'newest week first');
  assert.equal(xmlEsc(`a'b`), 'a&apos;b');
  assertWellFormedXml(changesRss([], { site: 'https://example.test' }));
});


// The data half only: the provider page that showed (and then dropped) the button left with the website.
test('the "Report a change" URL helper prefills the inaccuracy form and is escaped', () => {
  const repo = 'https://github.com/pacocartones/free-llm-api-hub';
  const url = reportChangeUrl({ slug: 'a-b', name: 'A&B "Labs" / 100% #1' }, repo);
  assert.equal(url, `${repo}/issues/new?template=inaccuracy.yml&provider=a-b&title=%5Boutdated%5D%20A%26B%20%22Labs%22%20%2F%20100%25%20%231`);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('template'), 'inaccuracy.yml');
  assert.equal(parsed.searchParams.get('provider'), 'a-b');
  assert.equal(parsed.searchParams.get('title'), '[outdated] A&B "Labs" / 100% #1');
  // The form's provider input id really is `provider`, so GitHub can prefill it.
  assert.match(readFileSync(join(ROOT, '.github/ISSUE_TEMPLATE/inaccuracy.yml'), 'utf8'), /\n\s+id: provider\n/);
});
