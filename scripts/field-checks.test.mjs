// field_checks: why a tri-state flag holds its value (data/schema.json, scripts/lib/field-checks.mjs).
// The validator rules, the quote registry kind, the site wording, the coverage counts and the v1 projection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { FIELD_CHECK_FIELDS, OBJECT_CHECK_FIELDS, CHECKABLE_FIELDS, TERMS_FLAG_FIELDS, NULL_REASONS, REASON_LABEL, fieldCheck, fieldCheckErrors, fieldCheckStatus, fieldCheckCounts, UNSOURCED_ALLOWLIST, hasReceipt, unsourcedFlagErrors, unsourcedAllowlistErrors } from './lib/field-checks.mjs';
import { quoteErrors } from './lib/quotes.mjs';
import { mergeRegistry, fieldEntriesFor } from './lib/quotes-add.mjs';
import { toApiV1Provider, apiV1ProviderSchema } from './lib/api-v1.mjs';
import { ORDER, serialize } from './_serialize.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'data/schema.json'), 'utf8'));
const VALIDATE = join(ROOT, 'scripts/validate.mjs');
const TODAY = '2026-11-24';

function runValidate(data, env = {}) {
  const dir = makeTmpDir('flah-field-checks-');
  const providersFile = join(dir, 'providers.json');
  const reportFile = join(dir, 'probe-report.json');
  writeFileSync(providersFile, JSON.stringify(data));
  writeFileSync(reportFile, JSON.stringify({ probed_at: data.generated, count: data.providers.length, results: data.providers.map((p) => ({ slug: p.slug })) }));
  const r = spawnSync(process.execPath, [VALIDATE, providersFile, reportFile], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, VALIDATE_TODAY: '2099-01-01', ...env } });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

/** A copy of the dataset with one verified provider's flag set to `value` and its check to `check`. */
function withCheck(field, value, check) {
  const data = structuredClone(DATA);
  const p = data.providers.find((x) => x.verified === true && x.slug === 'groq') || data.providers.find((x) => x.verified === true);
  p[field] = value;
  if (field === 'commercial_ok' && value !== 'conditional') delete p.commercial_ok_condition;
  // Merged, not replaced: the provider's other flags keep their checks (and their quotes), so only `field` is under test.
  p.field_checks = { ...p.field_checks, [field]: check };
  return { data, p };
}

const silent = { status: 'source_silent', checked: '2026-11-24', sources: ['https://example.com/terms'] };

test('the schema and the lib agree on the flags and the statuses', () => {
  const def = SCHEMA.$defs.provider.properties.field_checks;
  assert.deepEqual(Object.keys(def.properties), CHECKABLE_FIELDS);
  assert.deepEqual(CHECKABLE_FIELDS, [...FIELD_CHECK_FIELDS, ...OBJECT_CHECK_FIELDS]);
  assert.deepEqual(SCHEMA.$defs.field_check.properties.status.enum, ['stated', ...NULL_REASONS]);
  assert.equal(def.additionalProperties, false);
  assert.ok(ORDER.indexOf('field_checks') === ORDER.indexOf('verified') - 1, 'field_checks is written just before verified');
});

test('validate: a reason on a null flag and a stated check on a known flag pass', () => {
  const { data } = withCheck('commercial_ok', null, silent);
  const groq = data.providers.find((x) => x.slug === 'groq');
  groq.field_checks.card_required = { status: 'stated', checked: '2026-11-24', sources: ['https://example.com/pricing'], quote: 'No credit card required.', note: 'The pricing page says no card is needed' };
  groq.card_required = false;
  const r = runValidate(data);
  assert.equal(r.status, 0, r.output);
});

const BAD = [
  ['a reason on a known value', () => withCheck('phone_required', true, silent).data, 'so its check must be stated'],
  ['needs_account on a known value', () => withCheck('phone_required', true, { ...silent, status: 'needs_account' }).data, 'needs_account goes with null'],
  ['stated on a null flag', () => withCheck('phone_required', null, { ...silent, status: 'stated' }).data, 'cannot be stated'],
  ['sources_disagree with one source', () => withCheck('card_required', null, { ...silent, status: 'sources_disagree', note: 'x' }).data, 'needs the two pages that disagree'],
  ['sources_disagree without a note', () => withCheck('card_required', null, { ...silent, status: 'sources_disagree', sources: ['https://example.com/a', 'https://example.com/b'] }).data, 'needs a note'],
  ['a check dated after today', () => withCheck('card_required', null, { ...silent, checked: '2099-01-02' }).data, '.checked must be a date not after today'],
  ['a private source', () => withCheck('card_required', null, { ...silent, sources: ['https://127.0.0.1/terms'] }).data, "must be the provider's public HTTPS page"],
  ['a guillemet passage in the note', () => withCheck('card_required', null, { ...silent, note: 'the page says «no card»' }).data, 'must not put passages between'],
  ['a quote on a reason', () => withCheck('card_required', null, { ...silent, quote: 'We never ask for a card.' }).data, 'a quote goes with stated only'],
];
for (const [name, make, message] of BAD) {
  test(`validate rejects ${name}`, () => {
    const r = runValidate(make());
    assert.notEqual(r.status, 0, r.output);
    assert.ok(r.output.includes(message), r.output);
  });
}

test('validate (schema) rejects an unknown flag, an unknown status, an http source and an empty map', () => {
  for (const [mutate, why] of [
    [(p) => { p.field_checks = { free_tier: silent }; }, 'unknown flag'],
    [(p) => { p.field_checks = { card_required: { ...silent, status: 'no' } }; }, 'unknown status'],
    [(p) => { p.field_checks = { card_required: { ...silent, sources: ['http://example.com/'] } }; }, 'http source'],
    [(p) => { p.field_checks = {}; }, 'empty map'],
    [(p) => { p.field_checks = { card_required: { status: 'source_silent', checked: '2026-11-24' } }; }, 'no sources'],
  ]) {
    const data = structuredClone(DATA);
    const p = data.providers.find((x) => x.card_required === null) || data.providers[0];
    p.card_required = null;
    mutate(p);
    const r = runValidate(data);
    assert.notEqual(r.status, 0, why);
    assert.match(r.output, /schema/, why);
  }
});

test('fieldCheckErrors is quiet on a provider without field_checks, and the derived status is not_checked', () => {
  assert.deepEqual(fieldCheckErrors({ slug: 'x', card_required: null }, { today: TODAY }), []);
  assert.equal(fieldCheckStatus({ card_required: null }, 'card_required'), 'not_checked');
  assert.equal(fieldCheckStatus({ card_required: null, field_checks: { card_required: silent } }, 'card_required'), 'source_silent');
});

test('fieldCheckCounts splits nulls by reason and counts known values without a stated check as unsourced', () => {
  const ps = [
    { card_required: null },
    { card_required: null, field_checks: { card_required: silent } },
    { card_required: null, field_checks: { card_required: { ...silent, status: 'needs_account' } } },
    { card_required: false },
    { card_required: true, field_checks: { card_required: { ...silent, status: 'stated' } } },
  ];
  assert.deepEqual(fieldCheckCounts(ps, 'card_required'), { stated: 1, source_silent: 1, needs_account: 1, sources_disagree: 0, not_checked: 1, unsourced: 1 });
});

test('the dataset: every recorded check pairs with its flag value and the counts add up', () => {
  for (const p of DATA.providers) assert.deepEqual(fieldCheckErrors(p, { today: '2099-01-01' }), [], p.slug);
  for (const field of FIELD_CHECK_FIELDS) {
    const c = fieldCheckCounts(DATA.providers, field);
    assert.equal(Object.values(c).reduce((a, b) => a + b, 0), DATA.providers.length, field);
  }
});

test('serialize writes field_checks on one line, and a provider without it is unchanged', () => {
  // Every provider has field_checks now (and the terms flags with their checks), so take one and drop them.
  const p = structuredClone(DATA.providers[0]);
  delete p.field_checks;
  for (const f of TERMS_FLAG_FIELDS) delete p[f];
  const plain = serialize({ ...DATA, providers: [p] });
  const checked = serialize({ ...DATA, providers: [{ ...p, card_required: null, field_checks: { card_required: silent } }] });
  assert.ok(!plain.includes('field_checks'));
  assert.match(checked, /\n {6}"field_checks": \{"card_required":\{"status":"source_silent","checked":"2026-11-24","sources":\["https:\/\/example\.com\/terms"\]\}\},\n {6}"verified"/);
});

// ---------- quote registry: kind field_sentence ----------
const entry = (over = {}) => ({ id: 'acme.card_required.sentence', slug: 'acme', kind: 'field_sentence', field: 'card_required', text: 'No credit card required.', source_url: 'https://acme.example/pricing', read_on: TODAY, lang: 'en', method: 'html-text-v1: page requested in English, tags removed, character references decoded, white space collapsed', page_sha256: 'a'.repeat(64), ...over });
const stated = { status: 'stated', checked: TODAY, sources: ['https://acme.example/pricing'], quote: 'No credit card required.' };
const acme = (check = stated) => ({ providers: [{ slug: 'acme', card_required: false, field_checks: { card_required: check } }] });

test('quotes: a stated quote needs its field_sentence, byte for byte and from the first source', () => {
  assert.deepEqual(quoteErrors(acme(), { version: 1, entries: [entry()] }, { today: TODAY }), []);
  assert.match(quoteErrors(acme(), { version: 1, entries: [] }, { today: TODAY }).join('\n'), /has no field_sentence entry/);
  assert.match(quoteErrors(acme(), { version: 1, entries: [entry({ text: 'No card required.' })] }, { today: TODAY }).join('\n'), /not byte for byte/);
  assert.match(quoteErrors(acme(), { version: 1, entries: [entry({ source_url: 'https://acme.example/faq' })] }, { today: TODAY }).join('\n'), /another source/);
  assert.match(quoteErrors(acme({ ...stated, quote: null }), { version: 1, entries: [entry()] }, { today: TODAY }).join('\n'), /has no field_checks.card_required quote/);
  assert.match(quoteErrors(acme(), { version: 1, entries: [entry({ id: 'acme.card.sentence' })] }, { today: TODAY }).join('\n'), /<slug>\.<field>\.sentence/);
});

test('quotes:add --field writes only that sentence and a data_policy run keeps it', async () => {
  const read = async () => ({ ok: true, text: 'Pricing. No credit card required. Start now.' + ' x'.repeat(120) });
  const { entries, problems } = await fieldEntriesFor('acme', 'card_required', stated, read, { today: TODAY });
  assert.deepEqual(problems, []);
  assert.equal(entries[0].id, 'acme.card_required.sentence');
  const missing = await fieldEntriesFor('acme', 'card_required', { ...stated, quote: 'We never ask.' }, read, { today: TODAY });
  assert.match(missing.problems[0], /not literally on/);
  const data = { providers: [{ slug: 'acme' }] };
  const reg = { version: 1, entries: [{ id: 'acme.sentence', slug: 'acme', kind: 'sentence' }, entries[0]] };
  assert.deepEqual(mergeRegistry(reg, data, 'acme', []).entries.map((e) => e.id), ['acme.card_required.sentence'], 'a data_policy run replaces its own entries only');
  assert.deepEqual(mergeRegistry(reg, data, 'acme', [], { field: 'card_required' }).entries.map((e) => e.id), ['acme.sentence'], 'a --field run replaces that sentence only');
});

// ---------- site wording ----------

// ---------- coverage ----------

// ---------- API v1 ----------
test('API v1: field_checks passes through unchanged, is allowed by the v1 schema, and conditional still projects to null', () => {
  const p = { slug: 'x', commercial_ok: 'conditional', commercial_ok_condition: 'licence', field_checks: { commercial_ok: { ...silent, status: 'stated' } } };
  const v1 = toApiV1Provider(p);
  assert.equal(v1.commercial_ok, null);
  assert.deepEqual(v1.field_checks, p.field_checks);
  const schema = apiV1ProviderSchema(SCHEMA);
  assert.ok(schema.$defs.provider.properties.field_checks && schema.$defs.field_check, 'the published v1 schema describes the new field');
});

// ---------- the receipts rule: a flag with a value carries the provider's sentence ----------
const quoted = { status: 'stated', checked: TODAY, sources: ['https://acme.example/pricing'], quote: 'No credit card required.' };

test('receipts: a value with a stated, quoted check passes; null needs nothing', () => {
  assert.deepEqual(unsourcedFlagErrors({ slug: 'acme', card_required: false, field_checks: { card_required: quoted } }, { today: TODAY, allowlist: [] }), []);
  assert.deepEqual(unsourcedFlagErrors({ slug: 'acme', card_required: null, phone_required: null, commercial_ok: null, openai_compatible: null }, { today: TODAY, allowlist: [] }), []);
  assert.equal(hasReceipt({ card_required: false, field_checks: { card_required: { ...quoted, quote: '  ' } } }, 'card_required'), false, 'a blank quote is no receipt');
});

test('receipts: a value with no check, a reason, or a stated check without a quote fails, for every flag', () => {
  for (const field of FIELD_CHECK_FIELDS) {
    for (const [why, fc] of [['no check', undefined], ['stated without a quote', { [field]: { ...quoted, quote: null } }], ['a reason', { [field]: silent }]]) {
      const value = field === 'commercial_ok' ? 'conditional' : true;
      const errors = unsourcedFlagErrors({ slug: 'acme', [field]: value, ...(fc ? { field_checks: fc } : {}) }, { today: TODAY, allowlist: [] });
      assert.equal(errors.length, 1, `${field}, ${why}`);
      assert.match(errors[0], new RegExp(`acme: ${field} is .* with no provider sentence: record a stated field_checks\\.${field} with its quote \\(npm run quotes:add -- acme --field ${field}\\)`));
    }
  }
});

test('receipts: an allowlisted flag passes until its day, then fails', () => {
  const p = { slug: 'acme', openai_compatible: true };
  const allowlist = [{ slug: 'acme', field: 'openai_compatible', until: '2026-12-31', reason: 'the page renders only with JavaScript' }];
  assert.deepEqual(unsourcedFlagErrors(p, { today: '2026-12-31', allowlist }), []);
  assert.match(unsourcedFlagErrors(p, { today: '2027-01-01', allowlist }).join('\n'), /on the unsourced allowlist until 2026-12-31, which has passed/);
});

test('receipts: the allowlist is well-formed, time-boxed and only holds flags that still need it', () => {
  const ps = [{ slug: 'acme', card_required: true }, { slug: 'done', card_required: false, field_checks: { card_required: quoted } }, { slug: 'nul', card_required: null }];
  const ok = { slug: 'acme', field: 'card_required', until: '2026-12-31', reason: 'the site answers HTTP 403' };
  assert.deepEqual(unsourcedAllowlistErrors(ps, { allowlist: [ok] }), []);
  for (const [entry, message] of [
    [{ ...ok, field: 'free_tier' }, /names a provider slug and one of/],
    [{ ...ok, until: 'soon' }, /until must be a date/],
    [{ ...ok, reason: ' ' }, /says why the flag could not be sourced/],
    [{ ...ok, slug: 'ghost' }, /no provider has that slug/],
    [{ ...ok, slug: 'done' }, /null or sourced now, so remove the entry/],
    [{ ...ok, slug: 'nul' }, /null or sourced now, so remove the entry/],
  ]) assert.match(unsourcedAllowlistErrors(ps, { allowlist: [entry] }).join('\n'), message, JSON.stringify(entry));
  assert.match(unsourcedAllowlistErrors(ps, { allowlist: [ok, ok] }).join('\n'), /listed twice/);
});

test('validate (the real script): an unsourced value fails, and an expired allowlist entry fails', () => {
  const { data } = withCheck('card_required', true, { ...quoted, quote: null });
  const r = runValidate(data);
  assert.notEqual(r.status, 0, r.output);
  assert.match(r.output, /card_required is true with no provider sentence/);
  const [first] = UNSOURCED_ALLOWLIST;
  if (first) {
    const expired = runValidate(structuredClone(DATA), { VALIDATE_ALLOWLIST_TODAY: '2999-01-01' });
    assert.notEqual(expired.status, 0, expired.output);
    assert.match(expired.output, new RegExp(`${first.slug}: ${first.field} is on the unsourced allowlist until ${first.until}, which has passed`));
  }
});

test('the dataset: every flag with a value has a receipt or a live allowlist entry, and every entry ends within 60 days of today', () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const p of DATA.providers) assert.deepEqual(unsourcedFlagErrors(p, { today }), [], p.slug);
  assert.deepEqual(unsourcedAllowlistErrors(DATA.providers), []);
  const limit = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  for (const a of UNSOURCED_ALLOWLIST) assert.ok(a.until <= limit, `${a.slug}.${a.field}: an allowlist entry is time-boxed (until ${a.until} is more than 60 days away)`);
});

// ---------- the object fields free_limits and data_policy (dataset 2.17.0) ----------
const LIMITS = { requests_per_day: 1000, requests_per_minute: 30, source: 'https://acme.example/limits', checked: TODAY };
const limitsStated = { status: 'stated', checked: TODAY, sources: ['https://acme.example/limits'], quote: 'Free keys get 1,000 requests per day.' };
const objSilent = { status: 'source_silent', checked: TODAY, sources: ['https://acme.example/pricing'] };
const POLICY = { trains_on_prompts: false, source: 'https://acme.example/privacy', checked: TODAY, quote: 'We do not train on your prompts.' };
const errs = (p) => fieldCheckErrors({ slug: 'acme', free_type: 'free-tier', ...p }, { today: TODAY });
const one = (p, message) => {
  const e = errs(p);
  assert.ok(e.some((x) => x === message || x.includes(message)), `${message}\n${e.join('\n')}`);
};

test('objects (schema): field_checks takes free_limits and data_policy, data_policy never stated nor quoted, and stays closed', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
  addFormats(ajv, ['date', 'uri']);
  const validate = ajv.compile({ $defs: SCHEMA.$defs, ...SCHEMA.$defs.provider.properties.field_checks });
  assert.ok(validate({ free_limits: objSilent, data_policy: { ...objSilent, status: 'needs_account' } }), JSON.stringify(validate.errors));
  assert.ok(validate({ free_limits: limitsStated }), 'a stated free_limits check is allowed by the schema');
  assert.ok(!validate({ data_policy: { ...objSilent, status: 'stated' } }), 'data_policy is never stated');
  assert.ok(!validate({ data_policy: { ...objSilent, quote: 'We keep prompts for 30 days.' } }), 'data_policy carries no quote');
  assert.ok(!validate({ free_limit: objSilent }), 'a misspelt key still fails: the canonical schema stays closed');
  assert.ok(!validate({ data_policy: { ...objSilent, extra: 1 } }), 'a data_policy entry is a closed field_check');
  assert.match(SCHEMA.$defs.provider.properties.field_checks.properties.free_limits.description, /the note names that unit and the figure as the page gives it/);
});

test('objects (API v1): the published schema stays open and accepts the two keys', () => {
  const v1 = apiV1ProviderSchema(SCHEMA);
  assert.notEqual(v1.$defs.provider.properties.field_checks.additionalProperties, false);
  assert.ok(v1.$defs.provider.properties.field_checks.properties.free_limits && v1.$defs.provider.properties.field_checks.properties.data_policy);
});

test('objects 1: an unknown key names every field with checks', () => {
  one({ field_checks: { free_tier: objSilent } }, `acme: field_checks.free_tier is not a field with checks (one of ${CHECKABLE_FIELDS.join(', ')})`);
});

test('objects 2: a reason goes with an absent or null object, never with a recorded one', () => {
  for (const field of OBJECT_CHECK_FIELDS) {
    assert.deepEqual(errs({ field_checks: { [field]: objSilent } }), [], `${field} absent`);
    assert.deepEqual(errs({ [field]: null, field_checks: { [field]: { ...objSilent, status: 'needs_account' } } }), [], `${field} null`);
    const value = field === 'free_limits' ? LIMITS : POLICY;
    one({ [field]: value, field_checks: { [field]: objSilent } }, `acme: field_checks.${field} is source_silent, so ${field} must be absent or null (a reason never goes with a recorded value)`);
  }
});

test('objects 3: free_limits stated with no object cannot be stated', () => {
  one({ field_checks: { free_limits: limitsStated } }, 'acme: field_checks.free_limits: free_limits is null, so its check cannot be stated');
});

test('objects 4-6: a stated free_limits has the quote of its main figure, its source first and the same day', () => {
  assert.deepEqual(errs({ free_limits: LIMITS, field_checks: { free_limits: limitsStated } }), []);
  one({ free_limits: LIMITS, field_checks: { free_limits: { ...limitsStated, quote: null } } }, "acme: field_checks.free_limits is stated, so it needs the provider's sentence of the main figure in quote");
  one({ free_limits: LIMITS, field_checks: { free_limits: { ...limitsStated, sources: ['https://acme.example/faq', LIMITS.source] } } }, 'acme: field_checks.free_limits.sources[0] must be free_limits.source');
  one({ free_limits: { ...LIMITS, checked: '2026-11-01' }, field_checks: { free_limits: limitsStated } }, 'acme: field_checks.free_limits.checked must be free_limits.checked (one reading)');
});

test('objects 7: data_policy is never stated in field_checks', () => {
  one({ data_policy: POLICY, field_checks: { data_policy: { ...objSilent, status: 'stated' } } }, 'acme: field_checks.data_policy is never stated: the sentence goes in data_policy.quote');
});

test('objects 8: a one-time trial credit has no field_checks.free_limits', () => {
  one({ free_type: 'trial-credit', field_checks: { free_limits: objSilent } }, 'acme: a one-time trial credit carries no free_limits, so it has no field_checks.free_limits');
  assert.deepEqual(errs({ free_type: 'trial-credit', field_checks: { data_policy: objSilent } }), [], 'data_policy still applies to a trial credit');
});

test('objects 9: the shared rules apply to object entries', () => {
  for (const field of OBJECT_CHECK_FIELDS) {
    one({ field_checks: { [field]: { ...objSilent, checked: '2099-01-02' } } }, `acme: field_checks.${field}.checked must be a date not after today`);
    one({ field_checks: { [field]: { ...objSilent, sources: ['https://127.0.0.1/pricing'] } } }, "must be the provider's public HTTPS page");
    one({ field_checks: { [field]: { ...objSilent, note: 'the page says «no limit»' } } }, 'must not put passages between');
    one({ field_checks: { [field]: { ...objSilent, note: 'x'.repeat(301) } } }, `acme: field_checks.${field}.note must be text of 1 to 300 characters`);
    one({ field_checks: { [field]: { ...objSilent, status: 'sources_disagree', note: 'x' } } }, 'needs the two pages that disagree');
    one({ field_checks: { [field]: { ...objSilent, status: 'sources_disagree', sources: ['https://acme.example/a', 'https://acme.example/b'] } } }, 'needs a note');
    one({ field_checks: { [field]: { ...objSilent, quote: 'No limits are published.' } } }, 'a quote goes with stated only');
  }
});

test('objects: fieldCheckStatus derives stated for data_policy from its quote, and hasReceipt follows', () => {
  assert.equal(fieldCheckStatus({ data_policy: POLICY }, 'data_policy'), 'stated');
  assert.equal(hasReceipt({ data_policy: POLICY }, 'data_policy'), true);
  assert.equal(fieldCheckStatus({ data_policy: { ...POLICY, quote: null } }, 'data_policy'), 'not_checked', 'a set policy with no quote is not stated');
  assert.equal(hasReceipt({ data_policy: { ...POLICY, quote: ' ' } }, 'data_policy'), false);
  assert.equal(fieldCheckStatus({ field_checks: { data_policy: objSilent } }, 'data_policy'), 'source_silent');
  assert.equal(fieldCheckStatus({}, 'data_policy'), 'not_checked');
  assert.equal(fieldCheckStatus({ free_limits: LIMITS, field_checks: { free_limits: limitsStated } }, 'free_limits'), 'stated');
  assert.equal(hasReceipt({ free_limits: LIMITS, field_checks: { free_limits: limitsStated } }, 'free_limits'), true);
  assert.equal(hasReceipt({ free_limits: LIMITS }, 'free_limits'), false);
  const counts = fieldCheckCounts([{ data_policy: POLICY }, { data_policy: { ...POLICY, quote: null } }, { field_checks: { data_policy: objSilent } }, {}], 'data_policy');
  assert.deepEqual(counts, { stated: 1, source_silent: 1, needs_account: 0, sources_disagree: 0, not_checked: 1, unsourced: 1 });
});

test('objects: the receipts rule and its allowlist stay on flags', () => {
  assert.deepEqual(unsourcedFlagErrors({ slug: 'acme', free_limits: LIMITS, data_policy: { ...POLICY, quote: null } }, { today: TODAY, allowlist: [] }), []);
  assert.match(unsourcedAllowlistErrors([{ slug: 'acme', free_limits: LIMITS }], { allowlist: [{ slug: 'acme', field: 'free_limits', until: TODAY, reason: 'x' }] }).join('\n'), /names a provider slug and one of/);
});

test('validate (the real script): a reason on an absent free_limits and data_policy passes; a reason with a recorded object fails', () => {
  const data = structuredClone(DATA);
  const p = data.providers.find((x) => x.verified === true && x.free_limits == null && x.data_policy == null && x.free_type !== 'trial-credit');
  assert.ok(p, 'the dataset has a verified provider with neither object');
  p.field_checks = { ...p.field_checks, free_limits: { ...objSilent, note: 'The pricing page gives 200 requests per hour, a unit free_limits does not have.' }, data_policy: { ...objSilent, status: 'needs_account' } };
  const ok = runValidate(data);
  assert.equal(ok.status, 0, ok.output);
  p.free_limits = { requests_per_day: 10, source: 'https://acme.example/limits', checked: '2026-11-24' };
  const bad = runValidate(data);
  assert.notEqual(bad.status, 0, bad.output);
  assert.ok(bad.output.includes(`${p.slug}: field_checks.free_limits is source_silent, so free_limits must be absent or null`), bad.output);
});

test('fieldCheck() returns the recorded check object or null', () => {
  assert.deepEqual(fieldCheck({ field_checks: { free_limits: { status: 'x' } } }, 'free_limits'), { status: 'x' });
  assert.equal(fieldCheck({}, 'free_limits'), null);
  assert.equal(fieldCheck(null, 'free_limits'), null);
  assert.equal(fieldCheck({ field_checks: { free_limits: 'x' } }, 'free_limits'), null);
  assert.equal(fieldCheck({ field_checks: 'x' }, 'free_limits'), null);
});
