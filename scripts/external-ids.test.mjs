// external_ids: the provider's id in the router catalogs (models.dev, LiteLLM), checked against the committed snapshots of
// data/external-catalogs/ with no network. Fixture snapshots only, in a private temporary directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { makeTmpDir } from './lib/tmp.mjs';
import { EXTERNAL_CATALOGS, catalogIds, externalIdErrors, readCatalogSnapshots, snapshotFile } from './lib/external-ids.mjs';
import { roundTripError, serialize } from './_serialize.mjs';

const SCHEMA = JSON.parse(readFileSync(new URL('../data/schema.json', import.meta.url), 'utf8'));
const DATA_FILE = new URL('../data/providers.json', import.meta.url);

const snapshot = (key, fetched, ids) => ({ catalog: key, source: EXTERNAL_CATALOGS[key].source, fetched, what: EXTERNAL_CATALOGS[key].what, ids });

/** Writes the given snapshots ({ file: object }) to a fresh directory, reads them back and removes the directory. */
function read(files) {
  const dir = makeTmpDir('flah-external-ids-');
  try {
    for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
    return readCatalogSnapshots(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const LITELLM = { 'litellm-2026-12-11.json': snapshot('litellm', '2026-12-11', ['gemini', 'groq']) };

test('an id that is not in the newest snapshot of its catalog fails, naming the provider, the key and the snapshot', () => {
  const { snapshots, errors } = read(LITELLM);
  assert.deepEqual(errors, []);
  assert.deepEqual(externalIdErrors({ slug: 'groq', external_ids: { litellm: 'groq' } }, snapshots), []);
  assert.deepEqual(externalIdErrors({ slug: 'groq', external_ids: { litellm: 'groq-cloud' } }, snapshots), [
    'groq: external_ids.litellm "groq-cloud" is not in data/external-catalogs/litellm-2026-12-11.json (omit the key when no catalog id matches)',
  ]);
});

test('an omitted key passes, also for a catalog with no snapshot; a set key with no snapshot to check it against fails', () => {
  const { snapshots } = read(LITELLM);
  assert.equal(snapshots.models_dev, undefined, 'the fixture has no models.dev snapshot');
  assert.deepEqual(externalIdErrors({ slug: 'a' }, snapshots), [], 'no external_ids at all');
  assert.deepEqual(externalIdErrors({ slug: 'a', external_ids: { litellm: 'gemini' } }, snapshots), [], 'models_dev omitted');
  assert.deepEqual(externalIdErrors({ slug: 'a', external_ids: { models_dev: 'google' } }, snapshots), [
    'a: external_ids.models_dev is set but data/external-catalogs/ has no models_dev snapshot to check it against',
  ]);
});

test('snapshot freshness is not checked: a years-old snapshot still validates, and only the newest one of a catalog counts', () => {
  const old = read({ 'litellm-2000-01-01.json': snapshot('litellm', '2000-01-01', ['groq']) });
  assert.deepEqual(old.errors, []);
  assert.deepEqual(externalIdErrors({ slug: 'groq', external_ids: { litellm: 'groq' } }, old.snapshots), []);

  const both = read({ ...LITELLM, 'litellm-2026-01-01.json': snapshot('litellm', '2026-01-01', ['groq', 'retired']) });
  assert.equal(both.snapshots.litellm.file, 'data/external-catalogs/litellm-2026-12-11.json');
  assert.equal(externalIdErrors({ slug: 'x', external_ids: { litellm: 'retired' } }, both.snapshots).length, 1, 'an id only an older snapshot has fails');
});

test('a misnamed or malformed snapshot is an error of its own and is not used', () => {
  const { snapshots, errors } = read({
    'notes.json': {},
    'litellm-2026-12-11.json': snapshot('litellm', '2026-12-11', ['groq', 'gemini']),
    'models_dev-2026-12-11.json': '{',
  });
  assert.deepEqual(snapshots, {});
  assert.equal(errors.length, 3, errors.join('\n'));
  assert.match(errors[0], /^data\/external-catalogs\/notes\.json: a snapshot is named/);
  assert.match(errors[1], /^data\/external-catalogs\/litellm-2026-12-11\.json: expected .*sorted, distinct/, 'ids out of order');
  assert.match(errors[2], /^data\/external-catalogs\/models_dev-2026-12-11\.json: /, 'not JSON');
  const wrongDate = read({ 'litellm-2026-12-11.json': snapshot('litellm', '2026-12-10', ['groq']) });
  assert.equal(wrongDate.errors.length, 1, 'fetched must be the date of the file name');
});

test('the schema accepts the two known keys as id strings and refuses null, an unknown key and an empty object', () => {
  const validate = new Ajv2020({ strict: true }).compile(SCHEMA.$defs.provider.properties.external_ids);
  assert.equal(validate({ litellm: 'fireworks_ai' }), true);
  assert.equal(validate({ models_dev: 'amazon-bedrock', litellm: 'vertex_ai-anthropic_models' }), true);
  for (const bad of [{ litellm: null }, { litellm: '' }, { litellm: 'Groq' }, { openrouter: 'x' }, {}, null]) {
    assert.equal(validate(bad), false, JSON.stringify(bad));
  }
});

test('the serializer writes external_ids last and round-trips it', () => {
  const data = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const p = data.providers.find((row) => !('external_ids' in row));
  p.external_ids = { models_dev: 'x', litellm: 'y' };
  const out = serialize(data);
  assert.equal(roundTripError(out), null);
  assert.ok(out.includes('"external_ids": {"models_dev":"x","litellm":"y"}\n    }'), 'the last key of its provider');
});

test('the refresh keeps the catalog ids sorted and distinct, and writes a snapshot the validator reads', () => {
  assert.deepEqual(catalogIds('models_dev', { groq: {}, 'amazon-bedrock': {}, google: {} }), ['amazon-bedrock', 'google', 'groq']);
  const prices = { sample_spec: { litellm_provider: 'one of the providers' }, a: { litellm_provider: 'groq' }, b: { litellm_provider: 'gemini' }, c: { litellm_provider: 'groq' }, d: {} };
  assert.deepEqual(catalogIds('litellm', prices), ['gemini', 'groq'], 'sample_spec and entries with no provider are left out');
  assert.throws(() => catalogIds('litellm', {}), /no ids/);
  const { name, text } = snapshotFile('litellm', '2026-12-11', ['gemini', 'groq']);
  const { snapshots, errors } = read({ [name]: text });
  assert.deepEqual(errors, []);
  assert.deepEqual([...snapshots.litellm.ids], ['gemini', 'groq']);
});

test('the committed snapshots are in the format the refresh writes', () => {
  const dir = fileURLToPath(new URL('../data/external-catalogs/', import.meta.url));
  const { snapshots, errors } = readCatalogSnapshots(dir);
  assert.deepEqual(errors, []);
  assert.ok(snapshots.litellm, 'a LiteLLM snapshot is committed');
  for (const [key, snap] of Object.entries(snapshots)) {
    const committed = readFileSync(join(dir, snap.file.split('/').pop()), 'utf8');
    assert.equal(committed, snapshotFile(key, snap.fetched, [...snap.ids]).text, snap.file);
  }
});
