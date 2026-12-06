import test from 'node:test';
import assert from 'node:assert/strict';
import { compactNumber, trimAtWord } from './lib/provider-meta-data.mjs';

test('compactNumber formats supported values and rejects invalid input', () => {
  const validCases = [
    [0, '0'],
    [1000, '1,000'],
    [9999, '9,999'],
    [10000, '10K'],
    [14400, '14.4K'],
    [200000, '200K'],
    [1500000, '1.5M'],
    [1234567, '1.2M'],
  ];

  for (const [input, expected] of validCases) {
    assert.equal(compactNumber(input), expected, `compactNumber(${input})`);
  }

  const invalidCases = [-1, 1.5, '100', null];

  for (const input of invalidCases) {
    assert.equal(compactNumber(input), null, `compactNumber(${String(input)})`);
  }
});

test('trimAtWord normalizes whitespace and truncates at the expected boundary', () => {
  assert.equal(trimAtWord('  a   b  '), 'a b');
  assert.equal(trimAtWord(null), '');

  assert.equal(trimAtWord('one two three four', 10), 'one two…');
  assert.equal(trimAtWord('one two, three', 10), 'one two…');
  assert.equal(trimAtWord('abcdefghijklmnop', 10), 'abcdefghi…');

  const textAtMax = '1234567890';
  assert.equal(trimAtWord(textAtMax, 10), textAtMax);

  const longWord = 'a'.repeat(200);
  const trimmedLongWord = trimAtWord(longWord);

  assert.equal(trimmedLongWord.length, 160);
  assert.ok(trimmedLongWord.endsWith('…'));
});
