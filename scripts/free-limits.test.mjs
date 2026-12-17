import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { limitOf, limitNumbers, perModelLimits, LIMIT_METRICS, LIMIT_KEYS } from './lib/free-limits.mjs';
import { LIMIT_UNITS as META_UNITS } from './lib/provider-meta-data.mjs';

const SCHEMA = JSON.parse(readFileSync(new URL('../data/schema.json', import.meta.url), 'utf8'));

test('limitOf returns the number of one metric, or null when it is missing or not a finite number', () => {
  assert.equal(limitOf({ free_limits: { requests_per_day: 100 } }, 'requests_per_day'), 100);
  assert.equal(limitOf({}, 'requests_per_day'), null, 'no free_limits');
  assert.equal(limitOf({ free_limits: null }, 'requests_per_day'), null, 'free_limits is null');
  assert.equal(limitOf({ free_limits: {} }, 'requests_per_month'), null, 'the metric is missing');
  assert.equal(limitOf({ free_limits: { requests_per_day: '100' } }, 'requests_per_day'), null, 'a string is not a number');
  assert.equal(limitOf({ free_limits: { requests_per_day: NaN } }, 'requests_per_day'), null, 'NaN is not finite');
});

test('limitNumbers keeps only the known units that hold an integer of at least 1, in unit order', () => {
  assert.deepEqual(limitNumbers({ requests_per_day: 100, scope: 'x', source: 'https://.' }), { requests_per_day: 100 }, 'other fields are left out');
  assert.deepEqual(limitNumbers({ requests_per_day: 0, requests_per_minute: -1, tokens_per_day: 1.5, tokens_per_month: '10' }), {}, '0, -1, 1.5 and "10" are not kept');
  assert.deepEqual(limitNumbers(null), {}, 'null');
  assert.deepEqual(limitNumbers(undefined), {}, 'undefined');
  const ordered = { tokens_per_month: 30, requests_per_day: 500, requests_per_second: 2 };
  assert.deepEqual(Object.keys(limitNumbers(ordered)), ['requests_per_second', 'requests_per_day', 'tokens_per_month'], 'the unit order, not the input order');
});

test('perModelLimits returns the entries that are objects, or an empty list', () => {
  assert.deepEqual(perModelLimits({}), [], 'no free_limits');
  assert.deepEqual(perModelLimits({ free_limits: {} }), [], 'no per_model');
  assert.deepEqual(perModelLimits({ free_limits: { per_model: 'x' } }), [], 'per_model is not an array');
  assert.deepEqual(perModelLimits(null), [], 'no provider');
  const entries = [{ model: 'a', requests_per_day: 10 }, null, { model: 'b' }, undefined];
  assert.deepEqual(perModelLimits({ free_limits: { per_model: entries } }), [{ model: 'a', requests_per_day: 10 }, { model: 'b' }], 'null entries are dropped');
});

test('LIMIT_METRICS names each metric once, with a non-empty label and heading', () => {
  const keys = LIMIT_METRICS.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length, 'no key is repeated');
  for (const m of LIMIT_METRICS) {
    assert.equal(typeof m.label, 'string'); assert.ok(m.label.trim(), `${m.key}: label`);
    assert.equal(typeof m.head, 'string'); assert.ok(m.head.trim(), `${m.key}: head`);
  }
});

test('schema: free_limits allows every metric LIMIT_METRICS reads, tokens_per_minute included, as an optional positive integer', () => {
  const fl = SCHEMA.$defs.provider.properties.free_limits;
  for (const { key } of LIMIT_METRICS) assert.deepEqual(fl.properties[key], { type: 'integer', minimum: 1 }, key);
  assert.ok(!fl.required.includes('tokens_per_minute'), 'tokens_per_minute is optional');
  const schemaUnits = Object.keys(fl.properties).filter((k) => /^(requests|tokens)_per_/.test(k));
  assert.deepEqual([...LIMIT_METRICS.map((m) => m.key)].sort(), [...schemaUnits].sort(), 'LIMIT_METRICS covers every schema unit');
  assert.deepEqual(LIMIT_KEYS, schemaUnits, 'LIMIT_KEYS lists every schema unit, in schema order');
  assert.deepEqual(META_UNITS.map(([k]) => k), schemaUnits, 'the provider-meta unit list matches the schema, in order');
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv, ['date', 'uri']);
  const validate = ajv.compile({ $defs: SCHEMA.$defs, ...fl });
  const base = { requests_per_day: 100, source: 'https://acme.example/limits', checked: '2026-11-24' };
  assert.ok(validate({ ...base, tokens_per_minute: 6000 }), JSON.stringify(validate.errors));
  assert.ok(!validate({ ...base, tokens_per_minute: 0 }), 'zero is refused');
  assert.ok(!validate({ ...base, tokens_per_minute: 1.5 }), 'a fraction is refused');
});
