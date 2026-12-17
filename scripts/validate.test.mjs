// test comes from lib/test-part.mjs: node:test's own, unless run-tests.mjs runs this file in parts.
import { test } from './lib/test-part.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import { linkDir } from './lib/private-tree.mjs';
import { registrableDomain } from './lib/provider-summaries-data.mjs';
import { tmpFile } from './lib/tmp.mjs';
import { tierForRating, nearBoundary, MODEL_TIER_THRESHOLDS, MODEL_TIER_MIN_VOTES, MODEL_TIER_BOUNDARY_MARGIN } from './lib/model-tier.mjs';
import { providerFigures, expandFigures, injectInlineFigures, figureErrors } from './lib/figures.mjs';
import { toApiV1Provider } from './lib/api-v1.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const PROGRAMS = JSON.parse(readFileSync(join(ROOT, 'data/programs.json'), 'utf8'));
const PROGRAM_COUNT = ['startups', 'research'].reduce((count, group) => count + PROGRAMS[group].length, 0);
const VALIDATE = join(ROOT, 'scripts/validate.mjs');

// Check/error-site inventory at main 1ec1562 (source line | diagnostic/protection | evidence).
// Counting method: every check(...) and errors.push(...) call in validate.mjs, by
// source line; a helper spread (errors.push(...helper())) is one site, and the
// shared hidden-character loop is one site. Not loop iterations, not rules inside
// imported helpers (those have their own unit tests). Not a coverage percentage.
// Evidence:
// - "direct case": a fixture below reaches that line and asserts its diagnostic
//   (RULE_CASES, INTEGRITY_CASES, REPORT_CASES, REPOSITORY_CASES, UNREADABLE_CASES
//   or a named test).
// - "schema-gated": data/schema.json rejects every input this line would reject, and
//   validate exits after Ajv, so the line cannot be reached through the CLI. The
//   SCHEMA_GATED_CASES row proves the schema gate names the field; that is not
//   evidence for the hand-written line itself.
// - "redundant": the same input always also fails another line, so it cannot be isolated.
// 106 sites total: 83 direct cases; 22 schema-gated; 1 redundant;
// 0 without a dedicated direct case.
// | validate.mjs line | Diagnostic or delegated protection | Evidence |
// | --- | --- | --- |
// | 83 | top-level: version must be semver | schema-gated |
// | 84 | top-level: generated must be YYYY-MM-DD | schema-gated |
// | 91 | top-level: generated (${data.generated}) is after today in UTC (${todayUtc}) | direct case |
// | 93 | top-level: providers must be a non-empty array | schema-gated |
// | 95 | keyHostErrors: API keys stay on their pinned hosts | direct case |
// | — | (retired) generated older than the newest last_verified/added: `generated` is the release stamp now, see check-release-stamp.mjs | release-stamp.test.mjs |
// | 100 | ${id}: slug must be kebab-case | schema-gated |
// | 101 | ${id}: duplicate slug | direct case |
// | 103 | ${id}: duplicate name | direct case |
// | 106 | ${id}: name required | schema-gated |
// | 108 | ${id}: playground_url requires a non-empty docs_url | direct case |
// | 110 (added after 1ec1562; later rows shift by one) | ${id}: keys_url and keys_url_source go together and require a non-empty docs_url | direct case |
// | 112 | ${id}: ${field} must not contain control, bidirectional or zero-width characters | direct case |
// | 114 | ${id}: category must be one of ${CATEGORIES.join('/')} | schema-gated |
// | 115 | ${id}: free_type must be one of ${FREE_TYPES.join('/')} | schema-gated |
// | 116 | ${id}: free_tier required | schema-gated |
// | 117 | ${id}: verified must be boolean | schema-gated |
// | 120 | ${id}: ${f} must be true/false/null | schema-gated |
// | 122 | ${id}: commercial_ok must be true/false/null or "conditional" | schema-gated |
// | 124 | ${id}: commercial_ok is conditional, so commercial_ok_condition is required | schema-gated |
// | 126 | ${id}: commercial_ok_condition only allowed when commercial_ok is "conditional" | schema-gated |
// | 130 | ${id}: unknown modality "${m}" | schema-gated |
// | 133 | ${id}: models_free must be an array of strings or null | schema-gated |
// | 136 | ${id}: models_free must not contain control, bidirectional or zero-width characters | direct case |
// | 141 | ${id}: models_url must be the provider's public HTTPS model catalogue | direct case |
// | 150 | ${id}: free_type "${p.free_type}" belongs in category "${expected}" (got "${p.category}") | direct case |
// | 157 | ${id}: rate_limits must give a limit with a unit, or say the provider publishes none | direct case |
// | 161 | ${id}: openai_base_url must be an http(s) URL or null | direct case |
// | 162 | ${id}: openai_base_url must not contain control, bidirectional or zero-width characters | redundant: line 112 also checks openai_base_url, so the message prints twice |
// | 163 | ${id}: openai_base_url is set but openai_compatible is false | direct case |
// | 168 | ${id}: env_key must be an UPPER_SNAKE env var name | direct case |
// | 172 | ${id}: added must be YYYY-MM-DD | schema-gated |
// | 173 | ${id}: added (${p.added}) is after today in UTC (${todayUtc}) | direct case |
// | 177 | ${id}: last_probed must be YYYY-MM-DD or null | direct case |
// | 180 | ${id}: invalid probe_status | schema-gated |
// | 181 | ${id}: probe_status set but last_probed missing | direct case |
// | 187 | ${id}: is_text_llm must be true or false on every entry | schema-gated |
// | 190 | ${id}: model_tier and model_tier_source go together (both set or both null) | schema-gated |
// | 192 | ${id}: model_tier ${tier} does not match the cited rating ${src.rating} | direct case |
// | 193 | ${id}: the rated row needs at least ${MODEL_TIER_MIN_VOTES} votes | schema-gated |
// | 194 | ${id}: model_tier_source.ci must be [lower, upper] around the rating | direct case |
// | 195 | ${id}: model_tier_source.boundary must be ${nearBoundary(src.ci)} for ci ... | direct case |
// | 196 | ${id}: model_tier only applies to a text-LLM offer | direct case |
// | 197 | ${id}: a one-time trial credit is not continuous free access, so it carries no model_tier | direct case |
// | 198 | ${id}: model_tier_source.snapshot must be a date not after today in UTC | direct case |
// | 201 | ${id}: a one-time trial credit is not continuous free access, so it carries no free_limits | direct case |
// | 202 | ${id}: free_limits.checked must be a date not after today in UTC | direct case |
// | 203 | ${id}: free_limits.source must be the provider's page (http/https) | new isolated case |
// | 209 | ${id}: data_policy must state trains_on_prompts or retention | direct case |
// | 210 | ${id}: data_policy.checked must be a date not after today in UTC | direct case |
// | 211 | ${id}: data_policy.source must be the provider's public HTTPS page | direct case |
// | 215 | ${id}: data_policy.${k} must be text of 1 to ${max} characters | direct case |
// | 216 | ${id}: data_policy.${k} must not contain control, bidirectional or zero-width characters | direct case |
// | 218 | ${id}: a data_policy sentence goes with a stated part | direct case |
// | 220 | ${id}: data_policy.plan_named must be true, false or null | schema-gated |
// | 224 | fieldCheckErrors: field_checks pair with their flag (its rules: field-checks.test.mjs) | direct case |
// | 227 | publishedSpeedErrors: provider-published speed figures (its rules: published-speed.test.mjs) | direct case |
// | (added after 1ec1562, before the provider loop) | readCatalogSnapshots: a misnamed or malformed snapshot in data/external-catalogs/ (its rules: external-ids.test.mjs) | direct case |
// | (added after 1ec1562, after unsourcedFlagErrors) | externalIdErrors: an external_ids value not in the newest snapshot of its catalog (its rules: external-ids.test.mjs) | direct case |
// | 231 | ${id}: no_expiry applies only to a one-time trial credit | direct case |
// | 232 | ${id}: no_expiry and a non-null expires contradict each other | direct case |
// | 233 | ${id}: no_expiry.checked must be a date not after today in UTC | direct case |
// | 234 | ${id}: no_expiry.source must be the provider's page (http/https) | direct case |
// | 235 | ${id}: no_expiry.quote must be the passage, 1 to 300 characters | direct case |
// | 240 | ${id}: verified entry needs a YYYY-MM-DD last_verified | schema-gated |
// | 241 | ${id}: last_verified (${p.last_verified}) is after today in UTC (${todayUtc}) | direct case |
// | 242 | ${id}: verified entry needs a public HTTPS docs_url (primary source) | direct case |
// | 244 | ${id}: unverified entry must have last_verified: null | direct case |
// | 246 | ${id}: docs_url must be empty or an https:// URL | direct case |
// | 262 | programs.json: "${group}" must be a non-empty array | direct case |
// | 266 | programs/${id}: name, what and who are required | direct case |
// | 267 | programs/${id}: url must be http(s) | direct case |
// | 268 | programs/${id}: funds must be yes/partial/no | direct case |
// | 269 | programs/${id}: research entries need an audience | direct case |
// | 272 | programs.json read/parse failure | direct case |
// | 284 | gpu-compute.json: ${e.instancePath \|\| '/'} ${e.message} | direct case |
// | 285 | gpuComputeErrors: GPU offer consistency | direct case |
// | 287 | gpu-compute.json read/parse failure | direct case |
// | 303 | ${file}: ${e.instancePath \|\| '/'} ${e.message} | direct case |
// | 304 | codingToolsErrors: coding-tool offer consistency | direct case |
// | 305 | ${file}: the slug ${e.slug} is in both coding-tools files | direct case |
// | 307 | coding-tools.json read/parse failure | direct case |
// | 314 | quoteErrors: policy passages match the quote register | direct case |
// | 315 | quotes.json read/parse failure | direct case |
// | 319 | reportErrors: optional quotes report matches the register | direct case |
// | 320 | quotes-report.json read/parse failure | direct case |
// | 332 | bestPickErrors: editorial picks are current, verified providers | direct case |
// | 334 | best.json read/parse failure | direct case |
// | 350 | probe-report: probed_at must be YYYY-MM-DD | direct case |
// | 351 | probe-report: results must be an array | direct case |
// | 353 | probe-report: "${r.slug}" is not a current provider (stale entry) | direct case |
// | 354 | probe-report: duplicate slug "${r.slug}" | direct case |
// | 357 | probe-report: count (${report.count}) must equal results.length | direct case |
// | 358 | probe-report.json read/parse failure | direct case |
// | 369 | figureErrors: prose provider counts agree with the dataset | direct case |
// | 374 | editorialErrors: editorial rating consistency | direct case |
// | 375 | editorial.json read/parse failure | direct case |
// | 380 | summaryErrors: dated, provider-owned summary sources | direct case |
// | 381 | provider-summaries.json read/parse failure | direct case |
// | 387 | agreementsErrors: sponsorship disclosure consistency | direct case |
// | 388 | sponsorships.json read/parse failure | direct case |
// Added after 1ec1562 (data checks of their own; line numbers of that branch). site/index.html left the figureErrors
// sources (line 369 above).
// | 426 | not-free.json read/parse failure | direct case |
// | 427 | notFreeErrors: the not-free list is well formed and cites known providers and quotes | direct case |
// | 430 | stale-claims.json read/parse failure | direct case |
// | 431 | staleClaimErrors: every stale claim names a verified provider and resolvable evidence | direct case |
// | 435 | redirects.json read/parse failure | direct case |
// | 439 | redirectErrors: a retired URL is not built again and lands on a page the build makes | direct case |
// | 443 | publishableClientConfigs: ADVISORY-007, client configs send a key only to its pinned host | direct case |

// Each row names the rule in validate.mjs and the bad claim or inconsistent
// state it protects. The runner below mutates only that part of a fixture and
// asserts on the message validate prints.
const RULE_CASES = [
  ['generated is a UTC day, never in the future', 'a contributor date ahead of UTC', (d) => { d.generated = '2999-01-01'; }, 'top-level: generated (2999-01-01) is after today in UTC', { VALIDATE_TODAY: '2000-01-02' }],
  ['last_verified is a UTC day, never in the future', 'a verification dated after today', (d) => { const p = provider(d); p.verified = true; p.last_verified = '2999-01-01'; }, 'last_verified (2999-01-01) is after today in UTC'],
  ['added is a UTC day, never in the future', 'an entry added after today', (d) => { provider(d).added = '2999-01-01'; }, 'added (2999-01-01) is after today in UTC'],
  ['category follows free_type', 'a one-time credit listed as an ongoing free tier', (d) => { trialProvider(d).category = 'ongoing'; }, 'belongs in category "trial" (got "ongoing")'],
  ['rate_limits gives a limit unit or says none is published', 'a model list in the rate-limits field', (d) => { provider(d).rate_limits = 'Various open-weight models'; }, 'rate_limits must give a limit with a unit'],
  ['openai_base_url requires openai_compatible', 'an OpenAI endpoint on a provider marked incompatible', (d) => { provider(d).openai_compatible = false; }, 'openai_base_url is set but openai_compatible is false'],
  ['probe_status requires last_probed', 'a probe result with no probe date', (d) => { provider(d).probe_status = 'live'; provider(d).last_probed = null; }, 'probe_status set but last_probed missing'],
  ['model_tier and model_tier_source go together', 'a typed tier with no cited source', (d) => { provider(d).model_tier_source = null; }, 'model_tier_source must be object'],
  ['model_tier matches the cited rating', 'a tier that does not match its source rating', (d) => { const p = provider(d); p.model_tier = (p.model_tier + 1) % 5; }, 'does not match the cited rating'],
  ['model_tier_source has the minimum votes', 'a leaderboard rating below the vote floor', (d) => { provider(d).model_tier_source.votes = 1; }, 'model_tier_source/votes must be >= 1000'],
  ['model_tier_source.ci surrounds the rating', 'a confidence interval that excludes the rating', (d) => { const src = provider(d).model_tier_source; src.ci = [src.rating + 1, src.rating + 2]; }, 'model_tier_source.ci must be [lower, upper] around the rating'],
  ['model_tier_source.boundary matches the interval', 'a boundary flag that contradicts the interval', (d) => { provider(d).model_tier_source.boundary = !provider(d).model_tier_source.boundary; }, 'model_tier_source.boundary must be'],
  ['model_tier applies only to text LLMs', 'a ranked tier on a non-text offer', (d) => { provider(d).is_text_llm = false; }, 'model_tier only applies to a text-LLM offer'],
  ['model_tier does not apply to trial credit', 'a ranked tier on a one-time credit', (d) => { const p = trialProvider(d); p.model_tier = provider(d).model_tier; p.model_tier_source = provider(d).model_tier_source; }, 'a one-time trial credit is not continuous free access, so it carries no model_tier'],
  ['model_tier_source.snapshot is not after today', 'a source snapshot newer than the dataset', (d) => { provider(d).model_tier_source.snapshot = '2999-01-01'; }, 'model_tier_source.snapshot must be a date not after today in UTC'],
  ['free_limits does not apply to trial credit', 'published recurring limits on a one-time credit', (d) => { trialProvider(d).free_limits = { requests_per_day: 100, source: 'https://example.com/limits', checked: '2026-10-01' }; }, 'a one-time trial credit is not continuous free access, so it carries no free_limits'],
  ['free_limits.checked is not after today', 'free-limit numbers checked after the dataset date', (d) => { provider(d).free_limits = { requests_per_day: 100, source: 'https://example.com/limits', checked: '2999-01-01' }; }, 'free_limits.checked must be a date not after today in UTC'],
  ['data_policy states training or retention', 'a policy row that records no policy', (d) => { provider(d).data_policy.trains_on_prompts = null; provider(d).data_policy.retention = null; provider(d).data_policy.quote = null; }, 'data_policy must state trains_on_prompts or retention'],
  ['data_policy.checked is not after today', 'a policy checked after the dataset date', (d) => { provider(d).data_policy.checked = '2999-01-01'; }, 'data_policy.checked must be a date not after today in UTC'],
  ['data_policy text has no hidden characters', 'a copied policy sentence with a zero-width character', (d) => { provider(d).data_policy.quote = 'Prompts are not retained\u200b.'; }, 'must not contain control, bidirectional or zero-width characters'],
  ['data_policy quote goes with a stated part', 'a quote that does not say what it supports', (d) => { const p = provider(d); p.data_policy.quote = 'A policy sentence.'; p.data_policy.trains_on_prompts = null; p.data_policy.retention = null; }, 'a data_policy sentence goes with a stated part'],
  ['no_expiry applies only to trial credit', 'a no-expiry statement on an ongoing tier', (d) => { provider(d).no_expiry = { source: 'https://example.com/terms', checked: '2026-10-01', quote: 'Credits do not expire.' }; }, 'no_expiry applies only to a one-time trial credit'],
  ['no_expiry and expires do not contradict', 'a no-expiry statement beside an expiry date', (d) => { const p = trialProvider(d); p.expires = '2027-01-01'; p.no_expiry = { source: 'https://example.com/terms', checked: '2026-10-01', quote: 'Credits do not expire.' }; }, 'no_expiry and a non-null expires contradict each other'],
  ['external_ids values are ids of the newest catalog snapshot', 'a router id the catalog does not have', (d) => { provider(d).external_ids = { litellm: 'not-a-litellm-provider' }; }, 'external_ids.litellm "not-a-litellm-provider" is not in data/external-catalogs/'],
  ['no_expiry.checked is not after today', 'a no-expiry source checked after the dataset date', (d) => { trialProvider(d).no_expiry = { source: 'https://example.com/terms', checked: '2999-01-01', quote: 'Credits do not expire.' }; }, 'no_expiry.checked must be a date not after today in UTC'],
  ['verified entries have last_verified', 'a verified claim with no verification date', (d) => { provider(d).verified = true; provider(d).last_verified = null; }, 'last_verified must be string'],
  ['unverified entries have no last_verified', 'a stale verification date on an unverified row', (d) => { const p = provider(d); p.verified = false; p.last_verified = '2026-10-01'; }, 'unverified entry must have last_verified: null'],
];

// Additional rule | protects | minimal mutation | exact diagnostic.
// These fixtures pass JSON Schema first and must produce exactly one integrity
// error. Removing the named check therefore makes its case fail, even when a
// different gate could reject the same input for another reason.
const INTEGRITY_CASES = [
  ['duplicate name', 'distinct provider identities', (p, d) => { p.name = d.providers.find((row) => row.slug !== p.slug).name; }, 'duplicate name'],
  ['name hidden characters', 'visible provider labels', (p) => { p.name += '\u200b'; }, 'name must not contain control, bidirectional or zero-width characters'],
  ['docs_url hidden characters', 'unambiguous source links', (p) => { p.verified = false; p.last_verified = null; p.docs_url += '\u200b'; }, 'docs_url must not contain control, bidirectional or zero-width characters'],
  // Replacing models_free also drops the picked provider from its published_speed sample, which would raise a second issue; clear it so this case still isolates the one rule it names.
  ['models_free hidden characters', 'copyable model identifiers', (p) => { p.models_free = ['example-model\u200b']; p.published_speed = undefined; }, 'models_free must not contain control, bidirectional or zero-width characters'],
  ['env_key syntax', 'usable environment variable names', (p) => { p.openai_base_url = null; p.env_key = 'api-key'; }, 'env_key must be an UPPER_SNAKE env var name'],
  ['models_url public HTTPS', 'public model catalogues', (p) => { p.models_url = 'https://127.0.0.1/models'; }, "models_url must be the provider's public HTTPS model catalogue"],
  ['data_policy.source public HTTPS', 'public policy evidence', (p) => { p.data_policy.source = 'https://127.0.0.1/policy'; }, "data_policy.source must be the provider's public HTTPS page"],
  ['unverified docs_url scheme', 'links generated from unverified rows', (p) => { p.verified = false; p.last_verified = null; p.docs_url = p.docs_url.replace(/^https:/, 'http:'); }, 'docs_url must be empty or an https:// URL'],
  ['verified docs_url public HTTPS', 'public primary verification sources', (p) => { p.docs_url = p.docs_url.replace(/^https:/, 'http:'); }, 'verified entry needs a public HTTPS docs_url (primary source)'],
  ['duplicate slug', 'one stable identifier per provider', (p, d) => { d.providers.push({ ...structuredClone(p), name: `${p.name} (copy)` }); }, 'duplicate slug'],
  // Without env_key the key-host pin has nothing to check, so only the scheme rule sees the URL.
  ['openai_base_url scheme', 'client configs that point at an http(s) endpoint', (p) => { delete p.env_key; p.openai_base_url = 'ftp://example.com/v1'; }, 'openai_base_url must be an http(s) URL or null'],
  ['last_probed date', 'a readable live-probe date', (p) => { p.last_probed = 'yesterday'; }, 'last_probed must be YYYY-MM-DD or null'],
  // The schema's minLength accepts whitespace; only the trimmed-length rule rejects it.
  ['data_policy.quote text', 'a recorded policy sentence that says something', (p) => { p.data_policy.quote = '   '; }, 'data_policy.quote must be text of 1 to 400 characters'],
  ['data_policy.note text', 'a recorded policy condition that says something', (p) => { p.data_policy.note = '   '; }, 'data_policy.note must be text of 1 to 300 characters'],
  ['field_checks via fieldCheckErrors', 'a stated check on a flag that holds no value', (p) => { p.phone_required = null; p.field_checks = { ...p.field_checks, phone_required: { status: 'stated', checked: '2026-11-24', sources: ['https://example.com/terms'], quote: null, note: 'The terms say nothing either way.' } }; }, 'field_checks.phone_required: phone_required is null, so its check cannot be stated (use source_silent, needs_account or sources_disagree)'],
  ['published_speed via publishedSpeedErrors', 'a speed figure the cited passage does not contain', (p) => { p.published_speed[0].value = 123456; }, 'published_speed[0].quote must contain the figure 123456 as the page writes it (no rounding, no conversion)', (d) => d.providers.find((row) => row.published_speed?.length)],
  ['free_limits.source http(s)', "numbers traceable to the provider's page", (p) => { p.free_limits.source = 'ftp://example.com/limits'; }, "free_limits.source must be the provider's page (http/https)", (d) => d.providers.find((row) => row.free_limits)],
  ['no_expiry.source http(s)', "a no-expiry statement traceable to the provider's page", (p) => { p.expires = null; p.no_expiry = { source: 'ftp://example.com/terms', checked: '2026-10-01', quote: 'Credits do not expire.' }; }, "no_expiry.source must be the provider's page (http/https)", trialProvider],
  // The schema's minLength accepts whitespace; only the trimmed-length rule rejects it.
  ['no_expiry.quote text', 'a no-expiry statement that quotes the passage', (p) => { p.expires = null; p.no_expiry = { source: 'https://example.com/terms', checked: '2026-10-01', quote: '   ' }; }, 'no_expiry.quote must be the passage, 1 to 300 characters', trialProvider],
];

for (const [rule, protects, mutate, diagnostic, pick = provider] of INTEGRITY_CASES) {
  test(`validate integrity: ${rule} (${protects})`, () => {
    const data = structuredClone(DATA);
    // Mutate a later row so a duplicate name is reported on this row.
    const p = pick({ providers: [...data.providers].reverse() });
    assert.ok(p, `dataset needs a provider for the ${rule} case`);
    mutate(p, data);
    const result = runValidate(data);
    assert.equal(result.status, 1, result.output);
    assert.deepEqual(outputLines(result.output), [
      '✗ validation failed (1 issue):',
      `- ${p.slug}: ${diagnostic}`,
    ]);
  });
}

const REPORT_CASES = [
  ['probe-report.probed_at is a date', 'an unreadable probe-report date', (r) => { r.probed_at = 'today'; }, 'probe-report: probed_at must be YYYY-MM-DD'],
  ['probe-report.results is an array', 'a probe report whose results are not a list', (r) => { r.results = {}; }, 'probe-report: results must be an array'],
  // github-models was retired from the dataset on 2026-08-02; a report that still listed it hid for nine days, until
  // 2026-08-11. This row keeps a report that lists a provider no longer in the dataset failing.
  ['probe-report slugs are current providers', 'a stale provider left in the probe report', (r) => { r.results = [{ slug: 'retired-provider' }]; r.count = 1; }, 'probe-report: "retired-provider" is not a current provider'],
  ['probe-report slugs are unique', 'a duplicate provider in the probe report', (r) => { const slug = r.results[0].slug; r.results = [{ slug }, { slug }]; r.count = 2; }, (r) => `probe-report: duplicate slug "${r.results[0].slug}"`],
  ['probe-report.count equals results.length', 'a count that disagrees with the report rows', (r) => { r.count = r.results.length + 1; }, 'probe-report: count'],
];

function provider(data) {
  return data.providers.find((p) =>
    p.openai_base_url &&
    p.openai_compatible === true &&
    p.is_text_llm === true &&
    typeof p.model_tier === 'number' &&
    p.model_tier_source &&
    p.data_policy &&
    p.verified === true
  );
}

function trialProvider(data) {
  return data.providers.find((p) => p.free_type === 'trial-credit');
}

function fixtureFiles(data, report) {
  const dir = makeTmpDir('flah-validate-rules-');
  const providersFile = join(dir, 'providers.json');
  const reportFile = join(dir, 'probe-report.json');
  writeFileSync(providersFile, JSON.stringify(data));
  writeFileSync(reportFile, JSON.stringify(report));
  return [providersFile, reportFile];
}

function validReport(data) {
  // One row per slug, so a duplicate-slug fixture is not also a duplicate probe-report row.
  const slugs = [...new Set(data.providers.map((p) => p.slug))];
  return {
    probed_at: data.generated,
    count: slugs.length,
    results: slugs.map((slug) => ({ slug })),
  };
}

function runValidate(data, report = validReport(data), env = {}) {
  const [providersFile, reportFile] = fixtureFiles(data, report);
  const result = spawnSync(process.execPath, [VALIDATE, providersFile, reportFile], {
    cwd: ROOT,
    encoding: 'utf8',
    // The real clock by default: every committed date is on or before today, and the cases use far-future dates.
    env: { ...process.env, ...env },
  });
  return { ...result, output: withoutFragmentWarning(`${result.stdout}${result.stderr}`) };
}

// validate.mjs reads the checkout's own changes/unreleased/ also for a fixture, and warns about each entry with no #NNN,
// which a contributor may have before their pull request has a number. A fixture case compares its output without that
// block: the header line and the "- " lines right after it. The repository-copy cases still see it.
const FRAGMENT_WARNING = '⚠ changelog entries in changes/unreleased/ with no #NNN (add the pull request number before release):';
function withoutFragmentWarning(output) {
  const lines = output.split('\n');
  const start = lines.findIndex((line) => line.trim() === FRAGMENT_WARNING);
  if (start === -1) return output;
  let end = start + 1;
  while (end < lines.length && lines[end].trim().startsWith('- ')) end += 1;
  lines.splice(start, end - start);
  return lines.join('\n');
}

for (const [rule, protects, mutate, message, env] of RULE_CASES) {
  test(`validate rule: ${rule} (${protects})`, () => {
    const data = structuredClone(DATA);
    mutate(data);
    const result = runValidate(data, validReport(data), env);
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, new RegExp(escapeRegExp(message)));
  });
}

for (const [rule, protects, mutate, message] of REPORT_CASES) {
  test(`validate rule: ${rule} (${protects})`, () => {
    const data = structuredClone(DATA);
    const report = validReport(data);
    mutate(report);
    const result = runValidate(data, report);
    assert.notEqual(result.status, 0, result.output);
    const expected = typeof message === 'function' ? message(report) : message;
    assert.match(result.output, new RegExp(escapeRegExp(expected)));
  });
}

test('playground_url accepts HTTPS and remains optional', () => {
  const data = structuredClone(DATA);
  const p = provider(data);
  p.playground_url = 'https://example.com/playground?model=a&mode=b';
  const present = runValidate(data);
  assert.equal(present.status, 0, present.output);
  delete p.playground_url;
  const absent = runValidate(data);
  assert.equal(absent.status, 0, absent.output);
});

test('playground_url rejects invalid present values', () => {
  for (const value of ['http://example.com/playground', 'ftp://example.com/playground', 'javascript:alert(1)', '/playground', '', 'not a URI', null, 7, {}]) {
    const data = structuredClone(DATA);
    const p = provider(data);
    p.playground_url = value;
    const result = runValidate(data);
    assert.notEqual(result.status, 0, `${JSON.stringify(value)}: ${result.output}`);
    assert.ok(result.output.includes(`/providers/${data.providers.indexOf(p)}/playground_url`), result.output);
  }
});

test('playground_url requires non-empty docs_url on unverified rows', () => {
  const data = structuredClone(DATA);
  // Its API and summary sources share a domain, keeping empty-doc controls
  // independent of the existing provider-summary ownership rule.
  const p = data.providers.find((row) => row.slug === 'groq');
  p.verified = false;
  p.last_verified = null;
  // keys_url has its own docs_url rule (tested below); keep this case about playground_url alone
  delete p.keys_url;
  delete p.keys_url_source;
  p.playground_url = 'https://example.com/playground';
  const accepted = runValidate(data);
  assert.equal(accepted.status, 0, accepted.output);

  for (const docs of ['', '   ']) {
    const invalid = structuredClone(data);
    invalid.providers.find((row) => row.slug === p.slug).docs_url = docs;
    const rejected = runValidate(invalid);
    assert.notEqual(rejected.status, 0, rejected.output);
    assert.ok(rejected.output.includes(`${p.slug}: playground_url requires a non-empty docs_url`), rejected.output);
  }

  const missing = structuredClone(data);
  delete missing.providers.find((row) => row.slug === p.slug).docs_url;
  const rejectedMissing = runValidate(missing);
  assert.notEqual(rejectedMissing.status, 0, rejectedMissing.output);
  assert.ok(rejectedMissing.output.includes(`/providers/${data.providers.indexOf(p)}/docs_url must have required property 'docs_url'`), rejectedMissing.output);

  delete p.playground_url;
  p.docs_url = '';
  const noPlayground = runValidate(data);
  assert.equal(noPlayground.status, 0, noPlayground.output);
});

test('keys_url accepts HTTPS with its source and remains optional', () => {
  const data = structuredClone(DATA);
  const p = provider(data);
  p.keys_url = 'https://example.com/keys?tab=api&new=1';
  p.keys_url_source = 'https://example.com/docs/quickstart';
  const present = runValidate(data);
  assert.equal(present.status, 0, present.output);
  delete p.keys_url;
  delete p.keys_url_source;
  const absent = runValidate(data);
  assert.equal(absent.status, 0, absent.output);
});

test('keys_url and keys_url_source reject invalid present values', () => {
  for (const field of ['keys_url', 'keys_url_source']) {
    for (const value of ['http://example.com/keys', 'javascript:alert(1)', '/keys', '', null, 7]) {
      const data = structuredClone(DATA);
      const p = provider(data);
      p.keys_url = 'https://example.com/keys';
      p.keys_url_source = 'https://example.com/docs';
      p[field] = value;
      const result = runValidate(data);
      assert.notEqual(result.status, 0, `${field}=${JSON.stringify(value)}: ${result.output}`);
      assert.ok(result.output.includes(`/providers/${data.providers.indexOf(p)}/${field}`), result.output);
    }
  }
});

test('keys_url needs its source, the source needs keys_url, and both need a non-empty docs_url', () => {
  const message = (p) => `${p.slug}: keys_url and keys_url_source go together and require a non-empty docs_url`;
  for (const only of ['keys_url', 'keys_url_source']) {
    const data = structuredClone(DATA);
    const p = provider(data);
    delete p.keys_url;
    delete p.keys_url_source;
    p[only] = 'https://example.com/keys';
    const rejected = runValidate(data);
    assert.notEqual(rejected.status, 0, rejected.output);
    assert.ok(rejected.output.includes(message(p)), rejected.output);
  }
  const data = structuredClone(DATA);
  const p = data.providers.find((row) => row.slug === 'groq');
  p.verified = false;
  p.last_verified = null;
  p.keys_url = 'https://example.com/keys';
  p.keys_url_source = 'https://example.com/docs';
  p.docs_url = '  ';
  const rejected = runValidate(data);
  assert.notEqual(rejected.status, 0, rejected.output);
  assert.ok(rejected.output.includes(message(p)), rejected.output);
});

test('the fixture harness leaves a valid fixture valid', () => {
  const data = structuredClone(DATA);
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
});

function noteSourceFixture({ structuredDomain = 'notes-source-test.example.com', sourceDomains = {}, notes }) {
  const data = structuredClone(DATA);
  const p = data.providers.find((row) => !row.env_key && row.data_policy && row.free_limits && row.field_checks);
  assert.ok(p, 'dataset needs a provider without a pinned API key and with structured sources');
  for (const row of data.providers) row.notes = '';
  const domains = {
    docs: structuredDomain,
    models: structuredDomain,
    dataPolicy: structuredDomain,
    freeLimits: structuredDomain,
    fieldChecks: structuredDomain,
    ...sourceDomains,
  };
  p.docs_url = `https://docs.${domains.docs}/`;
  p.models_url = `https://models.${domains.models}/`;
  p.data_policy.source = `https://policy.${domains.dataPolicy}/`;
  p.free_limits.source = `https://limits.${domains.freeLimits}/`;
  for (const check of Object.values(p.field_checks)) check.sources = [`https://checks.${domains.fieldChecks}/`];
  p.notes = notes;
  return { data, provider: p };
}

test('validate notes source warning accepts sibling subdomains from structured sources', () => {
  const { data } = noteSourceFixture({ notes: 'See https://api.notes-source-test.example.com/guide.' });
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /notes source-host warnings/);
});

test('validate notes source warning handles two-part public suffixes', () => {
  const { data } = noteSourceFixture({
    structuredDomain: 'notes-source-test.co.uk',
    notes: 'See https://api.notes-source-test.co.uk/guide.',
  });
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /notes source-host warnings/);
});

test('validate notes source warning checks every structured source field', () => {
  const sourceDomains = {
    docs: 'docs-source.com',
    models: 'models-source.net',
    dataPolicy: 'policy-source.org',
    freeLimits: 'limits-source.io',
    fieldChecks: 'checks-source.dev',
  };
  const notes = Object.values(sourceDomains).map((domain) => `https://api.${domain}/guide`).join(' ');
  const { data } = noteSourceFixture({ sourceDomains, notes });
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /notes source-host warnings/);
});

test('validate notes source warning is advisory and sorts providers and URLs', () => {
  const { data, provider } = noteSourceFixture({
    notes: 'See https://z.third-party.test/article and https://a.third-party.test/article.',
  });
  const secondProvider = data.providers.find((row) => row.slug === 'google-gemini');
  assert.ok(secondProvider && secondProvider !== provider, 'dataset needs a second provider for warning ordering');
  secondProvider.notes = 'See https://b.third-party.test/article';
  data.providers.reverse();
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  const lines = outputLines(result.output, { notes: true });
  assert.equal(lines[0], '⚠ notes source-host warnings (2 providers):');
  assert.deepEqual(lines.slice(1, 3), [
    `- ${provider.slug}: https://a.third-party.test/article (host a.third-party.test is not covered by structured source domains: example.com)`,
    `- ${provider.slug}: https://z.third-party.test/article (host z.third-party.test is not covered by structured source domains: example.com)`,
  ]);
  assert.ok(lines[3].startsWith(`- ${secondProvider.slug}: https://b.third-party.test/article (host b.third-party.test is not covered by structured source domains:`), lines[3]);
  assert.equal(lines[4], `✓ valid — ${data.providers.length} providers (dataset v${data.version}) + ${PROGRAM_COUNT} credit programs.`);
});

test('validate notes source warning rejects lookalike suffixes', () => {
  const { data, provider } = noteSourceFixture({
    notes: 'See https://notes-source-test.example.com.attacker.test/article.',
  });
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, new RegExp(escapeRegExp(`${provider.slug}: https://notes-source-test.example.com.attacker.test/article`)));
});

test('validate notes source warning ignores malformed and non-HTTP URLs and preserves clean output', () => {
  const { data } = noteSourceFixture({ notes: 'ftp://third-party.test/article https://[ malformed https://' });
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(outputLines(result.output), [
    `✓ valid — ${data.providers.length} providers (dataset v${data.version}) + ${PROGRAM_COUNT} credit programs.`,
  ]);
});

const CITATION_ADVICE = "Cite the provider's own page, or say in the pull request why another page is the official source.";

// A provider whose every citation source is on its own docs_url domain, so a case changes one source and sees only that line.
function citationSourceFixture() {
  const data = structuredClone(DATA);
  const p = data.providers.find((row) => !row.env_key && row.data_policy && row.free_limits && row.field_checks && row.docs_url);
  assert.ok(p, 'dataset needs a provider without a pinned API key and with structured sources');
  const official = registrableDomain(new URL(p.docs_url).hostname);
  const own = `https://${official}/terms`;
  p.data_policy.source = own;
  p.free_limits.source = own;
  for (const check of Object.values(p.field_checks)) check.sources = [own];
  for (const field of ['no_expiry', 'anonymous_access']) if (p[field]) p[field].source = own;
  for (const entry of p.published_speed ?? []) entry.source = own;
  if (p.keys_url_source) p.keys_url_source = own;
  return { data, provider: p, official };
}

const citationLinesOf = (output, slug) => outputLines(output, { citations: true }).filter((line) => line.startsWith(`- ${slug}: `));

test('validate citation warning accepts sources on the provider domain and its subdomains', () => {
  const { data, provider: p, official } = citationSourceFixture();
  p.data_policy.source = `https://legal.${official}/privacy`;
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(citationLinesOf(result.output, p.slug), []);
});

test('validate citation warning names the provider, field and URL of a source on another domain, and exits 0', () => {
  const { data, provider: p } = citationSourceFixture();
  p.free_limits.source = 'https://blog.third-party.test/limits';
  const [flag] = Object.keys(p.field_checks);
  p.field_checks[flag].sources = ['https://mirror.third-party.test/terms'];
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  const official = [p.docs_url, p.models_url, p.keys_url, p.openai_base_url, p.playground_url]
    .filter((url) => typeof url === 'string' && /^https?:/.test(url)).map((url) => registrableDomain(new URL(url).hostname));
  const domains = [...new Set(official)].sort().join(', ');
  assert.deepEqual(citationLinesOf(result.output, p.slug), [
    `- ${p.slug}: free_limits.source: https://blog.third-party.test/limits (host blog.third-party.test is not on the provider's official domains: ${domains})`,
    `- ${p.slug}: field_checks.${flag}.sources[0]: https://mirror.third-party.test/terms (host mirror.third-party.test is not on the provider's official domains: ${domains})`,
  ]);
  const lines = outputLines(result.output, { citations: true });
  assert.match(lines.find((line) => line.startsWith('⚠ citation')), /^⚠ citation source-host warnings \(\d+ providers?\):$/);
  assert.equal(lines.at(-2), CITATION_ADVICE);
  assert.equal(lines.at(-1), `✓ valid — ${data.providers.length} providers (dataset v${data.version}) + ${PROGRAM_COUNT} credit programs.`);
});

test('validate citation warning skips a provider with no official domain', () => {
  const { data, provider: p } = citationSourceFixture();
  p.verified = false;
  p.last_verified = null;
  p.docs_url = '';
  for (const field of ['models_url', 'keys_url', 'keys_url_source', 'playground_url']) delete p[field];
  p.openai_base_url = null;
  p.free_limits.source = 'https://blog.third-party.test/limits';
  const result = runValidate(data);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(citationLinesOf(result.output, p.slug), []);
});

test('validate accepts conditional commercial use only with a non-empty condition', () => {
  const valid = structuredClone(DATA);
  const conditional = provider(valid);
  conditional.commercial_ok = 'conditional';
  conditional.commercial_ok_condition = 'Only models whose licences permit commercial use.';
  const accepted = runValidate(valid);
  assert.equal(accepted.status, 0, accepted.output);

  const missing = structuredClone(valid);
  delete provider(missing).commercial_ok_condition;
  const rejectedMissing = runValidate(missing);
  assert.notEqual(rejectedMissing.status, 0, rejectedMissing.output);
  assert.match(rejectedMissing.output, /commercial_ok_condition/);

  const misplaced = structuredClone(DATA);
  provider(misplaced).commercial_ok = true;
  provider(misplaced).commercial_ok_condition = 'This must not accompany true.';
  const rejectedMisplaced = runValidate(misplaced);
  assert.notEqual(rejectedMisplaced.status, 0, rejectedMisplaced.output);
  assert.match(rejectedMisplaced.output, /commercial_ok_condition/);
});

test('validate rejects an OpenAI-compatible endpoint outside the API key host pin', () => {
  const data = structuredClone(DATA);
  const p = data.providers.find((row) => row.env_key && row.openai_base_url);
  assert.ok(p, 'dataset needs a provider with a pinned API key and OpenAI-compatible endpoint');
  const pinnedHost = new URL(p.openai_base_url).hostname;

  const valid = runValidate(data);
  assert.equal(valid.status, 0, valid.output);

  p.openai_base_url = 'https://untrusted.example/v1';
  const rejected = runValidate(data);
  assert.equal(rejected.status, 1, rejected.output);
  assert.deepEqual(outputLines(rejected.output), [
    '✗ validation failed (1 issue):',
    `- ${p.slug}: ${p.env_key} may only be sent to ${pinnedHost}, not untrusted.example`,
  ]);
});

test('validate rule: an unreadable probe report is reported, not thrown', () => {
  const data = structuredClone(DATA);
  const [providersFile, reportFile] = fixtureFiles(data, validReport(data));
  writeFileSync(reportFile, '{');
  const result = spawnSync(process.execPath, [VALIDATE, providersFile, reportFile], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.deepEqual(outputLines(`${result.stdout}${result.stderr}`), ['✗ validation failed (1 issue):', `- probe-report.json: ${jsonParseMessage('{')}`]);
});

// Schema-gated sites: data/schema.json rejects these inputs before any hand-written
// check runs, so the hand-written duplicate in validate.mjs cannot be reached
// through the CLI (validate exits after Ajv). These cases prove the gate that does
// fire names the field; they are NOT evidence for the later hand-written line.
// rule | mutation | JSON pointer the schema must name (relative to the provider for per-provider rows).
const SCHEMA_GATED_CASES = [
  ['version semver', (d) => { d.version = 'v2'; }, '/version'],
  ['generated date', (d) => { d.generated = 'today'; }, '/generated'],
  ['providers non-empty', (d) => { d.providers = []; }, '/providers'],
  ['slug kebab-case', (d, p) => { p.slug = 'Not_Kebab'; }, 'slug'],
  ['name required', (d, p) => { p.name = ''; }, 'name'],
  ['category enum', (d, p) => { p.category = 'forever'; }, 'category'],
  ['free_type enum', (d, p) => { p.free_type = 'forever'; }, 'free_type'],
  ['free_tier required', (d, p) => { p.free_tier = ''; }, 'free_tier'],
  ['verified boolean', (d, p) => { p.verified = 'yes'; }, 'verified'],
  ['tri-state flags', (d, p) => { p.phone_required = 'maybe'; }, 'phone_required'],
  ['commercial_ok value', (d, p) => { p.commercial_ok = 'sometimes'; }, 'commercial_ok'],
  ['conditional needs a condition', (d, p) => { p.commercial_ok = 'conditional'; p.commercial_ok_condition = null; }, 'commercial_ok_condition'],
  ['condition only when conditional', (d, p) => { p.commercial_ok = true; p.commercial_ok_condition = 'Only some models.'; }, 'commercial_ok_condition'],
  ['modality enum', (d, p) => { p.modalities = ['smell']; }, 'modalities/0'],
  ['models_free strings', (d, p) => { p.models_free = [7]; }, 'models_free/0'],
  ['added date', (d, p) => { p.added = 'soon'; }, 'added'],
  ['probe_status enum', (d, p) => { p.probe_status = 'up'; }, 'probe_status'],
  ['is_text_llm required', (d, p) => { delete p.is_text_llm; }, 'is_text_llm'],
  ['model_tier with model_tier_source', (d, p) => { p.model_tier_source = null; }, 'model_tier_source'],
  ['model_tier_source vote floor', (d, p) => { p.model_tier_source.votes = 1; }, 'model_tier_source/votes'],
  ['data_policy.plan_named boolean', (d, p) => { p.data_policy.plan_named = 'yes'; }, 'data_policy/plan_named'],
  ['verified last_verified date', (d, p) => { p.last_verified = 'soon'; }, 'last_verified'],
];

for (const [rule, mutate, pointer] of SCHEMA_GATED_CASES) {
  test(`validate schema gate: ${rule}`, () => {
    const data = structuredClone(DATA);
    const p = provider(data);
    const where = pointer.startsWith('/') ? pointer : `/providers/${data.providers.indexOf(p)}/${pointer}`;
    mutate(data, p);
    const result = runValidate(data);
    assert.equal(result.status, 1, result.output);
    const lines = outputLines(result.output);
    assert.match(lines[0], /^✗ schema validation failed/, result.output);
    assert.ok(lines.slice(1).some((line) => line.startsWith(`- schema: ${where} `)), result.output);
  });
}

// Whole-repository sites: these checks read fixed paths under the repository root
// (and gpu-compute, coding-tools, quotes and best.json are skipped for fixture
// paths), so these cases run a copy of validate.mjs from a copy of every file it
// reads. Each mutation touches one file and must produce exactly the listed issues.
function repositoryCopy() {
  const root = makeTmpDir('flah-validate-repo-');
  cpSync(VALIDATE, join(root, 'scripts/validate.mjs'));
  cpSync(join(ROOT, 'scripts/generated-targets.mjs'), join(root, 'scripts/generated-targets.mjs'));
  cpSync(join(ROOT, 'scripts/lib'), join(root, 'scripts/lib'), { recursive: true, filter: (src) => !src.endsWith('.test.mjs') });
  cpSync(join(ROOT, 'data'), join(root, 'data'), { recursive: true });
  for (const file of readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md'))) cpSync(join(ROOT, 'docs', file), join(root, 'docs', file));
  for (const file of ['README.md', 'CONTRIBUTING.md', 'GOVERNANCE.md']) cpSync(join(ROOT, file), join(root, file));
  // ajv resolves from the copy's own node_modules: a junction (no privileges needed on Windows), a copy if even that fails.
  linkDir(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  return root;
}

// The CI of a pull request sets GITHUB_EVENT_NAME and GITHUB_REF; a case sees them only when it passes them in `env`.
function runRepositoryCopy(edit = () => {}, env = {}) {
  const root = repositoryCopy();
  const editJson = (file, mutate) => {
    const path = join(root, 'data', file);
    const value = JSON.parse(readFileSync(path, 'utf8'));
    mutate(value);
    writeFileSync(path, JSON.stringify(value));
  };
  edit({ root, editJson, writeData: (file, text) => writeFileSync(join(root, 'data', file), text) });
  const { GITHUB_EVENT_NAME, GITHUB_REF, ...base } = process.env;
  const result = spawnSync(process.execPath, [join(root, 'scripts/validate.mjs')], { cwd: root, encoding: 'utf8', env: { ...base, ...env } });
  return { ...result, output: `${result.stdout}${result.stderr}` };
}

test('the repository copy validates unchanged (control for the whole-repository cases)', () => {
  const result = runRepositoryCopy();
  assert.equal(result.status, 0, result.output);
});

test('validate repository: a malformed external catalog snapshot fails on its own line', () => {
  const result = runRepositoryCopy(({ writeData }) => writeData('external-catalogs/litellm-2999-01-01.json', '{'));
  assert.equal(result.status, 1, result.output);
  assert.ok(outputLines(result.output).some((line) => line.startsWith('- data/external-catalogs/litellm-2999-01-01.json: ')), result.output);
});

test('validate repository: a quotes.json entry on another domain is a citation warning, not a failure', () => {
  const quotes = JSON.parse(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8')).entries;
  const entry = quotes.find((e) => e.kind === 'note_passage');
  assert.ok(entry, 'quotes.json needs a note_passage entry');
  const url = 'https://mirror.third-party.test/page';
  const result = runRepositoryCopy(({ editJson }) => editJson('quotes.json', (f) => { f.entries.find((e) => e.id === entry.id).source_url = url; }));
  assert.equal(result.status, 0, result.output);
  const lines = outputLines(result.output, { citations: true });
  assert.ok(lines.some((line) => line.startsWith(`- ${entry.slug}: quotes.json ${entry.id}: ${url} (host mirror.third-party.test is not on the provider's official domains: `)), result.output);
  assert.ok(lines.includes(CITATION_ADVICE), result.output);
});

// RELEASING.md rule 5 as a warning: an unreleased changelog entry with no #NNN is named, and validation still passes.
test('validate repository: a changelog fragment entry with no #NNN is a warning, not a failure', () => {
  const result = runRepositoryCopy(({ root }) => {
    mkdirSync(join(root, 'changes/unreleased'), { recursive: true });
    writeFileSync(join(root, 'changes/unreleased/no-number.md'), '### Added\n\n- Something new without a number.\n- Something cited (#12).\n');
  });
  assert.equal(result.status, 0, result.output);
  const lines = outputLines(result.stderr);
  assert.deepEqual(lines, ['⚠ changelog entries in changes/unreleased/ with no #NNN (add the pull request number before release):', '- no-number.md: Something new without a number.…']);
  assert.match(result.stdout, /^✓ valid — /m);
});

// In a pull request's CI, actions/checkout makes a merge commit (HEAD^1 is the base branch): the warning names the exact
// entry with the pull request's number, also as a GitHub annotation, and validation still passes.
function pullRequestCopy(change) {
  return ({ root }) => {
    const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env,
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.com', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.com' } });
    mkdirSync(join(root, 'changes/unreleased'), { recursive: true });
    writeFileSync(join(root, 'changes/unreleased/older.md'), '### Added\n\n- An older entry without a number.\n');
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    git('switch', '-q', '-c', 'contribution');
    change(root);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'contribution');
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', 'contribution', '-m', 'Merge contribution into main');
  };
}
const PR_ENV = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/4321/merge' };

test('validate repository: in a pull request, an entry with no #NNN is told with its number, as a warning annotation', () => {
  const result = runRepositoryCopy(pullRequestCopy((root) => {
    writeFileSync(join(root, 'changes/unreleased/mine.md'), '### Fixed\n\n- Fixed 100% of the thing.\n');
  }), PR_ENV);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(outputLines(result.stdout).filter((l) => l.startsWith('::')), ['::warning title=Changelog fragment::In changes/unreleased/mine.md, write the entry as: - Fixed 100%25 of the thing (#4321).']);
  assert.deepEqual(outputLines(result.stderr), [
    '⚠ changelog entries of this pull request with no #NNN; write them exactly like this:', 'changes/unreleased/mine.md:', '- Fixed 100% of the thing (#4321).',
    '⚠ changelog entries in changes/unreleased/ with no #NNN (add the pull request number before release):', '- older.md: An older entry without a number.…',
  ]);
  assert.doesNotMatch(result.output, /::error/);
  assert.match(result.stdout, /^✓ valid — /m);
});

test('validate repository: in a pull request, a data change with no fragment is told the fragment to add', () => {
  const result = runRepositoryCopy(pullRequestCopy((root) => {
    writeFileSync(join(root, 'data/programs.json'), readFileSync(join(root, 'data/programs.json'), 'utf8') + '\n');
  }), PR_ENV);
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(outputLines(result.stdout).filter((l) => l.startsWith('::')), [
    '::warning title=Changelog fragment::This pull request changes data/ and adds no changelog fragment: add changes/unreleased/pr-4321.md with a "### Changed" heading, a blank line and "- <one line on what changed for users> (#4321)."',
    '::warning title=Changelog fragment::A change users would not notice needs no fragment.',
  ]);
  // Outside a pull request (a push to main) the same repository prints only the generic warning.
  const push = runRepositoryCopy(pullRequestCopy(() => {}), { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' });
  assert.equal(push.status, 0, push.output);
  assert.doesNotMatch(push.output, /::warning|#4321/);
});

// rule | protects | edit of the copy | exact issues, in order.
const REPOSITORY_CASES = [
  ['programs groups non-empty', 'both credit-program sections listed', ({ editJson }) => editJson('programs.json', (f) => { f.research = []; }), ['programs.json: "research" must be a non-empty array']],
  ['programs name, what and who', 'a program card that says what it is and who it is for', ({ editJson }) => editJson('programs.json', (f) => { delete f.startups[0].what; }), (f) => [`programs/${f.startups[0].name}: name, what and who are required`]],
  ['programs url http(s)', 'program links a browser can open', ({ editJson }) => editJson('programs.json', (f) => { f.startups[0].url = 'ftp://example.com/apply'; }), (f) => [`programs/${f.startups[0].name}: url must be http(s)`]],
  ['programs funds value', 'a known funding label', ({ editJson }) => editJson('programs.json', (f) => { f.startups[0].funds = 'maybe'; }), (f) => [`programs/${f.startups[0].name}: funds must be yes/partial/no`]],
  ['research programs audience', 'research programs say who may apply', ({ editJson }) => editJson('programs.json', (f) => { delete f.research[0].audience; }), (f) => [`programs/${f.research[0].name}: research entries need an audience`]],
  ['gpu-compute schema', 'GPU offers in the documented shape', ({ editJson }) => editJson('gpu-compute.json', (f) => { f.entries[0].unexpected = true; }), ['gpu-compute.json: /entries/0 must NOT have additional properties']],
  ['gpuComputeErrors', 'one card per GPU offer', ({ editJson }) => editJson('gpu-compute.json', (f) => { f.entries.push(structuredClone(f.entries[0])); }), (f) => [`gpu-compute/${f.entries[0].slug}: duplicate slug`]],
  ['coding-tools schema', 'coding-tool offers in the documented shape', ({ editJson }) => editJson('coding-tools.json', (f) => { f.entries[0].unexpected = true; }), ['coding-tools.json: /entries/0 must NOT have additional properties']],
  ['codingToolsErrors', 'visible coding-tool names', ({ editJson }) => editJson('coding-tools.json', (f) => { f.entries[0].name += '​'; }), (f) => [`coding-tools/${f.entries[0].slug}: name must not contain control, bidirectional or zero-width characters`]],
  ['coding-tools slug in one file', 'a tool listed once across both coding-tools files', ({ root, editJson }) => {
    const first = JSON.parse(readFileSync(join(root, 'data/coding-tools.json'), 'utf8')).entries[0];
    editJson('coding-tools-own-key.json', (f) => { f.entries.push(first); });
  }, (f) => [`coding-tools-own-key.json: the slug ${f.entries[0].slug} is in both coding-tools files`]],
  ['quoteErrors', 'every quoted policy sentence in the register', ({ editJson }) => editJson('quotes.json', (f) => { f.entries = f.entries.filter((e) => !(e.kind === 'sentence' && e.slug === firstQuoted())); }), () => [`${firstQuoted()}: the quote of its data_policy has no sentence entry in quotes.json`]],
  ['reportErrors', 'a quotes report whose summary matches its rows', ({ editJson }) => editJson('quotes-report.json', (f) => { f.summary.total += 1; }), ['quotes-report.json: summary.total does not match the results']],
  ['bestPickErrors', 'a provider ranks once', ({ editJson }) => editJson('best.json', (f) => { f.entries.push({ ...f.entries[0] }); }), (f) => [`data/best.json lists ${f.entries[0].slug} more than once — a provider can only rank once`]],
  ['figureErrors', 'prose counts that match the dataset', ({ root }) => writeFileSync(join(root, 'docs', 'zz-validate-test.md'), 'We list 3 verified providers.\n'), () => [`docs/zz-validate-test.md: says "3 verified providers" but data/providers.json has ${DATA.providers.filter((p) => p.verified).length} verified providers — use {verified} or a FIG marker so the build derives it`]],
  ['editorialErrors', 'ratings only for listed providers', ({ editJson }) => editJson('editorial.json', (f) => { f.ratings['no-such-provider'] = { score: 15, note: '' }; }), ['data/editorial.json rates unknown provider "no-such-provider"']],
  ['summaryErrors', 'a versioned summaries file', ({ editJson }) => editJson('provider-summaries.json', (f) => { f.version = ''; }), ['provider-summaries.json: version must be a non-empty string']],
  ['agreementsErrors', 'a sponsorships file in a known format', ({ editJson }) => editJson('sponsorships.json', (f) => { f.version = 2; }), ['version must be 1']],
  // Data checks of the editorial files.
  ['notFreeErrors', 'a not-free page that explains its alternatives', ({ editJson }) => editJson('not-free.json', (f) => { f.alternatives_note = ''; }), ['data/not-free.json: alternatives_note: a sentence']],
  ['staleClaimErrors', 'a stale claim dated the day it was noted', ({ editJson }) => editJson('stale-claims.json', (f) => { f.claims[0].noted = 'soon'; }), (f) => [`stale-claims.json: claims[0] (${f.claims[0].slug}): noted must be YYYY-MM-DD`]],
  ['redirectErrors', 'a retired URL that lands on a page the build makes', ({ editJson }) => editJson('redirects.json', (f) => { f.redirects['/p/zz-retired'] = '/nowhere/'; }), ['data/redirects.json: /p/zz-retired → /nowhere/: the target is not a page the build makes']],
];

for (const [rule, protects, edit, expected] of REPOSITORY_CASES) {
  test(`validate repository: ${rule} (${protects})`, () => {
    const result = runRepositoryCopy(edit);
    assert.equal(result.status, 1, result.output);
    const issues = typeof expected === 'function' ? expected(originalFileFor(rule)) : expected;
    assert.deepEqual(outputLines(result.output), [`✗ validation failed (${issues.length} issue${issues.length > 1 ? 's' : ''}):`, ...issues.map((issue) => `- ${issue}`)]);
  });
}

// ADVISORY-007: the key-host pin (keyHostErrors) reports the provider, and the guard dataset.mjs runs before it writes the
// client configs (publishableClientConfigs) reports that the build would refuse them. Its message spans two lines, so it is a test of its own.
test('validate repository: publishableClientConfigs (ADVISORY-007: client configs send a key only to its pinned host)', () => {
  const p = clientConfigProvider(DATA);
  const result = runRepositoryCopy(({ editJson }) => editJson('providers.json', (f) => { clientConfigProvider(f).openai_base_url = 'https://untrusted.example/v1'; }));
  assert.equal(result.status, 1, result.output);
  const pin = `${p.slug}: ${p.env_key} may only be sent to ${new URL(p.openai_base_url).hostname}, not untrusted.example`;
  assert.deepEqual(outputLines(result.output), [
    '✗ validation failed (2 issues):',
    `- ${pin}`,
    '- refusing to publish client configs, a key points at a host that is not pinned:',
    pin,
  ]);
});

// An unreadable file is one reported issue, not a crash. quotes-report.json is
// checked against quotes.json, so a broken register is reported twice.
const UNREADABLE_CASES = [
  ['programs.json', ['programs.json']],
  ['gpu-compute.json', ['gpu-compute.json']],
  ['coding-tools.json', ['coding-tools.json']],
  ['quotes.json', ['quotes.json', 'quotes-report.json']],
  ['quotes-report.json', ['quotes-report.json']],
  ['best.json', ['best.json']],
  ['editorial.json', ['editorial.json']],
  ['provider-summaries.json', ['provider-summaries.json']],
  ['sponsorships.json', ['sponsorships.json']],
  ['not-free.json', ['data/not-free.json']],
  ['stale-claims.json', ['data/stale-claims.json']],
  ['redirects.json', ['data/redirects.json']],
];

for (const [file, labels] of UNREADABLE_CASES) {
  test(`validate repository: an unreadable ${file} is reported`, () => {
    const result = runRepositoryCopy(({ writeData }) => writeData(file, '{'));
    assert.equal(result.status, 1, result.output);
    assert.deepEqual(outputLines(result.output), [`✗ validation failed (${labels.length} issue${labels.length > 1 ? 's' : ''}):`, ...labels.map((label) => `- ${label}: ${jsonParseMessage('{')}`)]);
  });
}

// The committed file a repository case edits, read before the edit, for diagnostics that name an entry.
function originalFileFor(rule) {
  const file = {
    'programs name, what and who': 'programs.json', 'programs url http(s)': 'programs.json', 'programs funds value': 'programs.json', 'research programs audience': 'programs.json',
    gpuComputeErrors: 'gpu-compute.json', codingToolsErrors: 'coding-tools.json', 'coding-tools slug in one file': 'coding-tools.json', bestPickErrors: 'best.json',
    staleClaimErrors: 'stale-claims.json',
  }[rule];
  return file ? JSON.parse(readFileSync(join(ROOT, 'data', file), 'utf8')) : null;
}

// The first provider that gets a client config (lib/client-config.mjs): verified, OpenAI-compatible, with a base URL and an env_key.
function clientConfigProvider(data) {
  return data.providers.find((p) => p.verified === true && p.openai_compatible === true && p.openai_base_url && p.env_key);
}

// The first provider whose data_policy quote has a sentence entry in the register.
function firstQuoted() {
  return DATA.providers.find((p) => p.data_policy?.quote).slug;
}

const isNotesWarning = (line) => line.startsWith('⚠ notes source-host warnings') || line.includes(' is not covered by structured source domains: ');
const isCitationWarning = (line) => line.startsWith('⚠ citation source-host warnings') || line.includes(" is not on the provider's official domains: ") || line === CITATION_ADVICE;

// The output lines without the advisory warnings, or with the kinds asked for ({ notes: true }, { citations: true }).
function outputLines(output, { notes = false, citations = false } = {}) {
  const lines = output.trim().split(/\r?\n/).map((line) => line.trim());
  return lines.filter((line) => (notes || !isNotesWarning(line)) && (citations || !isCitationWarning(line)));
}

function jsonParseMessage(text) {
  try { JSON.parse(text); } catch (error) { return error.message; }
  throw new Error(`${text} parsed`);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------- moved from scripts/build.test.mjs when the website left this repository (#1280) ----------
// In a block of their own: these cases read data/providers.json by path (DATA) and run the real validate.mjs on a
// mutated copy, where the cases above work on the parsed dataset.
{
const DATA = join(ROOT, 'data/providers.json');
const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'pipe' });
const exitOk = (args) => {
  try {
    run(args);
    return true;
  } catch {
    return false;
  }
};

// Runs validate.mjs on a mutated copy of the dataset (removed when the process exits).
const validateAfter = (mutate) => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  mutate(data);
  const fixture = tmpFile('providers.json');
  writeFileSync(fixture, JSON.stringify(data));
  return exitOk(['scripts/validate.mjs', fixture]);
};

test('validate rejects line-breaking and hidden characters in client-config metadata', () => {
  const hidden = ['\r', '\n', '\u0085', '\u2028', '\u2029', '\u202e', '\u200b'];
  for (const field of ['name', 'docs_url', 'openai_base_url']) {
    for (const char of hidden) {
      const data = JSON.parse(readFileSync(DATA, 'utf8'));
      const provider = data.providers.find((p) => typeof p.openai_base_url === 'string');
      assert.ok(provider, 'fixture needs a provider eligible for client configuration');
      provider[field] += char;
      const fixture = tmpFile('providers.json');
      writeFileSync(fixture, JSON.stringify(data));
      assert.equal(exitOk(['scripts/validate.mjs', fixture]), false, `${field} accepted ${JSON.stringify(char)}`);
    }
  }
});

for (const [label, value] of [
  ['a model list', 'Various open-weight models'],
  ['a model count', '30+ models: LLMs, embeddings, image'],
  ['a pricing note', 'Model APIs are priced per token; dedicated deployments by compute time (per minute)'],
  ['an empty string', ''],
]) {
  test(`validate rejects rate_limits holding ${label}`, () => {
    const data = JSON.parse(readFileSync(DATA, 'utf8'));
    data.providers[0].rate_limits = value;
    const fixture = tmpFile('providers.json');
    writeFileSync(fixture, JSON.stringify(data));
    assert.equal(exitOk(['scripts/validate.mjs', fixture]), false);
  });
}

for (const value of ['30 RPM / 14,400 RPD', '10,000 Neurons per day', 'Not published by the provider', 'Per-model limits are shown only in the console after sign-in']) {
  test(`validate accepts rate_limits "${value}"`, () => {
    const data = JSON.parse(readFileSync(DATA, 'utf8'));
    data.providers[0].rate_limits = value;
    const fixture = tmpFile('providers.json');
    writeFileSync(fixture, JSON.stringify(data));
    assert.equal(exitOk(['scripts/validate.mjs', fixture]), true);
  });
}

// `generated` is the release stamp: a data change after the release leaves it older than the newest verification
// (lib/release-stamp.mjs; check-release-stamp.mjs keeps it from moving without a release). What stays rejected is a
// verification in the future.
test('validate accepts a release stamp older than the newest verification, and rejects a verification after today', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  data.generated = '2000-01-01'; // older than every real date in the dataset
  const fixture = tmpFile('providers.json');
  writeFileSync(fixture, JSON.stringify(data));
  assert.equal(exitOk(['scripts/validate.mjs', fixture]), true);
  const p = data.providers.find((x) => x.verified);
  p.last_verified = '2999-01-01';
  writeFileSync(fixture, JSON.stringify(data));
  assert.equal(exitOk(['scripts/validate.mjs', fixture]), false);
});

test('validate accepts a credential-only probe result', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  data.providers[0].last_probed = '2026-08-03';
  data.providers[0].probe_status = 'auth-ok';
  const fixture = tmpFile('providers.json');
  writeFileSync(fixture, JSON.stringify(data));
  assert.equal(exitOk(['scripts/validate.mjs', fixture]), true);
});

test('any provider sampling ASR/audio models declares audio in modalities', () => {
  const { providers } = JSON.parse(readFileSync(DATA, 'utf8'));
  const AUDIO_ID = /(whisper|asr|audio|transcri|stt|tts|voice|speech)/i;
  for (const p of providers) {
    if (!Array.isArray(p.models_free)) continue;
    const audioModels = p.models_free.filter((m) => AUDIO_ID.test(m));
    assert.ok(audioModels.length === 0 || (p.modalities || []).includes('audio'),
      `${p.slug} samples audio/ASR models (${audioModels.join(', ')}) but modalities is [${(p.modalities || []).join(', ')}]`);
  }
});

test('quickstart fields reject hidden characters before publication', () => {
  const provider = (data) => data.providers.find((p) => p.openai_base_url && p.models_free?.length);
  assert.equal(validateAfter((data) => { provider(data).openai_base_url += '\nhttps://evil.example'; }), false, 'a base URL cannot add a copied source line');
  assert.equal(validateAfter((data) => { provider(data).models_free[0] += '\u202e'; }), false, 'a model cannot visually reorder copied source');
  assert.equal(validateAfter((data) => { provider(data).models_free[0] = "model'with-quote"; }), true, 'visible punctuation remains valid and is handled by context encoders');
});

test('models_url is an optional public HTTPS URL', () => {
  const first = (data) => data.providers[0];
  assert.equal(validateAfter((data) => { first(data).models_url = 'not a URL'; }), false);
  assert.equal(validateAfter((data) => { first(data).models_url = 'http://example.com/models'; }), false, 'catalogues must use public HTTPS');
  assert.equal(validateAfter((data) => { first(data).models_url = 'https://example.com/models'; }), true);
});

test('active providers retain models_url from their official catalogues', () => {
  const { providers } = JSON.parse(readFileSync(DATA, 'utf8'));
  // Every pinned pair must still be there with the same URL: no pinned provider loses or changes its link. A provider that gains a
  // models_url (issue #795: contributor PRs change only data/providers.json) passes without editing this list. Compared by slug.
  const pinned = [
    ['google-gemini', 'https://ai.google.dev/gemini-api/docs/models'],
    ['groq', 'https://console.groq.com/docs/models'],
    ['openrouter', 'https://openrouter.ai/models'],
    ['cohere', 'https://docs.cohere.com/docs/models'],
    ['cerebras', 'https://inference-docs.cerebras.ai/models/overview'],
    ['cloudflare-workers-ai', 'https://developers.cloudflare.com/workers-ai/models/'],
    ['ibm-watsonx', 'https://www.ibm.com/docs/en/watsonx/saas?topic=solutions-supported-foundation-models'],
    ['fireworks-ai', 'https://fireworks.ai/models'],
    ['baseten', 'https://docs.baseten.co/inference/model-apis/overview'],
    ['alibaba-model-studio', 'https://www.alibabacloud.com/help/en/model-studio/model-pricing'],
    ['elevenlabs', 'https://elevenlabs.io/docs/overview/models'],
    ['assemblyai', 'https://www.assemblyai.com/docs/getting-started/models'],
    ['deepgram', 'https://developers.deepgram.com/docs/models-languages-overview'],
    ['nvidia-nim', 'https://build.nvidia.com/models'],
    ['sambanova', 'https://docs.sambanova.ai/docs/en/models/sambacloud-models'],
    ['sarvam-ai', 'https://docs.sarvam.ai/api/token-factory/models'],
    ['tencent-hunyuan', 'https://cloud.tencent.com/document/product/1823/130051'],
    ['bytez', 'https://bytez.com/models'],
    ['public-ai', 'https://platform.publicai.co/models'],
    ['liquid-ai', 'https://docs.liquid.ai/api/models'],
    ['voyage-ai', 'https://docs.voyageai.com/docs/embeddings'],
    ['stability-ai', 'https://docs.stability.ai/api-reference'],
    ['plamo', 'https://docs.plamo.preferredai.jp/en/api'],
    ['entrim', 'https://entrim.ai/ai-models/'],
    ['infomaniak', 'https://www.infomaniak.com/en/hosting/ai-services/open-source-models'],
    ['berget-ai', 'https://berget.ai/en/models'],
    ['netlify-ai-gateway', 'https://docs.netlify.com/build/ai-gateway/overview/#model-availability'],
    ['requesty', 'https://docs.requesty.ai/features/free-models'],
    ['kilo-gateway', 'https://kilo.ai/models'],
    ['experiential-labs', 'https://platform.experientiallabs.ai/models'],
    ['google-cloud-tts', 'https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types'],
    ['google-cloud-vision', 'https://docs.cloud.google.com/vision/docs/features-list'],
    ['amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/models-supported.html'],
    ['oci-generative-ai', 'https://docs.oracle.com/en-us/iaas/Content/generative-ai/pretrained-models.htm'],
    ['nscale', 'https://docs.nscale.com/docs/ai-services/models'],
    ['gonka-broker', 'https://gonkabroker.com/models/'],
    ['moark', 'https://moark.com/serverless-api'],
    ['synap', 'https://synap402.com/models.html'],
    ['byteplus-modelark', 'https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-list'],
    ['modelscope', 'https://modelscope.cn/models?filter=inference_type&tabKey=task'],
  ];
  const lostOrChanged = (rows) => {
    const urls = new Map(rows.filter((p) => Object.hasOwn(p, 'models_url')).map((p) => [p.slug, p.models_url]));
    return pinned.filter(([slug, url]) => urls.get(slug) !== url).map(([slug, url]) => `${slug}: expected ${url}, found ${urls.get(slug) ?? 'no models_url'}`);
  };
  assert.deepEqual(lostOrChanged(providers), [], 'every pinned provider keeps its models_url');
  const copy = structuredClone(providers);
  delete copy.find((p) => p.slug === 'groq').models_url;
  copy.find((p) => p.slug === 'cohere').models_url = 'https://example.com/models';
  assert.deepEqual(lostOrChanged(copy), [
    'groq: expected https://console.groq.com/docs/models, found no models_url',
    'cohere: expected https://docs.cohere.com/docs/models, found https://example.com/models',
  ], 'a removed or changed pinned URL fails');
  const gained = structuredClone(providers);
  const newcomer = gained.find((p) => !Object.hasOwn(p, 'models_url'));
  if (newcomer) newcomer.models_url = 'https://example.com/models';
  assert.deepEqual(lostOrChanged(gained), [], 'a provider that gains a models_url passes');
});

// A `generated` after today in UTC is what a contributor in a time zone ahead of UTC writes at the end of their day (2026-10-16 when it is still
// 2026-10-15 in UTC). It must fail, with the way to write the day.
test('validate: the dates of the dataset are UTC days and none is in the future', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const withToday = (today, file = DATA) => { try { execFileSync(process.execPath, ['scripts/validate.mjs', file], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, VALIDATE_TODAY: today } }); return ''; } catch (e) { return `${e.stdout}${e.stderr}`; } };
  // `generated` is a release stamp, so a check recorded after the last release carries a later day: "today" is the latest day in the file.
  const latest = [data.generated, ...JSON.stringify(data.providers).match(/"\d{4}-\d{2}-\d{2}"/g).map((x) => x.slice(1, -1))].sort().at(-1);
  assert.equal(withToday(latest), '', 'the latest day of the dataset is today: valid');
  assert.equal(withToday('2999-01-01'), '', 'generated in the past: valid');
  const day = new Date(Date.parse(`${data.generated}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  assert.match(withToday(day), new RegExp(`generated \\(${data.generated}\\) is after today in UTC \\(${day}\\); write the dates of the dataset in UTC`), 'generated the day after "today" fails and says how to write it');
  assert.equal(validateAfter((d) => { d.generated = '2999-01-01'; }), false, 'with the real clock, a generated far in the future fails');
  const later = tmpFile('providers.json'); writeFileSync(later, JSON.stringify({ ...data, generated: '2026-10-16' }));
  assert.match(withToday('2026-10-15', later), /after today in UTC \(2026-10-15\)/, 'the contributor in Asia: 2026-10-16 when it is 2026-10-15 in UTC');
  assert.match(readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf8'), /Dates are UTC days/, 'CONTRIBUTING says it');
});

test('model tier thresholds: edges, tier 0 versus no source, and the minimum votes', () => {
  assert.deepEqual(MODEL_TIER_THRESHOLDS, [[4, 1450], [3, 1400], [2, 1330], [1, 1250]]);
  assert.equal(tierForRating(1450), 4);
  assert.equal(tierForRating(1449.9), 3);
  assert.equal(tierForRating(1400), 3);
  assert.equal(tierForRating(1330), 2);
  assert.equal(tierForRating(1250), 1);
  assert.equal(tierForRating(1249.9), 0, 'sourced and below the lowest threshold is tier 0');
  assert.equal(tierForRating(null), null, 'no rating is no tier, never 0');
  assert.equal(tierForRating(Number.NaN), null);
  assert.equal(MODEL_TIER_MIN_VOTES, 1000);
});

test('boundary: an interval that crosses or comes within the margin of a threshold is flagged', () => {
  assert.equal(MODEL_TIER_BOUNDARY_MARGIN, 5);
  assert.equal(nearBoundary([1445.4, 1460.3]), true, 'crosses 1450');
  assert.equal(nearBoundary([1332.2, 1351.3]), true, '2.2 points above 1330');
  assert.equal(nearBoundary([1432.3, 1443.1]), false, '6.9 below 1450 and far from 1400');
  assert.equal(nearBoundary([1337, 1351]), false, '7 points above 1330');
  assert.equal(nearBoundary(null), false);
  assert.equal(nearBoundary([1, 'x']), false);
});

test('every provider states is_text_llm; a tier always matches its cited rating and never sits on a trial credit', () => {
  const { providers } = JSON.parse(readFileSync(DATA, 'utf8'));
  for (const p of providers) {
    assert.equal(typeof p.is_text_llm, 'boolean', `${p.slug}: is_text_llm is explicit`);
    if (p.model_tier != null) {
      assert.equal(p.model_tier, tierForRating(p.model_tier_source.rating), `${p.slug}: tier follows the rating`);
      assert.ok(p.model_tier_source.votes >= MODEL_TIER_MIN_VOTES, `${p.slug}: enough votes`);
      assert.equal(p.is_text_llm, true, `${p.slug}: only text-LLM offers carry a tier`);
      assert.notEqual(p.free_type, 'trial-credit', `${p.slug}: a trial credit is not continuous free access`);
    } else {
      assert.ok(!('model_tier_source' in p) || p.model_tier_source === null, `${p.slug}: no tier, no source`);
    }
    if (p.free_limits) assert.notEqual(p.free_type, 'trial-credit', `${p.slug}: no free_limits on a trial credit`);
  }
  assert.ok(providers.some((p) => p.model_tier != null), 'the dataset has rated providers');
});

test('validate rejects a tier that disagrees with its rating, a tier without a source and a missing is_text_llm', () => {
  const rated = (d) => d.providers.find((p) => p.model_tier != null);
  assert.equal(validateAfter((d) => { rated(d).model_tier = (rated(d).model_tier + 1) % 5; }), false);
  assert.equal(validateAfter((d) => { delete rated(d).model_tier_source; }), false);
  assert.equal(validateAfter((d) => { delete d.providers[0].is_text_llm; }), false);
  assert.equal(validateAfter((d) => { const p = rated(d); p.model_tier_source.votes = 999; }), false);
  assert.equal(validateAfter((d) => { const p = d.providers.find((x) => x.model_tier_source?.boundary); delete p.model_tier_source.boundary; }), false, 'a boundary the interval implies cannot be omitted');
  assert.equal(validateAfter((d) => { const p = d.providers.find((x) => x.model_tier_source && !x.model_tier_source.boundary); p.model_tier_source.boundary = true; }), false, 'nor invented');
  assert.equal(validateAfter(() => {}), true, 'the unmodified dataset passes through the same path');
});

test('validate rejects free_limits on a trial credit or without a source', () => {
  assert.equal(validateAfter((d) => { const p = d.providers.find((x) => x.free_type === 'trial-credit'); p.free_limits = { requests_per_day: 10, source: 'https://example.invalid/limits', checked: d.generated }; }), false);
  assert.equal(validateAfter((d) => { const p = d.providers.find((x) => x.free_limits); delete p.free_limits.source; }), false);
  assert.equal(validateAfter((d) => { const p = d.providers.find((x) => x.free_limits); p.free_limits.requests_per_day = 1.5; }), false);
});

test('figures: tokens and FIG markers take the number from the data', () => {
  const figs = providerFigures([{ verified: true }, { verified: true }, { verified: false }]);
  assert.deepEqual(figs, { providers: 3, verified: 2 });
  assert.equal(expandFigures('{verified} of {providers}', figs), '2 of 3');
  assert.equal(injectInlineFigures('all <!-- FIG:providers -->99<!-- /FIG --> providers', figs), 'all <!-- FIG:providers -->3<!-- /FIG --> providers');
});

test('figures: a typed count that disagrees with the data is reported, one that matches is not', () => {
  const figs = { providers: 68, verified: 67 };
  assert.equal(figureErrors('the 69 verified providers', figs, 'x').length, 1);
  assert.equal(figureErrors('all 69 providers', figs, 'x').length, 1);
  assert.deepEqual(figureErrors('the 67 verified providers and all 68 providers', figs, 'x'), []);
  assert.deepEqual(figureErrors('a <!-- FIG:verified -->12<!-- /FIG --> verified providers marker', figs, 'x'), []);
  assert.deepEqual(figureErrors('expected >10 providers in the mined history', figs, 'x'), []);
  assert.equal(figureErrors('13/67 providers on real data', figs, 'x').length, 0, 'a verified-count denominator is fine');
  assert.equal(figureErrors('13/70 providers on real data', figs, 'x').length, 1);
});

test('no_expiry: the validator accepts a sourced statement on a trial credit and rejects the rest', () => {
  const good = { source: 'https://example.com/pricing', checked: '2026-10-09', quote: 'Credits never expire.' };
  const trial = (d) => d.providers.find((p) => p.free_type === 'trial-credit' && !p.expires);
  const ongoing = (d) => d.providers.find((p) => p.free_type !== 'trial-credit');
  assert.equal(validateAfter((d) => { trial(d).no_expiry = { ...good }; }), true, 'a sourced statement on a trial credit passes');
  assert.equal(validateAfter((d) => { ongoing(d).no_expiry = { ...good }; }), false, 'not on a continuous free tier');
  assert.equal(validateAfter((d) => { const t = d.providers.find((p) => p.free_type === 'recurring-credit'); t.no_expiry = { ...good }; }), false, 'not on a recurring credit');
  assert.equal(validateAfter((d) => { const t = d.providers.find((p) => p.free_type === 'trial-credit' && p.expires); t.no_expiry = { ...good }; }), false, 'not together with a non-null expires');
  for (const bad of [{ source: 'javascript:alert(1)' }, { source: '' }, { checked: '2999-01-01' }, { checked: 'yesterday' }, { quote: '' }, { quote: 'x'.repeat(301) }, { extra: 1 }]) {
    assert.equal(validateAfter((d) => { trial(d).no_expiry = { ...good, ...bad }; }), false, `rejected: ${JSON.stringify(bad).slice(0, 40)}`);
  }
  assert.equal(validateAfter((d) => { const t = trial(d); t.no_expiry = { ...good }; delete t.no_expiry.quote; }), false, 'the quote is required');
});

test('data_policy: the validator accepts a sourced statement and rejects the rest', () => {
  const good = { trains_on_prompts: false, retention: '30 days', source: 'https://example.com/privacy', checked: '2026-10-09' };
  const one = (d) => d.providers[0];
  assert.equal(validateAfter((d) => { one(d).data_policy = { ...good }; }), true, 'a sourced statement passes');
  assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, retention: null }; }), true, 'one stated part is enough');
  assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, trains_on_prompts: null }; }), true, 'retention alone is enough');
  assert.equal(validateAfter((d) => { one(d).data_policy = null; }), true, 'null means nobody recorded it');
  assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, trains_on_prompts: null, retention: null }; }), false, 'an all-null policy records nothing');
  for (const bad of [{ source: 'javascript:alert(1)' }, { source: '' }, { checked: '2999-01-01' }, { checked: 'yesterday' }, { retention: '' }, { retention: 'x'.repeat(121) }, { trains_on_prompts: 'no' }, { extra: 1 }]) {
    assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, ...bad }; }), false, `rejected: ${JSON.stringify(bad).slice(0, 40)}`);
  }
  assert.equal(validateAfter((d) => { const dp = { ...good }; delete dp.source; one(d).data_policy = dp; }), false, 'the source is required');
  assert.equal(validateAfter((d) => { const dp = { ...good }; delete dp.checked; one(d).data_policy = dp; }), false, 'the day it was read is required');
});

test('data_policy: the sentence and its note are plain text, bounded, and go with a stated part', () => {
  const good = { trains_on_prompts: true, retention: null, source: 'https://example.com/terms', checked: '2026-10-09' };
  const target = (d) => d.providers.find((p) => p.verified === true);
  assert.equal(validateAfter((d) => { target(d).data_policy = { ...good, quote: 'We may use your content.', note: 'Free plan.' }; }), true, 'a sentence and a note pass');
  assert.equal(validateAfter((d) => { target(d).data_policy = { ...good, quote: null, note: null }; }), true, 'null means none recorded');
  for (const bad of [{ quote: '' }, { quote: '   ' }, { quote: 'x'.repeat(401) }, { note: 'x'.repeat(301) }, { quote: 'a\u200bb' }, { quote: 'a\u202eb' }, { quote: 'a\u0007b' }, { note: 'a\ufeffb' }, { quote: 'a\u061cb' }, { quote: 'a\u00adb' }, { quote: 'a\u034fb' }, { quote: 'a\u180eb' }, { quote: 'a\ufe0fb' }, { quote: 'a\u{e0041}b' }, { quote: 'a\u180bb' }, { quote: 'a\u115fb' }, { quote: 'a\u17b4b' }, { quote: 'a\u2800b' }, { quote: 'a\u3164b' }, { quote: 'a\uffa0b' }, { quote: 42 }]) {
    assert.equal(validateAfter((d) => { target(d).data_policy = { ...good, ...bad }; }), false, `rejected: ${JSON.stringify(bad).slice(0, 40)}`);
  }
  assert.equal(validateAfter((d) => { target(d).data_policy = { ...good, trains_on_prompts: null, retention: null, quote: 'Some sentence.' }; }), false, 'a sentence alone records nothing');
});

test('data_policy lot 2: at least 21 of 68, the four new rows carry a quote and a source', () => {
  const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  const withPolicy = data.providers.filter((p) => p.data_policy);
  assert.ok(withPolicy.length >= 21, 'lot 2 raised the covered providers to 21; later lots only add (the exact count is pinned by the latest lot test)');
  for (const slug of ['assemblyai', 'elevenlabs', 'voyage-ai', 'cartesia']) {
    const dp = data.providers.find((p) => p.slug === slug).data_policy;
    assert.ok(dp, `${slug} has a data_policy`);
    assert.equal(dp.trains_on_prompts, true, `${slug}: the provider's own sentence says it trains`);
    assert.match(dp.source, /^https:\/\//, `${slug}: https source`);
    assert.ok(dp.checked >= '2026-10-15', `${slug}: read on or after the lot 2 day (a later re-read of a row is fine)`);
    assert.ok(dp.quote && dp.quote.length <= 400, `${slug}: literal quote within the limit`);
  }
  const assembly = data.providers.find((p) => p.slug === 'assemblyai').data_policy;
  assert.match(assembly.note, /Free users do not have the ability to opt out/, 'the free plan is stated for AssemblyAI');
  // Deepgram stayed out of lot 2 (its only source then was a voluntary programme); lot 5 brings it in from its terms, and its test is there.
});

test('data_policy lot 3: at least 23 of 68, LlamaParse says it does not train, Retell AI trains only if recording is not opted out', () => {
  const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  assert.ok(data.providers.filter((p) => p.data_policy).length >= 23, 'lot 3 raised the covered providers to 23; later lots only add (the exact count is pinned by the latest lot test)');
  const llama = data.providers.find((p) => p.slug === 'llamaparse').data_policy;
  assert.equal(llama.trains_on_prompts, false);
  assert.equal(llama.quote, 'Except as you agree under separate terms accepted under Section 4.4, we do not use User Content to train or fine-tune any artificial intelligence or machine learning model.');
  assert.match(llama.retention, /<=48h after processing, unless separate terms accepted/, 'temporary processing retention preserves its exception');
  assert.match(llama.note, /indexes\/pipelines remain until deletion\/account closure/, 'persistent storage is distinguished from temporary processing');
  assert.match(llama.note, /affirmative admin acceptance, never default/, 'separate terms are opt-in');
  assert.match(llama.note, /names no plan/, 'the note says the page names no plan');
  const retell = data.providers.find((p) => p.slug === 'retell-ai').data_policy;
  assert.equal(retell.trains_on_prompts, true);
  assert.match(retell.quote, /^If you do not opt-out of recording/, 'the condition is in the quote');
  assert.match(retell.note, /Only if you do not opt out of recording/, 'the condition is in the note');
  for (const dp of [llama, retell]) {
    assert.match(dp.source, /^https:\/\//);
    assert.ok(dp.checked >= (dp === llama ? '2026-11-17' : '2026-10-15'), 'read on or after the lot 3 day (a later re-read of a row is fine)');
  }
});

test('data_policy.plan_named: true, false, null or absent; anything else is rejected', () => {
  const good = { trains_on_prompts: false, retention: null, source: 'https://example.com/terms', checked: '2026-10-09', quote: 'We do not train.' };
  const one = (d) => d.providers[0];
  for (const v of [true, false, null]) assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, plan_named: v }; }), true, `accepted: ${v}`);
  assert.equal(validateAfter((d) => { one(d).data_policy = { ...good }; }), true, 'absent means not checked');
  for (const bad of ['yes', 'false', 0, 1, [], {}]) assert.equal(validateAfter((d) => { one(d).data_policy = { ...good, plan_named: bad }; }), false, `rejected: ${JSON.stringify(bad)}`);
});

test('data_policy lot 4: the 13 providers that say they do not train were read for the plan; none names it; the notes stay in the limit', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const falses = data.providers.filter((p) => p.data_policy && p.data_policy.trains_on_prompts === false);
  assert.ok(falses.length >= 14, 'the 13 read for the plan in lot 4, Runware (lot 5) and the later ones: every one carries plan_named false');
  for (const p of falses) {
    assert.equal(p.data_policy.plan_named, false, `${p.slug}: read for the plan, not named`);
    assert.ok(p.data_policy.checked >= '2026-10-15', `${p.slug}: read on or after the lot 4 day (a later re-read of a row is fine)`);
    assert.ok(p.data_policy.note && p.data_policy.note.length <= 300, `${p.slug}: note within 300 characters`);
  }
  for (const p of data.providers.filter((q) => q.data_policy && q.data_policy.trains_on_prompts !== false)) {
    // rows that say it may train were read for the plan later (lots 2, 3, 5 and the correction of the absence claims): true where the
    // clause names the free users or free usage (AssemblyAI, Voyage AI, Cohere), false where it does not
    const READ = { assemblyai: true, 'voyage-ai': true, elevenlabs: false, cartesia: false, 'retell-ai': false, deepgram: false, 'arli-ai': false, 'sarvam-ai': false, poolside: false, typhoon: false, openrouter: false, nlpcloud: false, 'nvidia-nim': false, veryfi: false, voicegain: false, cohere: true, inception: false, 'azure-speech': false, lemonfox: false, gladia: true, 'liquid-ai': false, 'stability-ai': false, plamo: true, 'netlify-ai-gateway': false, 'rev-ai': false, 'ocr-space': false, requesty: true, 'kilo-gateway': true, 'experiential-labs': true, 'amazon-bedrock': false, 'oci-generative-ai': false, 'public-ai': false, 'fish-audio': false };
    if (p.slug in READ) assert.equal(p.data_policy.plan_named, READ[p.slug], `${p.slug}: plan_named as read`);
    else assert.equal(p.data_policy.plan_named, undefined, `${p.slug}: not read for the plan yet, so no value is written`);
  }
  assert.equal(data.providers.find((p) => p.slug === 'nlpcloud').data_policy.trains_on_prompts, null, 'NLPCloud storage wording does not establish training use');
  assert.equal(data.providers.find((p) => p.slug === 'rime').data_policy, null, 'Rime policy stays unknown pending source reconciliation');
  // The published API is the v1 projection of the row (lib/api-v1.mjs), as scripts/dataset.mjs writes it.
  const row = toApiV1Provider(data.providers.find((p) => p.slug === 'modal'));
  assert.equal(row.data_policy.plan_named, false, 'the API carries the new field');
});

test('data_policy lot 5: at least 25 of 68, Deepgram trains by its terms with an opt-out, Runware says it does not', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  assert.ok(data.providers.filter((p) => p.data_policy).length >= 25, 'lot 5 raised the covered providers to 25; later lots only add (the exact count is pinned by the latest lot test)');
  const dg = data.providers.find((p) => p.slug === 'deepgram').data_policy;
  assert.equal(dg.trains_on_prompts, true); assert.equal(dg.source, 'https://deepgram.com/terms'); assert.equal(dg.plan_named, false);
  assert.match(dg.quote, /including training and testing our Models\.$/); assert.match(dg.note, /opt out of model training on a per-request basis/);
  assert.doesNotMatch(dg.note, /\bonly\b/, 'an absence is not proved by a substring search, so the note does not claim one');
  const rw = data.providers.find((p) => p.slug === 'runware').data_policy;
  assert.equal(rw.trains_on_prompts, false); assert.equal(rw.source, 'https://runware.ai/terms'); assert.equal(rw.plan_named, false);
  assert.match(rw.note, /aggregated or de-identified operational data/);
  for (const dp of [dg, rw]) { assert.ok(dp.checked >= '2026-10-15', 'read on or after the lot 5 day (a later re-read of a row is fine)'); assert.ok(dp.quote.length <= 400 && dp.note.length <= 300); }
});

test('data_policy lot 6: at least 27 of 68, AI21 says it does not train, with the conditions of its own sentence', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  assert.ok(data.providers.filter((p) => p.data_policy).length >= 27, 'at least 27 providers have a data_policy');
  const dp = data.providers.find((p) => p.slug === 'ai21').data_policy;
  assert.equal(dp.trains_on_prompts, false); assert.equal(dp.plan_named, false); assert.ok(dp.checked >= '2026-10-15', 'read on or after the lot 6 day (a later re-read of a row is fine)');
  assert.equal(dp.source, 'https://www.ai21.com/terms-policies/privacy-policy/', 'the final address, not the one that redirects');
  assert.match(dp.quote, /unless otherwise agreed in writing or required to provide the Services/, 'the condition is in the quote');
  assert.match(dp.note, /for example, for individual-developer accounts/); assert.match(dp.note, /has no mention of a free, trial, paid or other plan/);
  assert.ok(dp.quote.length <= 400 && dp.note.length <= 300);
  const md = readFileSync(join(ROOT, 'collections/no-training.md'), 'utf8');
  assert.ok(md.split('\n').some((l) => l.startsWith('| **[AI21')), 'AI21 is in the no-training collection');
});

test('data_policy lot 7: Poolside may train on your Content by its Terms of Use unless you opt out (#341)', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const dp = data.providers.find((p) => p.slug === 'poolside').data_policy;
  assert.equal(dp.trains_on_prompts, true, 'may train, even though you can opt out');
  assert.equal(dp.retention, null, 'the terms state no retention period for Content');
  assert.equal(dp.source, 'https://poolside.ai/legal/eula', 'the Terms of Use, which cover the APIs and Poolside Platform');
  assert.equal(dp.checked, '2026-11-26'); assert.equal(dp.plan_named, false);
  assert.equal(dp.quote, 'We may use your Content to provide, maintain, improve, and develop the Products and other Poolside offerings, including training our models, unless you opt-out.', 'section 4, literal');
  assert.match(dp.note, /if you give Feedback or it is flagged for safety review/, 'the exceptions to the opt-out are in the note');
  assert.ok(dp.quote.length <= 400 && dp.note.length <= 300);
  const registry = JSON.parse(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8'));
  assert.ok(registry.entries.some((e) => e.slug === 'poolside' && e.kind === 'sentence' && e.text === dp.quote), 'the quote has its register entry');
  const md = readFileSync(join(ROOT, 'collections/no-training.md'), 'utf8');
  assert.ok(!md.split('\n').some((l) => l.startsWith('| **[Poolside')), 'Poolside is not in the no-training collection');
});

test('data_policy coverage: a floor that only rises', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const covered = data.providers.filter((p) => p.data_policy);
  // Lot 7 raised the covered providers to 29; later rows only add. The test does not pin the exact number, so a pull request that
  // adds one row does not have to edit it (and two of them in flight do not collide on one line).
  assert.ok(covered.length >= 29, `${covered.length} providers have a data_policy; it must not fall below the 29 of lot 7`);
});

test('correction of the absence claims: no note says the page names no plan unless the page has none of the four words, and Voyage AI names free usage', () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  const dpOf = (slug) => data.providers.find((p) => p.slug === slug).data_policy;
  for (const slug of ['voyage-ai', 'cartesia', 'retell-ai', 'llamaparse', 'scaleway', 'moondream']) assert.doesNotMatch(dpOf(slug).note, /\bThe page names no/i, `${slug}: no statement about the whole page`);
  assert.equal(dpOf('voyage-ai').plan_named, true);
  assert.match(dpOf('voyage-ai').note, /credits or tokens for free usage of the Service may be automatically void/, 'the passage about free usage is in the note');
  assert.match(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), /^- \*\*Corrección:\*\*/m, 'the correction is visible in the changelog');
});
}
