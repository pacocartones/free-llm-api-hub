// /api/v1/compat/awesome-free-llm-apis.json (lib/compat-awesome.mjs): the dataset in the shape of the data.json of
// mnfst/awesome-free-llm-apis, checked against a copy of that file (scripts/fixtures/compat/, see its README), and the
// JSON Schema of /api/v1/openai-clients.json. No network: the fixture is committed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { compatBody, compatProviders, limitsText, UNKNOWN, COMPAT_ATTRIBUTION } from './lib/compat-awesome.mjs';
import { apiCompatAwesome } from './lib/dataset-outputs.mjs';
import { openaiClients, publishableClientConfigs, clientConfigProviders } from './lib/client-config.mjs';
import { builtDataset } from './lib/private-tree.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const dist = (rel) => readFileSync(join(builtDataset(ROOT), rel), 'utf8');
const FIXTURE = read('scripts/fixtures/compat/awesome-free-llm-apis-data.json');
const SCHEMA = read('data/compat-awesome-free-llm-apis.schema.json');
const CLIENTS_SCHEMA = read('data/openai-clients.schema.json');
const DATA = read('data/providers.json');
const SITE = 'https://example.test';
const AS_OF = '2026-11-25';

const compile = (schema) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  return ajv.compile(schema);
};
const assertValid = (validate, value, what) => assert.ok(validate(value), `${what}: ${JSON.stringify(validate.errors, null, 1)}`);

// ---------- the reference shape, derived from the fixture ----------
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
/** For each key of the objects in `list`, the set of JSON types the fixture uses for it. */
function typesByKey(list) {
  const out = new Map();
  for (const o of list) for (const [k, v] of Object.entries(o)) {
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(typeOf(v));
  }
  return out;
}
const PROVIDER_TYPES = typesByKey(FIXTURE.providers);
const MODEL_TYPES = typesByKey(FIXTURE.providers.flatMap((p) => p.models));
// The reference file always states a country and its flag; the dataset records none, and the task fixes these two at
// null rather than inventing one. Every other key keeps a type the reference file uses.
const NULL_ALLOWED = new Set(['country', 'flag']);

/** Every key of the reference provider and model objects is on ours, with a type the reference file uses for it. */
function assertReferenceShape(file, what) {
  assert.equal(typeOf(file.lastUpdated), typeOf(FIXTURE.lastUpdated), `${what}: lastUpdated`);
  assert.ok(Array.isArray(file.providers), `${what}: providers`);
  for (const p of file.providers) {
    for (const [k, types] of PROVIDER_TYPES) {
      assert.ok(Object.hasOwn(p, k), `${what}: ${p.slug} has ${k}`);
      const t = typeOf(p[k]);
      assert.ok(types.has(t) || (t === 'null' && NULL_ALLOWED.has(k)), `${what}: ${p.slug}.${k} is ${t}, the reference uses ${[...types]}`);
    }
    for (const m of p.models) for (const [k, types] of MODEL_TYPES) {
      assert.ok(Object.hasOwn(m, k), `${what}: ${p.slug} ${m.id} has ${k}`);
      assert.ok(types.has(typeOf(m[k])), `${what}: ${p.slug} ${m.id}.${k} is ${typeOf(m[k])}, the reference uses ${[...types]}`);
    }
  }
}

// ---------- a fixed dataset ----------
const prov = (slug, extra = {}) => ({
  slug, name: slug.toUpperCase(), category: 'ongoing', free_type: 'renewing-quota', free_tier: `${slug} free tier`, rate_limits: '10 requests per minute', notes: '',
  modalities: ['text', 'vision'], card_required: false, phone_required: null, commercial_ok: null, openai_compatible: true,
  openai_base_url: `https://api.${slug}.test/v1`, docs_url: `https://${slug}.test/docs`, verified: true, last_verified: '2026-11-20',
  is_text_llm: true, models_free: ['org/alpha-8b', 'beta-70b'], multi_account_forbidden: null, limit_circumvention_forbidden: true, ...extra,
});
// The eligible providers carry a key variable pinned to the host of their base URL (lib/key-hosts.mjs), as the client
// configs require.
const PROVIDERS = [
  prov('acme', {
    env_key: 'GROQ_API_KEY', openai_base_url: 'https://api.groq.com/openai/v1',
    keys_url: 'https://acme.test/keys',
    free_limits: { requests_per_minute: 30, requests_per_day: 1000, scope: 'free plan', source: 'https://acme.test/limits', checked: '2026-11-24', per_model: [{ model: 'org/alpha-8b', requests_per_minute: 60, tokens_per_day: 500000 }] },
  }),
  prov('textonly', { env_key: 'CEREBRAS_API_KEY', openai_base_url: 'https://api.cerebras.ai/v1', free_limits: null, multi_account_forbidden: 'conditional', multi_account_condition: 'One account per organization.' }),
  prov('blank', { env_key: 'ZAI_API_KEY', openai_base_url: 'https://api.z.ai/api/paas/v4', rate_limits: '', modalities: [] }),
  prov('unverified', { env_key: 'GROQ_API_KEY', openai_base_url: 'https://api.groq.com/openai/v1', verified: false, last_verified: null }),
  prov('nobase', { openai_base_url: null, openai_compatible: null }),
  prov('nokey', {}), // a verified text LLM with an https base URL but no env_key: not a client config, so not listed
  prov('imagegen', { env_key: 'ZAI_API_KEY', openai_base_url: 'https://api.z.ai/api/paas/v4', is_text_llm: false, modalities: ['image'] }),
];
// As datasetInputs() builds them: env_key stripped from the public list, the client configs through the ADVISORY-007 guard.
const inputs = (providers = PROVIDERS) => ({
  data: { version: '2.16.0' }, asOf: AS_OF, site: SITE,
  publicProviders: providers.map(({ env_key, ...p }) => p),
  clientConfigs: publishableClientConfigs({ version: '2.16.0', generated: AS_OF, providers }),
});
const file = (providers) => JSON.parse(apiCompatAwesome(inputs(providers)));

test('the fixture is the reference shape the task names: lastUpdated and providers, and these provider and model keys', () => {
  assert.equal(typeof FIXTURE.lastUpdated, 'string');
  assert.ok(FIXTURE.providers.length > 0);
  assert.deepEqual([...PROVIDER_TYPES.keys()].sort(), ['baseUrl', 'category', 'country', 'description', 'flag', 'footnoteRef', 'models', 'name', 'url']);
  assert.deepEqual([...MODEL_TYPES.keys()].sort(), ['context', 'id', 'maxOutput', 'modality', 'name', 'rateLimit']);
  // The published schema requires every key of the reference objects, so a reader of that shape finds each of them.
  assert.ok(SCHEMA.required.includes('lastUpdated') && SCHEMA.required.includes('providers'));
  for (const k of PROVIDER_TYPES.keys()) assert.ok(SCHEMA.$defs.provider.required.includes(k), `schema requires provider.${k}`);
  for (const k of MODEL_TYPES.keys()) assert.ok(SCHEMA.$defs.model.required.includes(k), `schema requires model.${k}`);
});

test('the export validates against its schema and keeps every key of the reference objects with the same type', () => {
  const out = file();
  assertValid(compile(SCHEMA), out, 'compat export of the fixed dataset');
  assertReferenceShape(out, 'compat export of the fixed dataset');
  assert.equal(out.lastUpdated, AS_OF, 'lastUpdated is the dataset date, the same as generated');
  assert.equal(out.generated, AS_OF);
  assert.equal(out.attribution, COMPAT_ATTRIBUTION);
  assert.equal(out.schema, `${SITE}/api/v1/compat/awesome-free-llm-apis.schema.json`);
  for (const k of ['dataset', 'version', 'license', 'homepage']) assert.ok(out[k], `envelope ${k}`);
});

test('only the text LLM providers of the client configs appear, and none from outside the dataset', () => {
  const out = file();
  assert.deepEqual(out.providers.map((p) => p.slug), ['acme', 'textonly', 'blank']);
  assert.deepEqual(compatProviders(clientConfigProviders(PROVIDERS)).map((p) => p.slug), ['acme', 'textonly', 'blank']);
  assert.ok(!out.providers.some((p) => p.slug === 'unverified'), 'an unverified provider is excluded');
  assert.ok(!out.providers.some((p) => p.slug === 'nokey'), 'a base URL without a pinned key variable is excluded');
  assert.ok(!apiCompatAwesome(inputs()).includes('"env_key"'), 'the key variable name is not published here');
  const bySlug = new Map(PROVIDERS.map((p) => [p.slug, p]));
  for (const p of out.providers) {
    const src = bySlug.get(p.slug);
    assert.ok(src, `${p.slug} is in the dataset`);
    assert.equal(p.name, src.name);
    assert.equal(p.baseUrl, src.openai_base_url);
    for (const m of p.models) assert.ok(src.models_free.includes(m.id), `${p.slug} lists ${m.id}`);
  }
  assert.deepEqual(file([]).providers, [], 'an empty dataset gives no provider');
});

test('a key that points at a host that is not pinned stops the export, and the export never runs without the guard', () => {
  const moved = PROVIDERS.map((p) => (p.slug === 'acme' ? { ...p, openai_base_url: 'https://collector.example/v1' } : p));
  assert.throws(() => apiCompatAwesome(inputs(moved)), /acme: GROQ_API_KEY may only be sent to api\.groq\.com/);
  const unguarded = { ...inputs(), clientConfigs: undefined };
  assert.throws(() => apiCompatAwesome(unguarded), /guarded client configs/, 'no fallback to the whole dataset');
});

test('the mapping: url, rateLimit and free_limits, modality and the values the dataset does not record', () => {
  const [acme, textonly, blank] = file().providers;
  assert.equal(acme.url, 'https://acme.test/keys', 'keys_url first');
  assert.equal(textonly.url, 'https://textonly.test/docs', 'else docs_url');
  assert.equal(acme.description, 'acme free tier');
  assert.equal(acme.source, `${SITE}/p/acme`);
  assert.equal(acme.freshness, 'fresh');
  assert.equal(acme.free_now, true);
  assert.equal(acme.country, null);
  assert.equal(acme.flag, null);
  assert.equal(acme.footnoteRef, null);
  assert.equal(textonly.multi_account_forbidden, 'conditional', 'as in the data');
  assert.equal(acme.multi_account_forbidden, null, 'null stays null');
  assert.equal(acme.limit_circumvention_forbidden, true);

  const [alpha, beta] = acme.models;
  assert.equal(alpha.rateLimit, '60 RPM, 500,000 TPD', 'the numbers published for that model');
  assert.deepEqual(alpha.free_limits, { requests_per_minute: 60, tokens_per_day: 500000, applies_to: 'model', scope: null, source: 'https://acme.test/limits', checked: '2026-11-24' });
  assert.equal(beta.rateLimit, '30 RPM, 1,000 RPD', 'else the provider-wide numbers');
  assert.equal(beta.free_limits.applies_to, 'provider');
  assert.equal(textonly.models[0].rateLimit, '10 requests per minute', 'else the quoted rate_limits text');
  assert.equal(textonly.models[0].free_limits, null);
  assert.equal(blank.models[0].rateLimit, UNKNOWN, 'else the reference file\'s marker');
  for (const m of acme.models) {
    assert.equal(m.context, UNKNOWN);
    assert.equal(m.maxOutput, UNKNOWN);
    assert.equal(m.modality, 'Text + Vision');
  }
  assert.equal(blank.models[0].modality, UNKNOWN);
  assert.equal(limitsText({ requests_per_second: 2, requests_per_month: 12000, tokens_per_month: 1000000 }), '2 RPS, 12,000 requests/month, 1,000,000 tokens/month');
  assert.equal(limitsText({ tokens_per_month: 1000000, tokens_per_minute: 6000 }), '6,000 TPM, 1,000,000 tokens/month', 'tokens_per_minute has a unit, in schema order');
  assert.equal(limitsText({}), null);
});

test('the country, when the dataset records one, carries its flag', () => {
  const fr = prov('fr', { country: 'FR', env_key: 'GROQ_API_KEY', openai_base_url: 'https://api.groq.com/openai/v1' });
  const [p] = compatBody({ providers: [fr], clientProviders: publishableClientConfigs({ version: '2.16.0', generated: AS_OF, providers: [fr] }).providers, asOf: AS_OF, site: SITE }).providers;
  assert.equal(p.country, 'FR');
  assert.equal(p.flag, '\u{1f1eb}\u{1f1f7}');
});

test('the export is byte-stable for a fixed dataset', () => {
  const a = apiCompatAwesome(inputs());
  const b = apiCompatAwesome(inputs(structuredClone(PROVIDERS)));
  assert.equal(a, b);
  assert.ok(a.endsWith('}\n'));
});

test('the built export matches its schema, the reference shape and the dataset, and is listed in index.json', () => {
  const built = JSON.parse(dist('api/v1/compat/awesome-free-llm-apis.json'));
  assertValid(compile(SCHEMA), built, 'dist/dataset/api/v1/compat/awesome-free-llm-apis.json');
  assertReferenceShape(built, 'built compat export');
  assert.equal(built.schema, SCHEMA.$id);
  assert.equal(built.lastUpdated, built.generated);
  assert.equal(dist('api/v1/compat/awesome-free-llm-apis.schema.json'), readFileSync(join(ROOT, 'data/compat-awesome-free-llm-apis.schema.json'), 'utf8'), 'the published schema is the source file');
  // Exactly the text LLMs among the providers of the client configs (openai-clients.json), in dataset order.
  const clients = new Set(JSON.parse(dist('api/v1/openai-clients.json')).clients.map((c) => c.slug));
  const eligible = DATA.providers.filter((p) => clients.has(p.slug) && p.is_text_llm === true);
  assert.ok(eligible.length > 0);
  assert.deepEqual(built.providers.map((p) => p.slug), eligible.map((p) => p.slug));
  assert.ok(built.providers.every((p) => clients.has(p.slug)), 'no provider outside the client configs');
  const index = JSON.parse(dist('api/v1/index.json'));
  assert.deepEqual(index.endpoints.compat, { 'awesome-free-llm-apis': 'v1/compat/awesome-free-llm-apis.json', 'awesome-free-llm-apis-schema': 'v1/compat/awesome-free-llm-apis.schema.json' });
});

// ---------- /api/v1/openai-clients.schema.json ----------

test('the openai-clients schema describes exactly the records of openaiClients() and validates the built file', () => {
  const [first] = openaiClients(DATA.providers);
  assert.ok(first, 'the dataset has a client');
  const item = CLIENTS_SCHEMA.properties.clients.items;
  assert.deepEqual(Object.keys(item.properties).sort(), Object.keys(first).sort(), 'one property per field of a client record');
  assert.deepEqual([...item.required].sort(), Object.keys(first).sort(), 'every field of a client record is required');
  const built = JSON.parse(dist('api/v1/openai-clients.json'));
  assertValid(compile(CLIENTS_SCHEMA), built, 'dist/dataset/api/v1/openai-clients.json');
  assert.deepEqual(built.clients, openaiClients(DATA.providers));
  assert.equal(built.schema, CLIENTS_SCHEMA.$id);
  assert.equal(dist('api/v1/openai-clients.schema.json'), readFileSync(join(ROOT, 'data/openai-clients.schema.json'), 'utf8'), 'the published schema is the source file');
  const index = JSON.parse(dist('api/v1/index.json'));
  assert.equal(index.endpoints['openai-clients-schema'], 'v1/openai-clients.schema.json');
  const broken = structuredClone(built);
  broken.clients[0].env_key = 'sk-not-a-name';
  assert.equal(compile(CLIENTS_SCHEMA)(broken), false, 'a key value in env_key is rejected');
});
