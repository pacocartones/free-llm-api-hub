import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sharedModalities,
  selectComparePairs,
} from './lib/compare-pairs.mjs';

const providers = () => [
  { slug: 'alpha-one', modalities: ['chat'] },
  { slug: 'bravo-two', modalities: ['chat'] },
  { slug: 'charlie-three', modalities: ['chat'] },
  { slug: 'delta-four', modalities: ['chat'] },
];

test('sharedModalities returns shared entries in the first provider’s order', () => {
  const a = { modalities: ['chat', 'embeddings', 'image'] };
  const b = { modalities: ['image', 'chat'] };

  assert.deepEqual(sharedModalities(a, b), ['chat', 'image']);
});

test('sharedModalities returns an empty list when there are no shared modalities', () => {
  assert.deepEqual(
    sharedModalities(
      { modalities: ['chat'] },
      { modalities: ['image'] },
    ),
    [],
  );
});

test('sharedModalities handles missing modality lists', () => {
  assert.deepEqual(sharedModalities({}, { modalities: ['chat'] }), []);
  assert.deepEqual(sharedModalities({ modalities: ['chat'] }, {}), []);
});

test('selectComparePairs returns all six pairs in rank order by default', () => {
  const ranked = providers();

  const result = selectComparePairs(ranked);

  assert.deepEqual(
    result.map(({ path }) => path),
    [
      'alpha-one-vs-bravo-two',
      'alpha-one-vs-charlie-three',
      'alpha-one-vs-delta-four',
      'bravo-two-vs-charlie-three',
      'bravo-two-vs-delta-four',
      'charlie-three-vs-delta-four',
    ],
  );

  for (const pair of result) {
    assert.deepEqual(pair.shared, ['chat']);
  }
});

test('selectComparePairs skips providers with invalid slugs', () => {
  const ranked = [
    { slug: 'alpha-one', modalities: ['chat'] },
    { slug: 'invalid_slug', modalities: ['chat'] },
    { slug: 'charlie-three', modalities: ['chat'] },
  ];

  const result = selectComparePairs(ranked);

  assert.deepEqual(
    result.map(({ path }) => path),
    ['alpha-one-vs-charlie-three'],
  );
});

test('selectComparePairs skips pairs without a shared modality', () => {
  const ranked = [
    { slug: 'alpha-one', modalities: ['chat'] },
    { slug: 'bravo-two', modalities: ['image'] },
    { slug: 'charlie-three', modalities: ['chat'] },
  ];

  const result = selectComparePairs(ranked);

  assert.deepEqual(
    result.map(({ path }) => path),
    ['alpha-one-vs-charlie-three'],
  );
});

test('selectComparePairs respects the overall cap', () => {
  const result = selectComparePairs(providers(), { cap: 2 });

  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map(({ path }) => path),
    [
      'alpha-one-vs-bravo-two',
      'alpha-one-vs-charlie-three',
    ],
  );
});

test('selectComparePairs respects the per-provider cap', () => {
  const result = selectComparePairs(providers(), { perProvider: 1 });

  assert.deepEqual(
    result.map(({ path }) => path),
    [
      'alpha-one-vs-bravo-two',
      'charlie-three-vs-delta-four',
    ],
  );

  const appearances = new Map();

  for (const { a, b } of result) {
    appearances.set(a.slug, (appearances.get(a.slug) || 0) + 1);
    appearances.set(b.slug, (appearances.get(b.slug) || 0) + 1);
  }

  for (const count of appearances.values()) {
    assert.ok(count <= 1, 'a provider must not exceed the per-provider cap');
  }
});
