// The dataset-diff section of the drift gate's summary (lib/dataset-diff.mjs): providers changed in providers.json, files
// of providers.json and /api/v1/* a fresh build changes, and score moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiFileChanges, changedFields, datasetDiffLines, providerChanges, scoreMoves } from './lib/dataset-diff.mjs';

test('changedFields lists the fields that differ, sorted, including added and removed ones', () => {
  assert.deepEqual(changedFields({ a: 1, b: { x: 1 }, c: 3 }, { a: 1, b: { x: 2 }, d: 4 }), ['b', 'c', 'd']);
  assert.deepEqual(changedFields({ a: [1] }, { a: [1] }), []);
  assert.deepEqual(changedFields(undefined, { a: 1 }), ['a']);
});

test('providerChanges: added, removed and changed providers by slug', () => {
  const before = [{ slug: 'b', name: 'B', free: true }, { slug: 'a', name: 'A' }, { slug: 'gone', name: 'G' }];
  const after = [{ slug: 'a', name: 'A' }, { slug: 'b', name: 'B', free: false, notes: 'x' }, { slug: 'new', name: 'N' }, { name: 'no slug' }];
  assert.deepEqual(providerChanges(before, after), { added: ['new'], removed: ['gone'], changed: [{ slug: 'b', fields: ['free', 'notes'] }] });
  assert.deepEqual(providerChanges(after, after), { added: [], removed: [], changed: [] });
  assert.deepEqual(providerChanges(null, undefined), { added: [], removed: [], changed: [] });
});

test('scoreMoves: total or rank changes, entries and exits, largest move first', () => {
  const before = { a: { total: 80, rank: 1 }, b: { total: 70, rank: 2 }, c: { total: 60, rank: 3 }, out: { total: 10, rank: 9 } };
  const after = { a: { total: 80, rank: 2 }, b: { total: 85, rank: 1 }, c: { total: 60, rank: 3 }, in: { total: 5, rank: 10 } };
  assert.deepEqual(scoreMoves(before, after), [
    { slug: 'b', from: 70, to: 85, rankFrom: 2, rankTo: 1 },
    { slug: 'out', from: 10, to: null, rankFrom: 9, rankTo: null },
    { slug: 'in', from: null, to: 5, rankFrom: null, rankTo: 10 },
    { slug: 'a', from: 80, to: 80, rankFrom: 1, rankTo: 2 },
  ]);
  assert.deepEqual(scoreMoves(after, after), []);
});

test('apiFileChanges compares the pins of providers.json and /api/v1/* only, and says when the base pins none', () => {
  const before = { 'dist/dataset/providers.json': '1', 'dist/dataset/api/v1/index.json': '2', 'dist/dataset/api/v1/old.json': '3', 'dist/dataset/scores.json': '4' };
  const after = { 'dist/dataset/providers.json': '1', 'dist/dataset/api/v1/index.json': '9', 'dist/dataset/api/v1/new.json': '5', 'dist/dataset/scores.json': '8' };
  assert.deepEqual(apiFileChanges(before, after), ['api/v1/index.json', 'api/v1/new.json', 'api/v1/old.json']);
  assert.deepEqual(apiFileChanges(before, before), []);
  assert.equal(apiFileChanges({ 'site/providers.json': '1' }, after), null, 'pins under another prefix are not compared');
  assert.equal(apiFileChanges({}, after), null);
});

test('datasetDiffLines writes one section with each list, bounded', () => {
  const quiet = datasetDiffLines({ providers: { added: [], removed: [], changed: [] }, scores: [], apiFiles: [] });
  assert.deepEqual(quiet, ['#### Dataset diff', '', 'No provider of `data/providers.json` changes.', '',
    '`providers.json` and `/api/v1/*`: no file changes.', '', 'No score moves.', '']);
  const busy = datasetDiffLines({
    providers: { added: ['n'], removed: [], changed: [{ slug: 'a', fields: ['free_limits', 'notes'] }, { slug: 'b', fields: ['url'] }] },
    scores: [{ slug: 'a', from: 70, to: 85, rankFrom: 2, rankTo: 1 }, { slug: 'n', from: null, to: 5, rankFrom: null, rankTo: 10 }],
    apiFiles: ['api/v1/index.json', 'providers.json'],
  }, 1).join('\n');
  assert.match(busy, /Providers in `data\/providers\.json`: 1 added, 0 removed, 2 changed\./);
  assert.match(busy, /- added `n`/);
  assert.match(busy, /- `a`: `free_limits`, `notes`/);
  assert.match(busy, /- … and 1 more/);
  assert.doesNotMatch(busy, /- `b`: `url`/, 'the list is cut at max');
  assert.match(busy, /`providers\.json` and `\/api\/v1\/\*`: 2 file\(s\) change\.\n\n- `\/api\/v1\/index\.json`/);
  assert.match(busy, /Score moves: 2\.\n\n- `a`: 70 #2 → 85 #1/);
  const unpinned = datasetDiffLines({ providers: { added: [], removed: [], changed: [] }, scores: [], apiFiles: null }).join('\n');
  assert.match(unpinned, /the base pins none/);
});
