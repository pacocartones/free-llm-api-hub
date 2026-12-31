#!/usr/bin/env node
// Validates data/providers.json against the project's integrity rules.
// Fails CI (exit 1) if the dataset would ship a claim it can't back up.
// Development dependencies provide Draft 2020-12 schema validation; the
// shipped site still has no runtime dependencies. Run with:
// node scripts/validate.mjs [path-to-providers.json] [path-to-probe-report.json]
// (the optional paths are used by the test suite to validate fixtures)

import { DATE_RE, utcToday } from './lib/dates.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { bestPickErrors, resolveBestEntries } from './lib/best.mjs';
import { agreementsErrors } from './lib/agreements-data.mjs';
import { providerFigures, figureErrors } from './lib/figures.mjs';
import { tierForRating, nearBoundary, MODEL_TIER_MIN_VOTES } from './lib/model-tier.mjs';
import { editorialErrors } from './lib/score.mjs';
import { gpuComputeErrors } from './lib/gpu-compute.mjs';
import { codingToolsErrors } from './lib/coding-tools.mjs';
import { hasHiddenChars } from './lib/hidden-chars.mjs';
import { quoteErrors } from './lib/quotes.mjs';
import { reportErrors } from './lib/quotes-report-data.mjs';
import { keyHostErrors } from './lib/key-hosts.mjs';
import { registrableDomain, summaryErrors } from './lib/provider-summaries-data.mjs';
import { publicHttpsUrlError } from './lib/public-fetch.mjs';
import { fieldCheckErrors, unsourcedFlagErrors, unsourcedAllowlistErrors, TERMS_FLAG_FIELDS } from './lib/field-checks.mjs';
import { publishedSpeedErrors } from './lib/published-speed.mjs';
import { perModelLimitErrors } from './lib/free-limits.mjs';
import { readCatalogSnapshots, externalIdErrors, CATALOG_DIR } from './lib/external-ids.mjs';
import { notFreeErrors } from './lib/not-free-data.mjs';
import { staleClaimErrors } from './lib/stale-claims-data.mjs';
import { redirectErrors } from './lib/redirects.mjs';
import { selectComparePairs } from './lib/compare-pairs.mjs';
import { publishableClientConfigs } from './lib/client-config.mjs';
import { pullRequestChangedFiles, pullRequestHints, pullRequestNumber, readFragments, uncitedEntries, warningAnnotation } from './lib/changelog-fragments.mjs';
import { isGeneratedOutput } from './generated-targets.mjs';
import { SLUG_RE } from './lib/slug.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, 'data/providers.json');
// Fixture paths intentionally skip cross-dataset checks. add-provider instead
// marks its temporary path as a proposal so it receives every production check
// before it can replace the canonical dataset.
const FIXTURE_MODE = Boolean(process.argv[2]) && process.env.VALIDATE_PROPOSAL !== '1';
// A proposal that quotes the provider comes with its own register, checked in place of data/quotes.json.
const QUOTES_FILE = (process.env.VALIDATE_PROPOSAL === '1' && process.env.VALIDATE_QUOTES_FILE) || join(ROOT, 'data/quotes.json');
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const schema = JSON.parse(readFileSync(join(ROOT, 'data/schema.json'), 'utf8'));

const CATEGORIES = ['ongoing', 'trial'];
const FREE_TYPES = ['perpetual', 'renewing-quota', 'recurring-credit', 'trial-credit'];
const MODALITIES = ['text', 'vision', 'image', 'audio', 'embeddings', 'rerank', 'ocr'];
const TRISTATE = [true, false, null];
const URL_RE = /^https?:\/\/.+/;
const NOTE_URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

const errors = [];
const seenSlugs = new Set();
const seenNames = new Set();

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

const isPublicHttpsUrl = (value) => publicHttpsUrlError(value) === null;

function registrableDomainFromUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return registrableDomain(url.hostname);
  } catch {
    return null;
  }
}

function notesSourceHostWarnings(providers) {
  const warnings = [];
  for (const p of providers) {
    if (typeof p.notes !== 'string') continue;
    const sourceUrls = [
      p.docs_url,
      p.models_url,
      p.data_policy?.source,
      p.free_limits?.source,
      ...Object.values(p.field_checks ?? {}).flatMap((field) => field?.sources ?? []),
    ];
    const sourceDomains = [...new Set(sourceUrls.map(registrableDomainFromUrl).filter(Boolean))].sort();
    const coveredDomains = new Set(sourceDomains);
    const noteUrls = new Set([...p.notes.matchAll(NOTE_URL_RE)].map(([url]) => url.replace(/[.,;:!?)}\]]+$/, '')));
    for (const url of noteUrls) {
      const domain = registrableDomainFromUrl(url);
      if (!domain || coveredDomains.has(domain)) continue;
      warnings.push({ provider: p.slug || p.name || '(unknown)', url, host: new URL(url).hostname, sourceDomains });
    }
  }
  return warnings.sort((a, b) =>
    (a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0) ||
    (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)
  );
}

// The provider's official domains: the registrable domains of the addresses that name its own site (docs, model catalogue, key
// page, API base and playground). A citation of a quoted or checked fact on another domain is a warning, never an error: the
// reviewer asks for the provider's own page, so the contributor sees it first.
function officialDomains(p) {
  return [...new Set([p.docs_url, p.models_url, p.keys_url, p.openai_base_url, p.playground_url].map(registrableDomainFromUrl).filter(Boolean))].sort();
}

// Every recorded source page of a provider's quoted or checked facts (data/schema.json), with the field that cites it, plus the
// source_url of its data/quotes.json entries. model_tier_source.url is not one: it cites the public rating dataset on purpose.
function citationSources(p, quoteEntries) {
  const sources = [];
  const add = (field, url) => { if (typeof url === 'string') sources.push({ field, url }); };
  for (const [flag, c] of Object.entries(p.field_checks ?? {})) (Array.isArray(c?.sources) ? c.sources : []).forEach((url, i) => add(`field_checks.${flag}.sources[${i}]`, url));
  add('data_policy.source', p.data_policy?.source);
  add('free_limits.source', p.free_limits?.source);
  add('no_expiry.source', p.no_expiry?.source);
  add('anonymous_access.source', p.anonymous_access?.source);
  (Array.isArray(p.published_speed) ? p.published_speed : []).forEach((e, i) => add(`published_speed[${i}].source`, e?.source));
  add('keys_url_source', p.keys_url_source);
  for (const e of quoteEntries) if (e?.slug === p.slug) add(`quotes.json ${e.id}`, e.source_url);
  return sources;
}

function citationSourceHostWarnings(providers, quoteEntries = []) {
  const warnings = [];
  for (const p of providers) {
    const official = officialDomains(p);
    if (!official.length) continue;
    const covered = new Set(official);
    for (const { field, url } of citationSources(p, Array.isArray(quoteEntries) ? quoteEntries : [])) {
      const domain = registrableDomainFromUrl(url);
      if (!domain || covered.has(domain)) continue;
      warnings.push({ provider: p.slug || p.name || '(unknown)', field, url, host: new URL(url).hostname, officialDomains: official });
    }
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return warnings.sort((a, b) => cmp(a.provider, b.provider) || cmp(a.url, b.url) || cmp(a.field, b.field));
}

function jsonPointer(path, property) {
  const escapedProperty = String(property).replace(/~/g, '~0').replace(/\//g, '~1');
  return `${path || ''}/${escapedProperty}`;
}

function formatSchemaError(error) {
  let path = error.instancePath || '/';
  if (error.keyword === 'additionalProperties') path = jsonPointer(error.instancePath, error.params.additionalProperty);
  if (error.keyword === 'required') path = jsonPointer(error.instancePath, error.params.missingProperty);
  return `schema: ${path} ${error.message || `violates ${error.keyword}`}`;
}

// `schema.json` narrows the type of docs_url inside an if/then branch without
// restating it there. Keep Ajv strict for unsupported schema features while
// allowing that valid cross-branch refinement.
const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, validateFormats: true });
addFormats(ajv, ['date', 'uri']);
const validateSchema = ajv.compile(schema);
if (!validateSchema(data)) {
  const schemaErrors = (validateSchema.errors ?? []).map(formatSchemaError);
  console.error(`✗ schema validation failed (${schemaErrors.length} issue${schemaErrors.length > 1 ? 's' : ''}):`);
  for (const error of schemaErrors) console.error('  - ' + error);
  process.exit(1);
}

if (!/^\d+\.\d+\.\d+$/.test(data.version || '')) errors.push('top-level: version must be semver');
if (!DATE_RE.test(data.generated || '')) errors.push('top-level: generated must be YYYY-MM-DD');
// Every date of the dataset is a UTC day, and none is in the future: a date after today's UTC day is a date written in a
// time zone ahead of UTC (a contributor in Asia at the end of their day). `generated` is the release date and moves only
// with `version` (scripts/check-release-stamp.mjs); the dates a data change writes (last_verified, added, checked, read_on)
// are compared with today, not with `generated`, so a data pull request never has to touch that shared line.
// VALIDATE_TODAY fixes the day for the tests of this rule.
const todayUtc = utcToday(process.env.VALIDATE_TODAY);
// The time box of UNSOURCED_ALLOWLIST (scripts/lib/field-checks.mjs) follows the real clock, not VALIDATE_TODAY: a test that moves
// the day far ahead for the date rules must not expire it. VALIDATE_ALLOWLIST_TODAY fixes that day for the tests of the allowlist.
const allowlistToday = utcToday(process.env.VALIDATE_ALLOWLIST_TODAY);
if (DATE_RE.test(data.generated || '') && data.generated > todayUtc) errors.push(`top-level: generated (${data.generated}) is after today in UTC (${todayUtc}); write the dates of the dataset in UTC (date -u +%F)`);
if (!Array.isArray(data.providers) || data.providers.length === 0)
  errors.push('top-level: providers must be a non-empty array');
// A provider key may only be sent to the host pinned for it in code (ADVISORY-007): the client configs hand that base URL to users.
errors.push(...keyHostErrors(data.providers));
// external_ids: the newest snapshot of each router catalog, read once (a malformed snapshot is an error of its own).
const externalCatalogs = readCatalogSnapshots(join(ROOT, CATALOG_DIR));
errors.push(...externalCatalogs.errors);

for (const p of data.providers ?? []) {
  const id = p.slug || p.name || '(unknown)';

  check(SLUG_RE.test(p.slug || ''), `${id}: slug must be kebab-case`);
  check(!seenSlugs.has(p.slug), `${id}: duplicate slug`);
  seenSlugs.add(p.slug);
  check(!seenNames.has(p.name), `${id}: duplicate name`);
  seenNames.add(p.name);

  check(typeof p.name === 'string' && p.name.length > 0, `${id}: name required`);
  if ('playground_url' in p) {
    check(typeof p.docs_url === 'string' && p.docs_url.trim().length > 0, `${id}: playground_url requires a non-empty docs_url`);
  }
  check(('keys_url' in p) === ('keys_url_source' in p) && (!('keys_url' in p) || (typeof p.docs_url === 'string' && p.docs_url.trim().length > 0)), `${id}: keys_url and keys_url_source go together and require a non-empty docs_url`);
  for (const field of ['name', 'docs_url', 'models_url', 'openai_base_url', 'keys_url', 'keys_url_source']) {
    const value = p[field];
    check(value == null || typeof value !== 'string' || !hasHiddenChars(value), `${id}: ${field} must not contain control, bidirectional or zero-width characters`);
  }
  check(CATEGORIES.includes(p.category), `${id}: category must be one of ${CATEGORIES.join('/')}`);
  check(FREE_TYPES.includes(p.free_type), `${id}: free_type must be one of ${FREE_TYPES.join('/')}`);
  check(typeof p.free_tier === 'string' && p.free_tier.length > 0, `${id}: free_tier required`);
  check(typeof p.verified === 'boolean', `${id}: verified must be boolean`);

  for (const f of ['phone_required', 'card_required', 'openai_compatible'])
    check(TRISTATE.includes(p[f]), `${id}: ${f} must be true/false/null`);

  check(TRISTATE.includes(p.commercial_ok) || p.commercial_ok === 'conditional', `${id}: commercial_ok must be true/false/null or "conditional"`);
  if (p.commercial_ok === 'conditional') {
    check(typeof p.commercial_ok_condition === 'string' && p.commercial_ok_condition.trim().length > 0, `${id}: commercial_ok is conditional, so commercial_ok_condition is required`);
  } else {
    check(p.commercial_ok_condition === undefined || p.commercial_ok_condition === null, `${id}: commercial_ok_condition only allowed when commercial_ok is "conditional"`);
  }

  // The two terms flags (optional, dataset 2.16.0): absent = not recorded, like a flag with no field_checks entry.
  if ('multi_account_forbidden' in p) check(TRISTATE.includes(p.multi_account_forbidden) || p.multi_account_forbidden === 'conditional', `${id}: multi_account_forbidden must be true/false/null or "conditional"`);
  if (p.multi_account_forbidden === 'conditional') {
    check(typeof p.multi_account_condition === 'string' && p.multi_account_condition.trim().length > 0 && !hasHiddenChars(p.multi_account_condition), `${id}: multi_account_forbidden is conditional, so multi_account_condition is required`);
  } else {
    check(p.multi_account_condition === undefined || p.multi_account_condition === null, `${id}: multi_account_condition only allowed when multi_account_forbidden is "conditional"`);
  }
  if ('limit_circumvention_forbidden' in p) check(TRISTATE.includes(p.limit_circumvention_forbidden), `${id}: limit_circumvention_forbidden must be true/false/null`);
  for (const f of TERMS_FLAG_FIELDS) {
    // A recorded value carries its check: the provider's sentence, or why it stays null.
    if (f in p) check(p.field_checks != null && p.field_checks[f] != null, `${id}: ${f} is recorded, so field_checks.${f} must say why`);
    else check(p.field_checks == null || p.field_checks[f] == null, `${id}: field_checks.${f} without a ${f} value (write ${f}: null for a null with its reason)`);
  }

  if (Array.isArray(p.modalities))
    for (const m of p.modalities) check(MODALITIES.includes(m), `${id}: unknown modality "${m}"`);

  if (p.models_free !== undefined && p.models_free !== null) {
    check(Array.isArray(p.models_free) && p.models_free.every((m) => typeof m === 'string'), `${id}: models_free must be an array of strings or null`);
    if (Array.isArray(p.models_free)) {
      for (const model of p.models_free)
        check(typeof model !== 'string' || !hasHiddenChars(model), `${id}: models_free must not contain control, bidirectional or zero-width characters`);
    }
  }

  if (p.models_url !== undefined) {
    check(isPublicHttpsUrl(p.models_url), `${id}: models_url must be the provider's public HTTPS model catalogue`);
  }

  // category follows free_type: a one-time signup balance is a trial; a free
  // tier that renews (daily/monthly quota, monthly credit) or never runs out
  // is ongoing. The two fields split the README, the explorer and the
  // collections, so they must not disagree.
  if (p.free_type !== undefined && p.category !== undefined) {
    const expected = p.free_type === 'trial-credit' ? 'trial' : 'ongoing';
    check(p.category === expected, `${id}: free_type "${p.free_type}" belongs in category "${expected}" (got "${p.category}")`);
  }

  // rate_limits states limits, not models or prices: either a number with a
  // limit unit (RPM, tokens/day, requests/min, concurrency, credits...) or an
  // explicit statement that the provider publishes none. A model list or a
  // pricing note here showed up as the "rate limits" row on compare pages.
  check(rateLimitsOk(p.rate_limits), `${id}: rate_limits must give a limit with a unit, or say the provider publishes none (got: "${String(p.rate_limits).slice(0, 60)}")`);

  // openai_base_url: null, or an http(s) URL; and it only makes sense when the API is OpenAI-compatible.
  if (p.openai_base_url !== undefined && p.openai_base_url !== null) {
    check(typeof p.openai_base_url === 'string' && URL_RE.test(p.openai_base_url), `${id}: openai_base_url must be an http(s) URL or null`);
    check(typeof p.openai_base_url !== 'string' || !hasHiddenChars(p.openai_base_url), `${id}: openai_base_url must not contain control, bidirectional or zero-width characters`);
    check(p.openai_compatible !== false, `${id}: openai_base_url is set but openai_compatible is false`);
  }

  // env_key: the name of the env var holding the API key (never the value).
  if (p.env_key !== undefined) {
    check(typeof p.env_key === 'string' && /^[A-Z][A-Z0-9_]*$/.test(p.env_key), `${id}: env_key must be an UPPER_SNAKE env var name`);
  }
  // added: optional provenance date (when the entry first entered the dataset).
  if (p.added !== undefined) {
    check(DATE_RE.test(p.added || ''), `${id}: added must be YYYY-MM-DD`);
    check(!DATE_RE.test(p.added || '') || p.added <= todayUtc, `${id}: added (${p.added}) is after today in UTC (${todayUtc}); write the dates of the dataset in UTC (date -u +%F)`);
  }
  // Live-probe fields (independent of docs `verified`).
  if (p.last_probed !== undefined && p.last_probed !== null) {
    check(DATE_RE.test(p.last_probed), `${id}: last_probed must be YYYY-MM-DD or null`);
  }
  if (p.probe_status !== undefined && p.probe_status !== null) {
    check(['live', 'auth-ok', 'auth-failed', 'tier-ended', 'rate-limited', 'error'].includes(p.probe_status), `${id}: invalid probe_status`);
    check(DATE_RE.test(p.last_probed || ''), `${id}: probe_status set but last_probed missing`);
  }

  // Score inputs. is_text_llm is explicit on every entry. model_tier is derived, never typed: it must
  // equal the tier of its cited rating, and it only exists for a continuous free text-LLM offer (a
  // one-time trial credit is not continuous free access). free_limits are published numbers with a source.
  check(typeof p.is_text_llm === 'boolean', `${id}: is_text_llm must be true or false on every entry`);
  const tier = p.model_tier ?? null;
  const src = p.model_tier_source ?? null;
  check((tier === null) === (src === null), `${id}: model_tier and model_tier_source go together (both set or both null)`);
  if (tier !== null && src !== null) {
    check(tier === tierForRating(src.rating), `${id}: model_tier ${tier} does not match the cited rating ${src.rating} (expected ${tierForRating(src.rating)})`);
    check(Number.isInteger(src.votes) && src.votes >= MODEL_TIER_MIN_VOTES, `${id}: the rated row needs at least ${MODEL_TIER_MIN_VOTES} votes`);
    check(Array.isArray(src.ci) && src.ci.length === 2 && src.ci[0] <= src.rating && src.rating <= src.ci[1], `${id}: model_tier_source.ci must be [lower, upper] around the rating`);
    check((src.boundary === true) === nearBoundary(src.ci), `${id}: model_tier_source.boundary must be ${nearBoundary(src.ci)} for ci ${JSON.stringify(src.ci)} (crosses or is within 5 points of a threshold)`);
    check(p.is_text_llm === true, `${id}: model_tier only applies to a text-LLM offer`);
    check(p.free_type !== 'trial-credit', `${id}: a one-time trial credit is not continuous free access, so it carries no model_tier`);
    check(DATE_RE.test(src.snapshot || '') && src.snapshot <= todayUtc, `${id}: model_tier_source.snapshot must be a date not after today in UTC`);
  }
  if (p.free_limits != null) {
    check(p.free_type !== 'trial-credit', `${id}: a one-time trial credit is not continuous free access, so it carries no free_limits`);
    check(DATE_RE.test(p.free_limits.checked || '') && p.free_limits.checked <= todayUtc, `${id}: free_limits.checked must be a date not after today in UTC`);
    check(URL_RE.test(p.free_limits.source || ''), `${id}: free_limits.source must be the provider's page (http/https)`);
    // free_limits.per_model: numbers for one exact ID of models_free, once per ID, never empty (lib/free-limits.mjs).
    errors.push(...perModelLimitErrors(p));
  }

  // data_policy: what the provider itself says about prompts (see docs/comparison-dimensions.md).
  if (p.data_policy != null) {
    const dp = p.data_policy;
    check(dp.trains_on_prompts != null || dp.retention != null, `${id}: data_policy must state trains_on_prompts or retention (an all-null policy records nothing)`);
    check(DATE_RE.test(dp.checked || '') && dp.checked <= todayUtc, `${id}: data_policy.checked must be a date not after today in UTC`);
    check(isPublicHttpsUrl(dp.source), `${id}: data_policy.source must be the provider's public HTTPS page`);
    // The provider's own sentence and its condition: plain text only (no control, bidirectional or zero-width characters).
    for (const [k, max] of [['quote', 400], ['note', 300]]) {
      if (dp[k] == null) continue;
      check(typeof dp[k] === 'string' && dp[k].trim().length >= 1 && dp[k].length <= max, `${id}: data_policy.${k} must be text of 1 to ${max} characters`);
      check(typeof dp[k] !== 'string' || !hasHiddenChars(dp[k]), `${id}: data_policy.${k} must not contain control, bidirectional or zero-width characters`);
    }
    check(dp.quote == null || dp.trains_on_prompts != null || dp.retention != null, `${id}: a data_policy sentence goes with a stated part`);
    // plan_named: whether the sentence itself names the free or trial plan (true), was read and does not (false), or was not checked (null or absent).
    check(dp.plan_named == null || typeof dp.plan_named === 'boolean', `${id}: data_policy.plan_named must be true, false or null`);
  }

  // field_checks: why a tri-state flag holds its value (stated, or the reason a null stays null), and why free_limits or
  // data_policy is absent (dataset 2.17.0). See docs/comparison-dimensions.md.
  errors.push(...fieldCheckErrors(p, { today: todayUtc }));
  // The receipts rule: a flag with a value carries the provider's own sentence (a stated check with its quote).
  errors.push(...unsourcedFlagErrors(p, { today: allowlistToday }));

  // external_ids: every value is an id of the newest snapshot of its catalog; an omitted key is never an error.
  errors.push(...externalIdErrors(p, externalCatalogs.snapshots));

  // published_speed: the provider's own speed figure for a model of its free sample, quoted from its own page (issue #606; see docs/comparison-dimensions.md).
  errors.push(...publishedSpeedErrors(p, { today: todayUtc }));

  // no_expiry: the provider's own statement that a one-time trial credit does not expire (see docs/comparison-dimensions.md).
  if (p.no_expiry != null) {
    check(p.free_type === 'trial-credit', `${id}: no_expiry applies only to a one-time trial credit (on a continuous free tier a null expires already means no end)`);
    check(p.expires == null, `${id}: no_expiry and a non-null expires contradict each other`);
    check(DATE_RE.test(p.no_expiry.checked || '') && p.no_expiry.checked <= todayUtc, `${id}: no_expiry.checked must be a date not after today in UTC`);
    check(URL_RE.test(p.no_expiry.source || ''), `${id}: no_expiry.source must be the provider's page (http/https)`);
    check(typeof p.no_expiry.quote === 'string' && p.no_expiry.quote.trim().length >= 1 && p.no_expiry.quote.length <= 300, `${id}: no_expiry.quote must be the passage, 1 to 300 characters`);
  }

  // anonymous_access: the provider's own statement that the API can be called with no account (issue #182; see docs/comparison-dimensions.md).
  if (p.anonymous_access != null) {
    const aa = p.anonymous_access;
    check(DATE_RE.test(aa.checked || '') && aa.checked <= todayUtc, `${id}: anonymous_access.checked must be a date not after today in UTC`);
    check(URL_RE.test(aa.source || ''), `${id}: anonymous_access.source must be the provider's page (http/https)`);
    check(typeof aa.quote === 'string' && aa.quote.trim().length >= 1 && aa.quote.length <= 300, `${id}: anonymous_access.quote must be the passage, 1 to 300 characters`);
    check(aa.note == null || (typeof aa.note === 'string' && aa.note.trim().length >= 1 && aa.note.length <= 300), `${id}: anonymous_access.note must be 1 to 300 characters or null`);
  }

  // Integrity core: a verified entry must carry a dated, real source link.
  if (p.verified) {
    check(DATE_RE.test(p.last_verified || ''), `${id}: verified entry needs a YYYY-MM-DD last_verified`);
    check(!DATE_RE.test(p.last_verified || '') || p.last_verified <= todayUtc, `${id}: last_verified (${p.last_verified}) is after today in UTC (${todayUtc}); write the dates of the dataset in UTC (date -u +%F)`);
    check(isPublicHttpsUrl(p.docs_url), `${id}: verified entry needs a public HTTPS docs_url (primary source)`);
  } else {
    check(p.last_verified === null, `${id}: unverified entry must have last_verified: null`);
    // The site turns docs_url into links: an unverified row may leave it empty, never another scheme.
    check(p.docs_url === '' || /^https:\/\//.test(p.docs_url), `${id}: docs_url must be empty or an https:// URL`);
  }
}

function rateLimitsOk(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const LIMIT_UNIT = /(rpm|rpd|tpm|tpd|rps|req|request|call|token|minute|\bmin\b|hour|day|month|second|\/s\b|neuron|concurren|credit|char|page|parallel)/i;
  const NONE_PUBLISHED = /not (publicly |numerically )?(published|specified|stated|documented|disclosed)|no (numeric|fixed|published)|unpublished|in[- ]console|after sign-in|shown only|queue-based|no rpm/i;
  return (/\d/.test(text) && LIMIT_UNIT.test(text)) || NONE_PUBLISHED.test(text);
}

// ---------- programs.json (credit programs) ----------
let programCount = 0;
try {
  const prog = JSON.parse(readFileSync(join(ROOT, 'data/programs.json'), 'utf8'));
  for (const group of ['startups', 'research']) {
    if (!Array.isArray(prog[group]) || !prog[group].length) { errors.push(`programs.json: "${group}" must be a non-empty array`); continue; }
    for (const r of prog[group]) {
      const id = r.name || '(unknown program)';
      programCount++;
      check(!!(r.name && r.what && r.who), `programs/${id}: name, what and who are required`);
      check(URL_RE.test(r.url || ''), `programs/${id}: url must be http(s)`);
      check(['yes', 'partial', 'no'].includes(r.funds), `programs/${id}: funds must be yes/partial/no`);
      if (group === 'research') check(!!r.audience, `programs/${id}: research entries need an audience`);
    }
  }
} catch (e) { errors.push('programs.json: ' + e.message); }

// ---------- gpu-compute.json (Free GPU compute: a section apart from the ranking) ----------
// Skipped for fixture runs (argv[2]), like best.json: a fixture providers.json must not be failed by it.
let gpuComputeCount = 0;
if (!FIXTURE_MODE) {
  try {
    const gpu = JSON.parse(readFileSync(join(ROOT, 'data/gpu-compute.json'), 'utf8'));
    const gpuSchema = JSON.parse(readFileSync(join(ROOT, 'data/gpu-compute.schema.json'), 'utf8'));
    const gpuAjv = new Ajv2020({ allErrors: true, strict: true });
    addFormats(gpuAjv);
    const gpuValidate = gpuAjv.compile(gpuSchema);
    if (!gpuValidate(gpu)) for (const e of gpuValidate.errors) errors.push(`gpu-compute.json: ${e.instancePath || '/'} ${e.message}`);
    errors.push(...gpuComputeErrors(gpu, new Set(data.providers.map((p) => p.slug))));
    gpuComputeCount = gpu.entries.length;
  } catch (e) { errors.push('gpu-compute.json: ' + e.message); }
}

// ---------- coding-tools.json (Free AI coding tools: a section apart from the ranking) ----------
// Skipped for fixture runs (argv[2]) like gpu-compute.json.
if (!FIXTURE_MODE) {
  try {
    const toolsSchema = JSON.parse(readFileSync(join(ROOT, 'data/coding-tools.schema.json'), 'utf8'));
    const toolsAjv = new Ajv2020({ allErrors: true, strict: true });
    addFormats(toolsAjv);
    const toolsValidate = toolsAjv.compile(toolsSchema);
    // Two files, one schema and one set of rules: the tools with their own free plan and the tools you connect your own key to.
    const toolSlugs = new Set(data.providers.map((p) => p.slug));
    const seenToolSlugs = new Set();
    for (const file of ['coding-tools.json', 'coding-tools-own-key.json']) {
      const tools = JSON.parse(readFileSync(join(ROOT, 'data', file), 'utf8'));
      if (!toolsValidate(tools)) for (const e of toolsValidate.errors) errors.push(`${file}: ${e.instancePath || '/'} ${e.message}`);
      errors.push(...codingToolsErrors(tools, toolSlugs));
      for (const e of tools.entries) { if (seenToolSlugs.has(e.slug)) errors.push(`${file}: the slug ${e.slug} is in both coding-tools files`); seenToolSlugs.add(e.slug); }
    }
  } catch (e) { errors.push('coding-tools.json: ' + e.message); }
}

// The time-boxed exceptions to the receipts rule: well-formed and still needed (scripts/lib/field-checks.mjs).
errors.push(...unsourcedAllowlistErrors(data.providers ?? []));

// ---------- quotes.json (the register of the passages the data_policy rows quote) ----------
// Consistency only, offline: the sentence of each row, each phrase of a note between guillemets and each claim about a whole page
// have an entry. It does not say the page says that today (npm run verify-quotes reads the pages). Skipped for fixture runs (argv[2]).
if (!FIXTURE_MODE) {
  try { errors.push(...quoteErrors(data, JSON.parse(readFileSync(QUOTES_FILE, 'utf8')), { today: todayUtc })); }
  catch (e) { errors.push('quotes.json: ' + e.message); }
  // the weekly report of verify-quotes is optional; when it is there it has to agree with the register
  try {
    const reportFile = join(ROOT, 'data/quotes-report.json');
    if (existsSync(reportFile)) errors.push(...reportErrors(JSON.parse(readFileSync(reportFile, 'utf8')), JSON.parse(readFileSync(QUOTES_FILE, 'utf8'))));
  } catch (e) { errors.push('quotes-report.json: ' + e.message); }
}

// ---------- best.json (editorial ranking must only feature verified providers) ----------
// Reads data/best.json, the editorial ranking (see the header of
// scripts/lib/best.mjs), and reports every pick that bestPickErrors rejects.
// Fixture runs pass a temp providers.json as argv[2] and skip this check, so
// the on-disk ranking cannot fail them (a fixture that un-verifies typhoon
// would otherwise trip this instead of the rule under test). The dedicated
// tests of bestPickErrors, against fabricated lists, are in scripts/best.test.mjs.
if (!FIXTURE_MODE) {
  try {
    const best = JSON.parse(readFileSync(join(ROOT, 'data/best.json'), 'utf8'));
    for (const e of bestPickErrors(best, data.providers ?? [])) errors.push(e);
  } catch (e) {
    errors.push('best.json: ' + e.message);
  }
}

// ---------- probe-report.json (consistency with the current dataset) ----------
// The report is a probe artifact, not a build output. The drift gate lists it
// (generated-targets.mjs) only so an uncommitted probe run is noticed; it never
// checks the content. This is the only place that keeps it honest: every slug must be a
// provider that exists TODAY (a stale entry, like the github-models one that
// survived nine days after the provider was retired, fails here), count must
// match results, and probed_at must be a date.
const probeFile = process.argv[3] ? resolve(process.argv[3]) : join(ROOT, 'data/probe-report.json');
try {
  const report = JSON.parse(readFileSync(probeFile, 'utf8'));
  const slugs = new Set((data.providers ?? []).map((p) => p.slug));
  const seen = new Set();
  check(DATE_RE.test(report.probed_at || ''), 'probe-report: probed_at must be YYYY-MM-DD');
  check(Array.isArray(report.results), 'probe-report: results must be an array');
  for (const r of report.results ?? []) {
    check(slugs.has(r.slug), `probe-report: "${r.slug}" is not a current provider (stale entry)`);
    check(!seen.has(r.slug), `probe-report: duplicate slug "${r.slug}"`);
    seen.add(r.slug);
  }
  check(report.count === (report.results ?? []).length, `probe-report: count (${report.count}) must equal results.length (${(report.results ?? []).length})`);
} catch (e) { errors.push('probe-report.json: ' + e.message); }

// ---------- provider counts quoted in prose (README, docs, editorial copy) ----------
// A typed "69 verified providers" outlived the dataset it described. Prose must use a
// {verified}/{providers} token or a FIG marker; any literal count that disagrees fails.
// NOT exhaustive: it only recognises "N verified providers", "all N providers" and "N/M providers".
// A count written another way is not caught, so prefer a token over a typed number everywhere.
{
  const figs = providerFigures(data.providers);
  const sources = ['README.md', 'CONTRIBUTING.md', 'GOVERNANCE.md', 'data/best.json',
    ...readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f)];
  for (const rel of sources) errors.push(...figureErrors(readFileSync(join(ROOT, rel), 'utf8'), figs, rel));
}

// ---------- editorial ratings (data/editorial.json) ----------
try {
  errors.push(...editorialErrors(JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8')), data.providers));
} catch (e) { errors.push('editorial.json: ' + e.message); }

// ---------- provider summaries (data/provider-summaries.json) ----------
// Each line of a summary is sourced, dated and taken from the provider's own pages.
try {
  errors.push(...summaryErrors(JSON.parse(readFileSync(join(ROOT, 'data/provider-summaries.json'), 'utf8')), data.providers));
} catch (e) { errors.push('provider-summaries.json: ' + e.message); }

// ---------- nothing paid in the dataset ----------
// The `partner` field is retired: the schema allows no extra property on a provider, so it fails there. Relations with
// money live in data/sponsorships.json, never in a provider's record.
try {
  errors.push(...agreementsErrors(JSON.parse(readFileSync(join(ROOT, 'data/sponsorships.json'), 'utf8')), { slugs: (data.providers ?? []).map((p) => p.slug), today: todayUtc }));
} catch (e) { errors.push('sponsorships.json: ' + e.message); }

// ---------- the cross-file data checks (not-free, stale claims, redirects, client configs) ----------
// Each reads more than providers.json, and the dataset build refuses a client config that fails its guard; running them
// here makes `npm run validate` report them first. They read the other files of data/, so fixture runs (argv[2]) skip them like best.json. A check whose input file is
// unreadable (quotes.json, best.json, not-free.json) waits: that file is reported once, by its own check.
if (!FIXTURE_MODE) {
  const providers = data.providers ?? [];
  const readData = (file) => JSON.parse(readFileSync(resolve(ROOT, 'data', file), 'utf8'));
  const readOrNull = (file) => { try { return readData(file); } catch { return null; } };
  const quotes = readOrNull(QUOTES_FILE)?.entries ?? null;
  // "Notably NOT free" (data/not-free.json): the README section and the /not-free/ page.
  let notFree = null;
  try { notFree = readData('not-free.json'); } catch (e) { errors.push('data/not-free.json: ' + e.message); }
  if (notFree && quotes) for (const e of notFreeErrors(notFree, { providers, quotes })) errors.push('data/not-free.json: ' + e);
  // "What other sources get wrong" (data/stale-claims.json): its messages already name the file.
  let staleClaims = null;
  try { staleClaims = readData('stale-claims.json'); } catch (e) { errors.push('data/stale-claims.json: ' + e.message); }
  if (staleClaims && quotes) errors.push(...staleClaimErrors(staleClaims, { providers, quotes, today: todayUtc }));
  // Retired URLs (data/redirects.json) against the published provider and compare paths; the static compare pairs come
  // from data/best.json (lib/compare-pairs.mjs).
  let redirects = null;
  try { redirects = readData('redirects.json'); } catch (e) { errors.push('data/redirects.json: ' + e.message); }
  let comparePaths = null;
  try { comparePaths = selectComparePairs(resolveBestEntries(readData('best.json'), providers).map((e) => e.p)).map((cp) => cp.path); } catch { /* reported by the best.json check above */ }
  if (redirects && comparePaths && notFree) {
    for (const e of redirectErrors(redirects, { providerSlugs: providers.map((p) => p.slug), comparePaths, notFree })) errors.push('data/redirects.json: ' + e);
  }
  // ADVISORY-007: a build may run without validate.mjs, so the dataset build refuses a client config whose key points at a
  // host that is not pinned for it (publishableClientConfigs throws); the same guard runs here.
  try { publishableClientConfigs({ version: data.version, generated: data.generated, providers }); } catch (e) { errors.push(e.message); }
}

const notesWarnings = notesSourceHostWarnings(data.providers ?? []);
if (notesWarnings.length) {
  const providerCount = new Set(notesWarnings.map(({ provider }) => provider)).size;
  console.log(`⚠ notes source-host warnings (${providerCount} provider${providerCount === 1 ? '' : 's'}):`);
  for (const warning of notesWarnings) {
    const sources = warning.sourceDomains.length ? warning.sourceDomains.join(', ') : 'none';
    console.log(`  - ${warning.provider}: ${warning.url} (host ${warning.host} is not covered by structured source domains: ${sources})`);
  }
}

// Citations outside the provider's own site: advisory, after the notes warnings. Fixture runs (argv[2]) do not read quotes.json.
let citationQuoteEntries = [];
if (!FIXTURE_MODE) { try { citationQuoteEntries = JSON.parse(readFileSync(QUOTES_FILE, 'utf8')).entries ?? []; } catch { /* reported by the quotes.json check */ } }
const citationWarnings = citationSourceHostWarnings(data.providers ?? [], citationQuoteEntries);
if (citationWarnings.length) {
  const providerCount = new Set(citationWarnings.map(({ provider }) => provider)).size;
  console.log(`⚠ citation source-host warnings (${providerCount} provider${providerCount === 1 ? '' : 's'}):`);
  for (const warning of citationWarnings) {
    console.log(`  - ${warning.provider}: ${warning.field}: ${warning.url} (host ${warning.host} is not on the provider's official domains: ${warning.officialDomains.join(', ')})`);
  }
  console.log("  Cite the provider's own page, or say in the pull request why another page is the official source.");
}

if (errors.length) {
  console.error(`✗ validation failed (${errors.length} issue${errors.length > 1 ? 's' : ''}):`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

// RELEASING.md rule 5, as a warning only: a contributor knows the pull request number only after opening it.
// In a pull request's CI (not for fixture runs) the warning names the exact text with the pull request's number, also as
// GitHub annotations; the exit code never depends on it. Elsewhere it is the generic warning below.
const fragments = readFragments(ROOT);
const prNumber = FIXTURE_MODE ? null : pullRequestNumber(process.env);
const prHints = pullRequestHints({ pr: prNumber, changed: prNumber ? pullRequestChangedFiles(ROOT) : null, fragments, isGenerated: isGeneratedOutput });
const uncitedFragments = fragments.filter((f) => !prHints.handled.has(f.name)).flatMap((f) => uncitedEntries(f.name, f.text));
if (prHints.lines.length) console.warn(prHints.lines.join('\n'));
for (const message of prHints.annotations) console.log(warningAnnotation(message));
if (uncitedFragments.length) console.warn(`⚠ changelog entries in changes/unreleased/ with no #NNN (add the pull request number before release):\n${uncitedFragments.map((e) => `  - ${e}`).join('\n')}`);
console.log(`✓ valid — ${data.providers.length} providers (dataset v${data.version}) + ${programCount} credit programs.`);
