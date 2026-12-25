import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareDiscovery, freeModelIds } from './lib/discover-comparison.mjs';

test('the live catalogue keeps only unique, sorted free model IDs', () => {
  const data = ['beta/b:free', 'alpha/a:paid', 'alpha/a:free', '~alpha/latest:free', 'beta/b:free', 1]
    .map((id) => ({ id }));
  assert.deepEqual(freeModelIds({ data }), ['alpha/a:free', 'beta/b:free']);
  assert.deepEqual(freeModelIds({}), []);
});

test('comparison reports additions and removals against the snapshot', () => {
  const result = compareDiscovery(['alpha/stays:free', 'beta/new:free'], [], {
    free_model_ids: ['alpha/stays:free', 'retired/old:free'],
    publishers: ['alpha', 'retired'],
  });
  assert.deepEqual(result.newModels, ['beta/new:free']);
  assert.deepEqual(result.goneModels, ['retired/old:free']);
  assert.deepEqual(result.newPublishers, ['beta']);
});

test('known publishers are not shown as research leads', () => {
  const ids = ['acme-labs/a:free', 'google/b:free', 'unlisted/c:free'];
  const result = compareDiscovery(ids, [{ slug: 'acme', name: 'Acme Labs' }], null);
  assert.deepEqual(result.publishers, ['acme-labs', 'google', 'unlisted']);
  assert.deepEqual(result.uncoveredPublishers, ['unlisted']);
});

test('an empty snapshot means all live IDs and publishers are new', () => {
  const ids = ['alpha/a:free'];
  const result = compareDiscovery(ids, [], { free_model_ids: [], publishers: [] });
  assert.deepEqual(result.newModels, ids);
  assert.deepEqual(result.newPublishers, ['alpha']);
  assert.deepEqual(result.goneModels, []);
});

test('a missing snapshot establishes a baseline without changes', () => {
  const result = compareDiscovery(['alpha/a:free'], [], null);
  assert.deepEqual(result.newModels, []);
  assert.deepEqual(result.newPublishers, []);
  assert.deepEqual(result.goneModels, []);
});
