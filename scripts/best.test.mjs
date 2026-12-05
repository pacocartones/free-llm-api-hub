// Integrity tests for the editorial ranking (data/best.json).
// The /best page, the README top-20 and /api/v1/best.json all claim every pick
// is a verified provider with editorial copy. These tests pin that invariant
// to the data and to the shared checker in lib/best.mjs (#165).
import { test } from 'node:test';
import { privateTree } from './lib/private-tree.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpFile } from './lib/tmp.mjs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bestPickErrors, assertBestPicks, resolveBestEntries, topEntries } from './lib/best.mjs';
import { datasetAsOf } from './lib/release-stamp.mjs';

// The builds of this file run in a private copy of the tree (see lib/private-tree.mjs): `node --test` runs the test
// files in parallel and two builds on the same tree race on dist/dataset/.
const ROOT = privateTree(join(dirname(fileURLToPath(import.meta.url)), '..'));
const DATA = join(ROOT, 'data/providers.json');

test('every editorial /best pick is verified and carries why + tag', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const best = JSON.parse(readFileSync(join(ROOT, 'data/best.json'), 'utf8'));
  assert.deepEqual(bestPickErrors(best, data.providers), []);
  const bySlug = new Map(data.providers.map((x) => [x.slug, x]));
  for (const e of best.entries) {
    const p = bySlug.get(e.slug);
    assert.equal(p.verified, true, `${e.slug}: editorial pick must be verified`);
    assert.ok(typeof e.why === 'string' && e.why.trim().length > 0, `${e.slug}: missing why`);
    assert.ok(typeof e.tag === 'string' && e.tag.trim().length > 0, `${e.slug}: missing tag`);
  }
});

test('assertBestPicks rejects an unverified, copy-empty, unknown or duplicate pick', () => {
  const providers = [
    { slug: 'alpha', name: 'Alpha', verified: true },
    { slug: 'beta', name: 'Beta', verified: false },
  ];
  const ok = { entries: [{ slug: 'alpha', why: 'solid free tier', tag: "Editor's pick" }] };
  assert.deepEqual(bestPickErrors(ok, providers), []);
  assert.equal(resolveBestEntries(ok, providers)[0].p.slug, 'alpha');

  const unverified = { entries: [{ slug: 'beta', why: 'looks fine', tag: 'Sleeper' }] };
  assert.match(bestPickErrors(unverified, providers)[0], /not verified/);
  assert.throws(() => assertBestPicks(unverified, providers), /not verified/);

  const noWhy = { entries: [{ slug: 'alpha', why: '   ', tag: "Editor's pick" }] };
  assert.match(bestPickErrors(noWhy, providers)[0], /"why"/);

  const noTag = { entries: [{ slug: 'alpha', why: 'solid free tier', tag: '' }] };
  assert.match(bestPickErrors(noTag, providers)[0], /"tag"/);

  const unknown = { entries: [{ slug: 'ghost', why: 'nope', tag: 'Nope' }] };
  assert.match(bestPickErrors(unknown, providers)[0], /unknown slug: ghost/);

  const dup = { entries: [
    { slug: 'alpha', why: 'one', tag: 'A' },
    { slug: 'alpha', why: 'two', tag: 'B' },
  ] };
  assert.match(bestPickErrors(dup, providers)[0], /more than once/);

  assert.match(bestPickErrors({ entries: [] }, providers)[0], /non-empty entries array/);
});

test('the validator and check-best consume the shared best-pick checker', () => {
  const validate = readFileSync(join(ROOT, 'scripts/validate.mjs'), 'utf8');
  assert.match(validate, /from '\.\/lib\/best\.mjs'/, 'validate.mjs must import lib/best.mjs');
  assert.match(validate, /bestPickErrors/, 'validate.mjs must run bestPickErrors on the real dataset');
  const check = readFileSync(join(ROOT, 'scripts/check-best.mjs'), 'utf8');
  assert.match(check, /from '\.\/lib\/best\.mjs'/, 'check-best.mjs must import lib/best.mjs');
  assert.match(check, /assertBestPicks/, 'check-best.mjs must call assertBestPicks');
});

test('/api/v1/best.json does not expose an unverified pick', () => {
  const p = join(ROOT, 'dist/dataset/api/v1/best.json');
  if (!existsSync(p)) {
    execFileSync(process.execPath, ['scripts/dataset.mjs', '--allow-shallow'], { cwd: ROOT, stdio: 'pipe' });
  }
  const payload = JSON.parse(readFileSync(p, 'utf8'));
  assert.ok(payload.picks.length > 0, 'best.json should list picks');
  for (const pick of payload.picks) {
    assert.equal(pick.verified, true, `${pick.slug}: /api/v1/best.json must not expose an unverified pick`);
  }
});

// ---------- the FLLMAPIHUB score (lib/score.mjs) ----------
// These pin properties of the method, never a position: a re-verification must not turn CI red
// because a provider moved one place.
import {
  SCORE_WEIGHTS, EDITORIAL_WEIGHT, EDITORIAL_DEFAULT, MATH_INPUTS, TOP_SIZE,
  MIN_CONFIRMED, EDITORIAL_CAP_BASE, EDITORIAL_NOTE_THRESHOLD, STABILITY_MIN_DAYS, STABILITY_MIN_SAMPLES, editorialCap,
  scoreProvider, rankProviders, topProviders, editorialRating, stabilityFromProbe, inputFractions, editorialErrors, isEligible,
} from './lib/score.mjs';

const scoreData = () => JSON.parse(readFileSync(DATA, 'utf8'));
const editorialData = () => JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8'));
const probeData = () => JSON.parse(readFileSync(join(ROOT, 'data/probe-report.json'), 'utf8'));
const NOW = new Date('2026-10-08T12:00:00Z');
// Checks on the real dataset use the dataset's own date: re-verification moves last_verified past the fixed NOW above,
// and a verification date in the future is (correctly) not fresh.
// The build ranks at the dataset's reference day (lib/release-stamp.mjs), never older than its newest verification.
const DATA_NOW = () => new Date(`${datasetAsOf(scoreData())}T12:00:00Z`);
// A provider with five of the six inputs confirmed (everything but stability), so it clears the minimum.
const confirmed5 = (over = {}) => blank({ model_tier: 2, card_required: false, phone_required: false, commercial_ok: true, openai_compatible: true, free_limits: { requests_per_day: 100, source: 'https://x.example/', checked: '2026-10-08' }, ...over });
const blank = (over = {}) => ({ slug: 'acme', name: 'Acme', verified: true, last_verified: '2026-10-08', is_text_llm: true, card_required: null, phone_required: null, commercial_ok: null, openai_compatible: null, model_tier: null, ...over });

test('score weights: the six mathematical inputs and the editorial share add up to 100', () => {
  assert.deepEqual(MATH_INPUTS, ['quality', 'limits', 'friction', 'commercial', 'openai', 'stability']);
  assert.equal(Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0), 70);
  assert.equal(EDITORIAL_WEIGHT, 30);
  assert.equal(Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0) + EDITORIAL_WEIGHT, 100);
  assert.equal(TOP_SIZE, 10);
});

test('every score stays inside 0..100 and no part exceeds its weight', () => {
  const ed = editorialData();
  for (const r of rankProviders(scoreData().providers, { editorial: ed, probeReport: probeData(), now: NOW })) {
    assert.ok(r.total >= 0 && r.total <= 100, `${r.slug}: ${r.total}`);
    for (const k of MATH_INPUTS) assert.ok(r.parts[k] >= 0 && r.parts[k] <= SCORE_WEIGHTS[k], `${r.slug}.${k}`);
    assert.ok(r.confirmed >= 0 && r.confirmed <= r.of);
  }
  const top = scoreProvider(blank({ model_tier: 4, card_required: false, phone_required: false, commercial_ok: true, openai_compatible: true, free_limits: { requests_per_day: 10000, tokens_per_day: 10000000, source: 'https://x.example/', checked: '2026-10-08' } }), { editorial: { ratings: { acme: { score: 30 } } }, stability: 1 });
  assert.equal(top.total, 100, 'the best possible provider scores exactly 100');
});

test('money adds nothing: a paid field on a record leaves every score identical', () => {
  const ed = editorialData();
  const base = scoreData().providers;
  const run = (paid) => rankProviders(base.map((p) => ({ ...p, paid })), { editorial: ed, probeReport: probeData(), now: NOW }).map((r) => [r.slug, r.total, r.math]);
  assert.deepEqual(run(true), run(false));
  assert.deepEqual(run(undefined), run(false));
  const one = blank();
  assert.equal(scoreProvider({ ...one, paid: true }).total, scoreProvider({ ...one, paid: false }).total);
});

test('deterministic: the same data gives the same order, whatever order it arrives in', () => {
  const ed = editorialData();
  const base = scoreData().providers;
  const order = (list) => rankProviders(list, { editorial: ed, probeReport: probeData(), now: NOW }).map((r) => r.slug);
  assert.deepEqual(order([...base].reverse()), order(base));
  assert.deepEqual(order([...base.slice(20), ...base.slice(0, 20)]), order(base));
  // ties break by the mathematical score, then by name
  const tied = [confirmed5({ slug: 'b', name: 'Beta' }), confirmed5({ slug: 'a', name: 'Alpha' })];
  assert.deepEqual(rankProviders(tied, { now: NOW }).map((r) => r.slug), ['a', 'b']);
});

test('a provider with no editorial rating gets exactly 15; the shipped file is valid whatever it rates', () => {
  assert.equal(EDITORIAL_DEFAULT, 15);
  assert.equal(editorialRating({ ratings: {} }, 'nobody'), 15);
  assert.equal(editorialRating(null, 'nobody'), 15);
  assert.equal(editorialRating({ ratings: { a: { score: 'x' } } }, 'a'), 15, 'a malformed rating falls back to the default');
  assert.equal(editorialRating({ ratings: { a: { score: 31 } } }, 'a'), 15, 'out of range falls back too');
  assert.equal(editorialRating({ ratings: { a: { score: 22 } } }, 'a'), 22);
  // the rule, on a synthetic file: an absent provider scores the default, ratings from 0 to 30 are valid, others are rejected
  const providers = [blank({ slug: 'rated', name: 'Rated' }), blank({ slug: 'absent', name: 'Absent' })];
  const file = (ratings) => ({ default: 15, ratings });
  assert.equal(scoreProvider(providers[1], { editorial: file({ rated: { score: 30, note: 'x' } }) }).editorial, 15, 'absent from the file: exactly 15');
  for (const ok of [0, 9.5, 15, 20, 30]) assert.deepEqual(editorialErrors(file({ rated: { score: ok, note: 'Documented.' } }), providers), [], `${ok} is a valid rating`);
  for (const bad of [-1, 30.5, NaN, '15', null]) assert.ok(editorialErrors(file({ rated: { score: bad, note: 'x' } }), providers).length > 0, `${bad} is rejected`);
  assert.ok(editorialErrors(file({ ghost: { score: 15 } }), providers).length > 0, 'a rating for an unknown provider is an error');
  assert.ok(editorialErrors({ default: 14, ratings: {} }, providers).length > 0, 'the default cannot drift from the constant');
  assert.ok(editorialErrors({ default: 15, ratings: [] }, providers).length > 0, 'an array is not a ratings object');
  assert.ok(editorialErrors({ default: 15, ratings: [{ score: 15 }] }, providers).length > 0);
  // the shipped file: valid against the real providers, without pinning any particular rating
  const ed = editorialData();
  assert.equal(ed.default, 15);
  assert.deepEqual(editorialErrors(ed, scoreData().providers), []);
});

test('missing data scores zero, or neutral for the two yes/no requirements, and lowers the confidence', () => {
  const empty = scoreProvider(blank(), { now: NOW });
  assert.equal(empty.parts.quality, 0);
  assert.equal(empty.parts.limits, 0);
  assert.equal(empty.parts.openai, 0);
  assert.equal(empty.parts.stability, 0);
  assert.equal(empty.parts.friction, SCORE_WEIGHTS.friction / 2, 'unknown friction is neither rewarded nor punished');
  assert.equal(empty.parts.commercial, SCORE_WEIGHTS.commercial / 2);
  assert.equal(empty.confirmed, 0);
  const full = scoreProvider(blank({ model_tier: 2, card_required: true, phone_required: false, commercial_ok: false, openai_compatible: true }));
  assert.equal(full.confirmed, 4, 'quality, friction, commercial and openai are confirmed; limits and stability are not');
  assert.equal(inputFractions(blank({ model_tier: 0 })).quality.known, true, 'tier 0 is sourced, unlike null');
  assert.equal(scoreProvider(blank({ model_tier: 0 })).parts.quality, 0);
  // friction is confirmed as soon as one of its two parts is known (the Owner's reading); none known is not stated
  const half = scoreProvider(blank({ card_required: false }));
  assert.equal(half.confirmed, 1, 'one known flag already informs: friction is confirmed');
  assert.ok(half.parts.friction > 0, 'and it scores');
  assert.equal(scoreProvider(blank({ phone_required: true })).confirmed, 1);
  assert.ok(scoreProvider(blank({ phone_required: true })).parts.friction > 0, 'even a confirmed requirement keeps part of the points');
  assert.equal(scoreProvider(blank({ card_required: false, phone_required: true })).confirmed, 1, 'two known flags are still one input');
  assert.equal(scoreProvider(blank({ card_required: null, phone_required: null })).confirmed, 0, 'neither known: not stated');
  // a confirmed requirement subtracts what a confirmed absence adds
  const yes = scoreProvider(blank({ card_required: true })).parts.friction;
  const no = scoreProvider(blank({ card_required: false })).parts.friction;
  assert.ok(no > empty.parts.friction && empty.parts.friction > yes);
  assert.ok(Math.abs((no - empty.parts.friction) - (empty.parts.friction - yes)) < 1e-9, 'symmetric around unknown');
});

test('conditional commercial use scores exactly like unknown and is not stated', () => {
  const unknown = scoreProvider(blank({ commercial_ok: null }));
  const conditional = scoreProvider(blank({ commercial_ok: 'conditional', commercial_ok_condition: 'Per-model licence.' }));
  assert.equal(conditional.parts.commercial, unknown.parts.commercial);
  assert.equal(conditional.confirmed, unknown.confirmed);
  assert.equal(inputFractions(blank({ commercial_ok: 'conditional' })).commercial.known, false);
});

test('limits: only published allowances count, per-minute speed is not converted', () => {
  const lim = (fl) => scoreProvider(blank({ free_limits: { ...fl, source: 'https://x.example/', checked: '2026-10-08' } })).parts.limits;
  assert.equal(lim({ requests_per_minute: 300 }), 0, 'a per-minute speed is not an allowance');
  assert.ok(lim({ requests_per_day: 1000 }) > lim({ requests_per_day: 50 }));
  assert.equal(lim({ requests_per_day: 10 }), 0);
  assert.equal(lim({ requests_per_day: 10000 }), SCORE_WEIGHTS.limits);
  assert.equal(lim({ requests_per_day: 100000 }), SCORE_WEIGHTS.limits, 'clamped at the ceiling');
  assert.ok(Math.abs(lim({ requests_per_month: 3000 }) - lim({ requests_per_day: 100 })) < 1e-9, 'a monthly figure counts as its daily share');
  assert.equal(scoreProvider(blank({ free_limits: null })).parts.limits, 0);
});

test('eligibility: verified, within the freshness SLA, and for the top 10 a text LLM', () => {
  assert.equal(isEligible(blank(), NOW), true);
  assert.equal(isEligible(blank({ verified: false, last_verified: null }), NOW), false);
  assert.equal(isEligible(blank({ last_verified: '2026-06-01' }), NOW), false, 'past 90 days');
  assert.equal(isEligible(blank({ last_verified: '2026-07-20' }), NOW), true, 'inside 90 days');
  assert.equal(isEligible(blank({ last_verified: '2026-10-09' }), NOW), false, 'a verification date in the future is not fresh');
  assert.equal(isEligible(blank({ last_verified: '2026-10-08' }), NOW), true, 'today is');
  const list = [confirmed5({ slug: 'llm', name: 'Llm' }), confirmed5({ slug: 'ocr', name: 'Ocr', is_text_llm: false, model_tier: 4 }), confirmed5({ slug: 'old', name: 'Old', last_verified: '2026-01-01' })];
  assert.deepEqual(topProviders(list, { now: NOW }).map((r) => r.slug), ['llm']);
  assert.deepEqual(rankProviders(list, { now: NOW }).map((r) => r.slug).sort(), ['llm', 'ocr'], 'the full ranking keeps non-LLM providers');
  const many = Array.from({ length: 14 }, (_, i) => confirmed5({ slug: `p${i}`, name: `P${String(i).padStart(2, '0')}` }));
  assert.equal(topProviders(many, { now: NOW }).length, 10, 'the top holds at most ten');
  const real = topProviders(scoreData().providers, { editorial: editorialData(), probeReport: probeData(), now: DATA_NOW() });
  assert.ok(real.length > 0 && real.every((r) => r.provider.is_text_llm === true && r.provider.verified === true));
});

test('stability is null until a real series of probes exists; a single probe report never counts', () => {
  const single = { probed_at: '2026-10-07', results: [{ slug: 'acme', status: 'live' }] };
  assert.equal(stabilityFromProbe(single, 'acme', NOW), null, 'one fresh live probe is not a 30-day series');
  assert.equal(stabilityFromProbe(probeData(), 'acme', NOW), null);
  for (const p of scoreData().providers) assert.equal(stabilityFromProbe(probeData(), p.slug, NOW), null, `${p.slug}: unmeasured today`);
  assert.equal(stabilityFromProbe(null, 'acme', NOW), null);
  assert.equal(stabilityFromProbe({}, 'acme', NOW), null);
  const day = (n) => new Date(NOW.getTime() - n * 86400000).toISOString().slice(0, 10);
  const series = (days, status = 'live') => ({ history: days.map((n) => ({ date: day(n), slug: 'acme', status })) });
  const daily = Array.from({ length: 31 }, (_, i) => i);
  assert.equal(stabilityFromProbe(series(daily), 'acme', NOW), 1, 'a daily series of 31 days, all live');
  assert.equal(stabilityFromProbe(series(daily, 'auth-ok'), 'acme', NOW), 0.5);
  assert.equal(stabilityFromProbe(series(daily, 'error'), 'acme', NOW), 0);
  assert.equal(stabilityFromProbe(series(daily.slice(0, STABILITY_MIN_SAMPLES - 1)), 'acme', NOW), null, 'too few samples');
  assert.equal(stabilityFromProbe(series(Array.from({ length: 20 }, (_, i) => i)), 'acme', NOW), null, 'twenty days do not span thirty');
  assert.equal(stabilityFromProbe(series(daily, 'skipped-no-key'), 'acme', NOW), null, 'probes without a key are not samples');
  assert.equal(stabilityFromProbe(series(daily), 'other', NOW), null);
  assert.equal(STABILITY_MIN_DAYS, 30);
});

test('the minimum: a provider enters the ranking and the top only with at least 4 of the 6 inputs confirmed, and the top is not padded', () => {
  assert.equal(MIN_CONFIRMED, 4);
  const three = confirmed5({ slug: 'three', name: 'Three', model_tier: null, commercial_ok: null }); // friction, openai, nothing else
  assert.equal(scoreProvider(three).confirmed, 3, 'limits, friction and openai');
  const four = confirmed5({ slug: 'four', name: 'Four', model_tier: null });
  assert.equal(scoreProvider(four).confirmed, 4);
  const list = [three, four, confirmed5()];
  assert.deepEqual(rankProviders(list, { now: NOW }).map((r) => r.slug).sort(), ['acme', 'four']);
  assert.deepEqual(topProviders(list, { now: NOW }).map((r) => r.slug).sort(), ['acme', 'four'], 'the top has two entries, not ten');
  assert.deepEqual(rankProviders(list, { now: NOW, minConfirmed: 0 }).map((r) => r.slug).sort(), ['acme', 'four', 'three'], 'review mode lists everyone eligible');
  const real = topProviders(scoreData().providers, { editorial: editorialData(), probeReport: probeData(), now: DATA_NOW() });
  assert.ok(real.length <= 10 && real.every((r) => r.confirmed >= MIN_CONFIRMED));
  assert.ok(real.length < 10, 'today fewer than ten text-LLM providers have their quality confirmed, and the top says so by being shorter');
});

test('the editorial cap: |rating - 15| <= 15 * confirmed / 6, enforced by clipping', () => {
  assert.equal(EDITORIAL_CAP_BASE, 15);
  assert.equal(editorialCap(6), 15);
  assert.equal(editorialCap(5), 12.5);
  assert.equal(editorialCap(4), 10);
  assert.equal(editorialCap(0), 0);
  assert.equal(editorialCap(9), 15, 'never above the base');
  const ed = (score) => ({ ratings: { acme: { score, note: 'x' } } });
  const five = confirmed5(); // 5 confirmed: cap 12.5
  assert.equal(scoreProvider(five, { editorial: ed(30) }).editorial, 27.5, 'a 30 is clipped to 15 + 12.5');
  assert.equal(scoreProvider(five, { editorial: ed(30) }).editorialClipped, true);
  assert.equal(scoreProvider(five, { editorial: ed(0) }).editorial, 2.5, 'and a 0 to 15 - 12.5');
  assert.equal(scoreProvider(five, { editorial: ed(25) }).editorial, 25, 'inside the cap it is untouched');
  assert.equal(scoreProvider(five, { editorial: ed(25) }).editorialClipped, false);
  const four = confirmed5({ model_tier: null });
  assert.equal(scoreProvider(four, { editorial: ed(30) }).editorial, 25, 'four confirmed: cap 10');
  const none = blank();
  assert.equal(scoreProvider(none, { editorial: ed(30) }).editorial, 15, 'nothing confirmed: the editorial part cannot move at all');
  // for every real provider the deviation never exceeds the cap, whatever the file says
  const wild = { ratings: Object.fromEntries(scoreData().providers.map((p, i) => [p.slug, { score: i % 2 ? 30 : 0, note: 'x' }])) };
  for (const r of rankProviders(scoreData().providers, { editorial: wild, probeReport: probeData(), now: NOW, minConfirmed: 0 })) {
    assert.ok(Math.abs(r.editorial - 15) <= editorialCap(r.confirmed) + 1e-9, `${r.slug}: ${r.editorial}`);
  }
});

test('a rating more than 5 points from the default needs a public note', () => {
  assert.equal(EDITORIAL_NOTE_THRESHOLD, 5);
  const providers = scoreData().providers;
  const slug = providers[0].slug;
  const file = (rating) => ({ default: 15, ratings: { [slug]: rating } });
  assert.deepEqual(editorialErrors(file({ score: 20, note: '' }), providers), [], 'exactly 5 away needs no note');
  assert.deepEqual(editorialErrors(file({ score: 10 }), providers), []);
  assert.equal(editorialErrors(file({ score: 21, note: '' }), providers).length, 1, 'more than 5 away with no note');
  assert.equal(editorialErrors(file({ score: 21 }), providers).length, 1);
  assert.equal(editorialErrors(file({ score: 9, note: '   ' }), providers).length, 1, 'a blank note is no note');
  assert.deepEqual(editorialErrors(file({ score: 21, note: 'Documented reason.' }), providers), []);
  assert.deepEqual(editorialErrors(editorialData(), providers), [], 'the shipped file starts at 15 for everyone');
});

test('a tier near a threshold is flagged and never penalised', () => {
  const near = confirmed5({ model_tier: 4, model_tier_source: { model: 'm', arena_model: 'm', match: 'exact', rating: 1452, ci: [1445, 1460], boundary: true, votes: 2000, snapshot: '2026-10-02', url: 'https://x.example/' } });
  const far = confirmed5({ model_tier: 4, model_tier_source: { ...near.model_tier_source, boundary: undefined } });
  assert.equal(scoreProvider(near).boundary, true);
  assert.equal(scoreProvider(far).boundary, false);
  assert.equal(scoreProvider(near).total, scoreProvider(far).total, 'the flag changes nothing in the score');
});

// ---------- the editorial part is declared neutral only while it is ----------
test('the methodology says the editorial part is neutral exactly while every rating is the default', () => {
  const { providers } = scoreData();
  const ed = JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8'));
  const neutral = providers.every((p) => editorialRating(ed, p.slug) === EDITORIAL_DEFAULT);
  const doc = readFileSync(join(ROOT, 'docs/methodology.md'), 'utf8');
  assert.equal(/The editorial part is neutral today/.test(doc), neutral, 'the document states it exactly while it is true');
});

// ---------- /api/v1/score.json and its JSON Schema (contract v1) ----------
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const scoreApi = () => {
  execFileSync(process.execPath, ['scripts/dataset.mjs', '--allow-shallow'], { cwd: ROOT, stdio: 'pipe' });
  return JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/score.json'), 'utf8'));
};
const scoreSchema = () => JSON.parse(readFileSync(join(ROOT, 'data/score.schema.json'), 'utf8'));
const compileScoreSchema = () => {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  return ajv.compile(scoreSchema());
};

test('score.json carries the same numbers as best.json for every pick, and lists no pick best.json does not', () => {
  const score = scoreApi();
  const best = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/best.json'), 'utf8'));
  const bySlug = new Map(score.providers.map((p) => [p.slug, p]));
  for (const pick of best.picks) {
    const p = bySlug.get(pick.slug);
    assert.ok(p, `${pick.slug} is in score.json`);
    for (const k of ['score', 'math', 'editorial', 'confirmed', 'of']) assert.equal(p[k], pick[k], `${pick.slug}: ${k} matches best.json`);
    assert.deepEqual(p.parts, pick.parts, `${pick.slug}: parts match best.json`);
    assert.equal(p.top_rank, pick.rank, `${pick.slug}: top_rank is its rank in best.json`);
    assert.equal(p.in_top, true);
  }
  assert.equal(score.providers.filter((p) => p.in_top).length, best.picks.length, 'exactly the picks of best.json are in the top');
});

test('score.json validates against its schema, and a deliberately broken copy fails', () => {
  const score = scoreApi();
  const validate = compileScoreSchema();
  assert.equal(validate(score), true, JSON.stringify(validate.errors));
  const broken = (mutate) => { const c = structuredClone(score); mutate(c); return validate(c); };
  assert.equal(broken((c) => { delete c.providers[0].score; }), false, 'a provider without its score fails');
  assert.equal(broken((c) => { delete c.providers[0].parts; }), false, 'a provider without its parts fails');
  assert.equal(broken((c) => { c.providers[0].top_rank = 0; }), false, 'a top_rank of 0 fails');
  assert.equal(broken((c) => { c.providers[0].in_top = 'yes'; }), false, 'a non-boolean in_top fails');
  assert.equal(broken((c) => { c.dataset = 'other'; }), false, 'another dataset name fails');
  assert.equal(broken((c) => { delete c.weights.editorial; }), false, 'weights without the editorial part fail');
  assert.equal(broken((c) => { c.providers[0].added_in_a_later_minor = 1; }), true, 'a field added within v1 does not break a v1 reader');
});

test('score.json lists every eligible provider, best first, and its schema is published at the stable URL', () => {
  const score = scoreApi();
  const data = scoreData();
  const eligible = rankProviders(data.providers, { editorial: JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8')), probeReport: probeData(), now: DATA_NOW(), minConfirmed: 0 });
  assert.equal(score.count, score.providers.length);
  assert.equal(score.count, eligible.length, 'every eligible provider is listed');
  assert.deepEqual(score.providers.map((p) => p.slug), eligible.map((r) => r.slug), 'the order is the ranking order');
  for (let i = 1; i < score.providers.length; i += 1) assert.ok(score.providers[i - 1].score >= score.providers[i].score, 'best score first');
  assert.equal(score.schema, scoreSchema().$id, 'the file names its schema');
  assert.equal(score.schema, 'https://freellmapihub.com/api/v1/score.schema.json');
  assert.equal(readFileSync(join(ROOT, 'dist/dataset/api/v1/score.schema.json'), 'utf8'), readFileSync(join(ROOT, 'data/score.schema.json'), 'utf8'), 'the published schema is the source file');
  const index = JSON.parse(readFileSync(join(ROOT, 'dist/dataset/api/v1/index.json'), 'utf8'));
  assert.equal(index.endpoints.score, 'v1/score.json');
  assert.equal(index.endpoints['score-schema'], 'v1/score.schema.json');
  assert.equal(score.editorial_neutral, data.providers.every((p) => editorialRating(JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8')), p.slug) === EDITORIAL_DEFAULT));
});

test('every field of the score schema is mentioned in docs/api.md', () => {
  const names = new Set();
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (k === 'properties' && v && typeof v === 'object') Object.keys(v).forEach((n) => names.add(n));
        walk(v);
      }
    }
  };
  walk(scoreSchema());
  assert.ok(names.size > 20, 'the walk found the fields');
  const doc = readFileSync(join(ROOT, 'docs/api.md'), 'utf8');
  const missing = [...names].filter((n) => !doc.includes('`' + n + '`'));
  assert.deepEqual(missing, [], 'fields of the schema missing in docs/api.md');
});

// Moved from scripts/build.test.mjs when the website left this repository (#1280): the API file is now read from
// dist/dataset/, which scripts/dataset.mjs writes.
const topOfData = () => {
  const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  return topEntries(data.providers, {
    editorial: JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8')),
    probeReport: JSON.parse(readFileSync(join(ROOT, 'data/probe-report.json'), 'utf8')),
    now: new Date(datasetAsOf(data) + 'T12:00:00Z'),
  });
};

test('/api/v1/best.json exposes the score top with its parts and full profiles', () => {
  const p = join(ROOT, 'dist/dataset/api/v1/best.json');
  execFileSync(process.execPath, ['scripts/dataset.mjs', '--allow-shallow'], { cwd: ROOT, stdio: 'pipe' });
  const payload = JSON.parse(readFileSync(p, 'utf8'));
  const top = topOfData();
  assert.equal(payload.count, top.length, 'best.json carries the top count');
  assert.equal(payload.picks.length, top.length);
  payload.picks.forEach((pick, i) => {
    assert.equal(pick.rank, i + 1, `pick ${i} rank`);
    assert.equal(pick.slug, top[i].p.slug, `pick ${i} slug`);
    assert.equal(pick.podium, i < 3, `pick ${i} podium`);
    assert.equal(pick.score, Math.round(top[i].total * 10) / 10, `pick ${i} score`);
    assert.ok(pick.parts && pick.of === 6, `${pick.slug}: pick carries the parts of its score`);
    assert.ok(pick.name && pick.free_tier && pick.docs_url, `${pick.slug}: pick carries its full profile`);
  });
});
