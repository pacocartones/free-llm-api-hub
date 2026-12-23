
import test from 'node:test';
import assert from 'node:assert/strict';

import { planMark, anonMark } from './lib/collection-copy.mjs';

test('planMark returns the correct message', () => {
  assert.equal(planMark({ plan_named: true }), 'plan named in the source');

  assert.equal(planMark({ plan_named: false }), 'plan not named in the source');

  assert.equal(planMark({ plan_named: null }), 'plan: not checked yet');

  assert.equal(planMark({}), 'plan: not checked yet');

  assert.equal(planMark(null), 'plan: not checked yet');
});

test('anonMark returns the correct message', () => {
  assert.equal(anonMark(null), '');

  assert.equal(
    anonMark({ quote: 'No key needed', checked: '2026-12-01' }),
    '“No key needed” (read 1 Dec 2026)'
  );

  assert.equal(
    anonMark({
      quote: 'No key needed',
      checked: '2026-12-01',
      note: 'IP limits apply'
    }),
    '“No key needed” (read 1 Dec 2026) — IP limits apply'
  );
});
