import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitOf, limitNumbers, perModelLimits, LIMIT_METRICS } from './lib/free-limits.mjs';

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
