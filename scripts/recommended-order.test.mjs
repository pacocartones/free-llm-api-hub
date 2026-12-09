// The "Recommended" order (rules.mjs recommendedCmp): intent group first (text LLM + ongoing free tier + confirmed no
// card), then the flag score, then text LLMs before other modalities, then model quality, then free_type and name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { intentRank, recommendedCmp, recScore, freeTypeRank } from './lib/rules.mjs';
import { comparator } from './lib/sort.mjs';

const ROOT = join(import.meta.dirname, '..');
const providers = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8')).providers;

const base = { category: 'ongoing', free_type: 'renewing-quota', card_required: false, phone_required: null, commercial_ok: null, openai_compatible: true, is_text_llm: true, modalities: ['text'] };

test('intentRank: only a confirmed no-card, ongoing text LLM is in the intent group', () => {
  assert.equal(intentRank(base), 0);
  assert.equal(intentRank({ ...base, card_required: null }), 1, 'an unknown card requirement is not "no card"');
  assert.equal(intentRank({ ...base, card_required: true }), 1);
  assert.equal(intentRank({ ...base, category: 'trial' }), 1);
  assert.equal(intentRank({ ...base, is_text_llm: false }), 1);
  assert.equal(intentRank({}), 1, 'missing fields never throw and never qualify');
});

test('recommendedCmp: the intent group outranks a higher flag score, then score, modality and model tier decide', () => {
  const llm = { ...base, name: 'Llm' };
  const ocr = { ...base, name: 'Ocr', is_text_llm: false, modalities: ['ocr'], free_type: 'perpetual', phone_required: false, commercial_ok: true };
  assert.ok(recScore(ocr) > recScore(llm), 'the specialised API has the higher flag score');
  assert.ok(recommendedCmp(llm, ocr) < 0, 'yet the intent-group LLM comes first');
  // outside the intent group, a text LLM wins a tie on the flag score
  const trialLlm = { ...base, name: 'Zeta', category: 'trial', free_type: 'trial-credit' };
  const trialTts = { ...trialLlm, name: 'Alpha', is_text_llm: false, modalities: ['audio'] };
  assert.equal(recScore(trialLlm), recScore(trialTts));
  assert.ok(recommendedCmp(trialLlm, trialTts) < 0, 'modality tie-break: the text LLM first, despite the name');
  // a tie on everything above: a rated model beats an unrated one, a higher tier beats a lower one
  const rated = { ...base, name: 'Zed', model_tier: 2 }, better = { ...base, name: 'Zzz', model_tier: 3 }, unrated = { ...base, name: 'Aaa', model_tier: null };
  assert.ok(recommendedCmp(rated, unrated) < 0, 'an unrated provider never sorts above a rated one');
  assert.ok(recommendedCmp(better, rated) < 0);
  // total and deterministic: equal rows fall back to the name, and a row equals itself
  assert.ok(recommendedCmp({ ...base, name: 'A' }, { ...base, name: 'B' }) < 0);
  assert.equal(recommendedCmp(llm, llm), 0);
  assert.equal(comparator('recommended', -1, llm, ocr), recommendedCmp(llm, ocr), 'the column comparator delegates and ignores the direction');
});

test('on the dataset: the intent group opens the list and the general-purpose LLMs reach the top 10', () => {
  const order = [...providers].sort(recommendedCmp);
  const firstOutside = order.findIndex((p) => intentRank(p) === 1);
  assert.ok(firstOutside > 0, 'the list opens with the intent group');
  assert.ok(order.slice(firstOutside).every((p) => intentRank(p) === 1), 'no intent-group row after the first row outside it');
  assert.equal(order[0].is_text_llm, true);
  // Only while the data confirms "no card": a flag with no provider sentence is unknown, which takes it out of the intent group.
  for (const slug of ['google-gemini', 'groq']) {
    const i = order.findIndex((p) => p.slug === slug);
    if (i >= 0 && intentRank(order[i]) === 0) assert.ok(i < 10, `${slug} is in the top 10 (got #${i + 1})`);
  }
  assert.ok(order.slice(0, 10).filter((p) => intentRank(p) === 0).length > 0, 'the top 10 holds general-purpose LLMs with no card');
});

// Moved from scripts/build.test.mjs when the website left this repository (#1280).
test('an unconfirmed flag ranks between a confirmed yes and a confirmed no', () => {
  const base = { category: 'ongoing', free_type: 'perpetual' };
  const no = recScore({ ...base, card_required: false });
  const unknown = recScore({ ...base, card_required: null });
  const yes = recScore({ ...base, card_required: true });
  assert.ok(no > unknown && unknown > yes, `expected ${no} > ${unknown} > ${yes}`);
  assert.equal(recScore({ ...base, commercial_ok: 'conditional' }), recScore({ ...base, commercial_ok: null }), 'conditional is neutral in recommended ordering');
});

test('comparator: verified branch sorts by date and keeps missing dates last', () => {
  const rows = [
    { name: 'A', last_verified: '2026-11-01' },
    { name: 'B', last_verified: '2026-12-01' },
    { name: 'C', last_verified: null }
  ];

  const asc = [...rows].sort((x, y) => comparator('verified', 1, x, y));
  const desc = [...rows].sort((x, y) => comparator('verified', -1, x, y));

  assert.deepEqual(asc.map(x => x.name), ['A', 'B', 'C']);
  assert.deepEqual(desc.map(x => x.name), ['B', 'A', 'C']);
});

test('comparator: free_tier branch sorts by free type rank', () => {
  const rows = [
    { name: 'A', free_type: 'trial-credit' },
    { name: 'B', free_type: 'perpetual' },
    { name: 'C', free_type: 'unknown' }
  ];

  const asc = [...rows].sort((x, y) => comparator('free_tier', 1, x, y));
  const desc = [...rows].sort((x, y) => comparator('free_tier', -1, x, y));

  assert.deepEqual(asc.map(x => x.name), ['B', 'A', 'C']);
  assert.deepEqual(desc.map(x => x.name), ['C', 'A', 'B']);

  assert.equal(freeTypeRank({ free_type: 'perpetual' }), 0);
  assert.equal(freeTypeRank({ free_type: 'renewing-quota' }), 1);
  assert.equal(freeTypeRank({ free_type: 'recurring-credit' }), 2);
  assert.equal(freeTypeRank({ free_type: 'trial-credit' }), 3);
  assert.equal(freeTypeRank({ free_type: 'unknown' }), 4);
  assert.equal(freeTypeRank({}), 4);
});

test('comparator: notes branch sorts by requirements and unknown flags', () => {
  const rows = [
    {
      name: 'A',
      card_required: false,
      phone_required: false,
      commercial_ok: true,
      data_policy: { trains_on_prompts: false }
    },
    { name: 'B' },
    {
      name: 'C',
      card_required: true,
      phone_required: false,
      commercial_ok: true,
      data_policy: { trains_on_prompts: false }
    }
  ];

  const asc = [...rows].sort((x, y) => comparator('notes', 1, x, y));
  const desc = [...rows].sort((x, y) => comparator('notes', -1, x, y));

  assert.deepEqual(asc.map(x => x.name), ['A', 'B', 'C']);
  assert.deepEqual(desc.map(x => x.name), ['C', 'B', 'A']);
});

test('comparator: raw-value branch sorts booleans and missing values', () => {
  const rows = [
    { name: 'False', openai_compatible: false },
    { name: 'Missing' },
    { name: 'True', openai_compatible: true }
  ];

  const asc = [...rows].sort((x, y) => comparator('openai_compatible', 1, x, y));

  assert.deepEqual(asc.map(x => x.name), ['False', 'Missing', 'True']);

  assert.equal(
    comparator(
      'openai_compatible',
      1,
      { name: 'Same', openai_compatible: false },
      { name: 'Same', openai_compatible: false }
    ),
    0
  );
});
