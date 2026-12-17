// The JSON Schemas of /api/v1/programs.json, /api/v1/history.json and /api/v1/best.json (data/programs.schema.json,
// data/history.schema.json, data/best.schema.json): each built file names its schema, validates against it, and the
// published schema is the source file byte for byte, listed in index.json, as for openai-clients.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { builtDataset } from './lib/private-tree.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const dist = (rel) => readFileSync(join(builtDataset(ROOT), rel), 'utf8');
const PROGRAMS = read('data/programs.json');

/** Compiles `schema`; `extra` are schemas it refers to by URL (best.json's picks refer to the provider of schema.json). */
const compile = (schema, extra = []) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  for (const s of extra) ajv.addSchema(s);
  return ajv.compile(schema);
};
const assertValid = (validate, value, what) => assert.ok(validate(value), `${what}: ${JSON.stringify(validate.errors, null, 1)}`);

/** The built file names the schema, the published schema is the source file, and index.json lists both. */
function assertPublished(name) {
  const source = `data/${name}.schema.json`;
  const built = JSON.parse(dist(`api/v1/${name}.json`));
  assert.equal(built.schema, read(source).$id, `${name}.json names its schema`);
  assert.equal(built.schema, `https://freellmapihub.com/api/v1/${name}.schema.json`);
  assert.equal(dist(`api/v1/${name}.schema.json`), readFileSync(join(ROOT, source), 'utf8'), 'the published schema is the source file');
  const index = JSON.parse(dist('api/v1/index.json'));
  assert.equal(index.endpoints[name], `v1/${name}.json`);
  assert.equal(index.endpoints[`${name}-schema`], `v1/${name}.schema.json`);
  return built;
}

// ---------- /api/v1/programs.schema.json ----------

test('the programs schema validates the built programs.json, which carries the programs of data/programs.json', () => {
  const SCHEMA = read('data/programs.schema.json');
  const built = assertPublished('programs');
  const validate = compile(SCHEMA);
  assertValid(validate, built, 'dist/dataset/api/v1/programs.json');
  assert.deepEqual(built.startups, PROGRAMS.startups);
  assert.deepEqual(built.research, PROGRAMS.research);
  // Every field a program carries is named in the schema: the schema describes what the file holds, not a subset.
  const named = new Set([...Object.keys(SCHEMA.$defs.program.properties), ...Object.keys(SCHEMA.properties.research.items.properties)]);
  for (const p of [...PROGRAMS.startups, ...PROGRAMS.research]) for (const k of Object.keys(p)) assert.ok(named.has(k), `${p.name}: ${k} is named in the schema`);
  // It is a real contract: a wrong funds value or a research program with no audience fails.
  const bad = structuredClone(built);
  bad.startups[0].funds = 'maybe';
  assert.equal(validate(bad), false, 'funds is yes, partial or no');
  const noAudience = structuredClone(built);
  delete noAudience.research[0].audience;
  assert.equal(validate(noAudience), false, 'a research program needs an audience');
});

// ---------- /api/v1/history.schema.json ----------

test('the history schema validates the built history.json and names every field of its events', () => {
  const SCHEMA = read('data/history.schema.json');
  const built = assertPublished('history');
  const validate = compile(SCHEMA);
  assertValid(validate, built, 'dist/dataset/api/v1/history.json');
  const events = Object.values(built.history).flat();
  assert.ok(events.some((e) => e.kind === 'added') && events.some((e) => e.kind === 'changed'), 'the built history has both kinds of event');
  const named = new Set(Object.keys(SCHEMA.$defs.event.properties));
  for (const e of events) for (const k of Object.keys(e)) assert.ok(named.has(k), `${e.date} ${e.kind}: ${k} is named in the schema (history.json strips changes and commit)`);
  // A changed event without its fields fails.
  const slug = Object.keys(built.history).find((s) => built.history[s].some((e) => e.kind === 'changed'));
  const bad = structuredClone(built);
  delete bad.history[slug].find((e) => e.kind === 'changed').fields;
  assert.equal(validate(bad), false, 'a changed event names its fields');
});

// ---------- /api/v1/best.schema.json ----------

test('the best schema validates the built best.json, each pick against the provider of the published schema.json', () => {
  const SCHEMA = read('data/best.schema.json');
  const built = assertPublished('best');
  const providerSchema = JSON.parse(dist('api/v1/schema.json'));
  assert.equal(SCHEMA.properties.picks.items.$ref, providerSchema.$id + '#/$defs/provider', 'a pick refers to the published provider schema');
  const validate = compile(SCHEMA, [providerSchema]);
  assertValid(validate, built, 'dist/dataset/api/v1/best.json');
  assert.ok(built.picks.length > 0, 'best.json lists picks');
  for (const pick of built.picks) assert.ok(!('env_key' in pick), `${pick.slug}: a pick never carries env_key, which providers.json does not serve`);
  assert.equal(built.count, built.picks.length);
  // The score fields of a pick are exactly the ones the schema names next to the provider profile.
  const providerFields = new Set(Object.keys(providerSchema.$defs.provider.properties));
  const item = SCHEMA.properties.picks.items;
  for (const pick of built.picks) {
    const own = Object.keys(pick).filter((k) => !providerFields.has(k));
    assert.deepEqual(own.sort(), Object.keys(item.properties).sort(), `${pick.slug}: one schema property per score field`);
  }
  assert.deepEqual([...item.required].sort(), Object.keys(item.properties).sort(), 'every score field is required');
  // A pick whose provider profile breaks the provider schema fails: the reference is resolved, not ignored.
  const bad = structuredClone(built);
  bad.picks[0].verified = 'yes';
  assert.equal(validate(bad), false, 'the profile of a pick is checked against the provider schema');
});
