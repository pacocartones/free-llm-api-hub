// dataset-outputs.mjs — the files of the dataset, at the paths the site serves them: providers.json, providers.csv,
// scores.json, the two badges, the change feeds (changes.xml, changes.atom) and every file of the static API under
// api/v1/. One function per file (or per family of files: the slices and the modality files), each a pure function of
// datasetInputs() (lib/dataset-inputs.mjs) and of the schema files under data/.
//
// `npm run dataset` (scripts/dataset.mjs) writes them under dist/dataset/ with writeDatasetFiles(), at the path the
// site serves each one. No page markup.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { changesRss, changesAtom, ATOM_PATH, changesApiBody, CHANGES_WINDOW_WEEKS } from './changes.mjs';
import { apiV1ProviderSchema, projectApiV1Changes, toApiV1Provider } from './api-v1.mjs';
import { statusPayload } from './status.mjs';
import { providersCsv } from './provider-csv.mjs';
import { PODIUM_SIZE } from './best.mjs';
import { SCORE_WEIGHTS, EDITORIAL_WEIGHT, EDITORIAL_DEFAULT, MIN_CONFIRMED, TOP_SIZE, editorialRating } from './score.mjs';
import { opencodeFiles } from './opencode-config.mjs';
import { groupModels } from './model-keys.mjs';
import { modelsApiBody } from './models-api.mjs';
import { compatBody } from './compat-awesome.mjs';
import { API_SLICES, API_MODS } from './dataset-inputs.mjs';

// Every JSON file of the dataset is written the same way: two-space indent and a final newline.
const json = (obj) => JSON.stringify(obj, null, 2) + '\n';
const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));
// A schema of the API is the file under data/ as it is, byte for byte.
const copy = (root, rel) => readFileSync(join(root, rel));
const r1 = (x) => Math.round(x * 10) / 10;

/** The envelope every API v1 file starts with. */
export const apiBase = ({ data, asOf, site }) => ({ dataset: 'free-llm-api-hub', version: data.version, generated: asOf, license: 'MIT', homepage: `${site}/`, docs: `${site}/api/` });

// ---------- files at the root ----------
/** providers.json: the whole dataset, without env_key. */
export const providersJson = ({ data, publicProviders }) => json({ ...data, providers: publicProviders });
/** providers.csv: the documented scalar projection for spreadsheets (lib/provider-csv.mjs). */
export const providersCsvFile = ({ data, asOf, publicProviders }) => providersCsv({ version: data.version, generated: asOf, providers: publicProviders });
/** scores.json: the score of every eligible provider, as the /compare/ tables read it. */
export const scoresJson = ({ asOf, scoreMap }) => json({ generated: asOf, scores: scoreMap });
/** badge-verified.json: the shields.io endpoint of the verified badge (deterministic per dataset). */
export const badgeVerifiedJson = ({ badgeVerified }) => json(badgeVerified);
/** badge-freshness.json: the shields.io endpoint of the freshness badge, graded at `today` (date-relative, never committed). */
export const badgeFreshnessJson = ({ freshness }) => json(freshness.badge);
// Both feeds read the projected weeks of api/v1/changes.json, so a subscriber and an API client see the same changes;
// each published monthly report is one more item in both.
/** changes.xml: the RSS change feed. */
export const changesXml = ({ apiV1ChangeWeeks, site, reportFeed }) => changesRss(apiV1ChangeWeeks, { site, reports: reportFeed });
/** changes.atom: the Atom twin of changes.xml. */
export const changesAtomFile = ({ apiV1ChangeWeeks, site, asOf, reportFeed }) => changesAtom(apiV1ChangeWeeks, { site, updated: asOf, reports: reportFeed });

// ---------- api/v1/ ----------
/** api/v1/providers.json. v1 published commercial_ok as boolean|null; the additive commercial_ok_condition carries the reason. */
export function apiProviders(inputs) {
  const providers = inputs.publicProviders.map(toApiV1Provider);
  return json({ ...apiBase(inputs), count: providers.length, providers });
}

/** api/v1/programs.json: the credit programs of data/programs.json. */
export const apiPrograms = (inputs) => json({ ...apiBase(inputs), schema: inputs.site + '/api/v1/programs.schema.json', startups: inputs.programs.startups, research: inputs.programs.research });
export const apiProgramsSchema = ({ root }) => copy(root, 'data/programs.schema.json');

/** api/v1/history.json: the git-mined events in their published shape (date, kind, fields, text); before/after values are in changes.json. */
export function apiHistory(inputs) {
  const historyPublic = Object.fromEntries(Object.entries(inputs.historyBySlug).map(([slug, events]) => [slug, events.map(({ changes, commit, ...e }) => e)]));
  return json({ ...apiBase(inputs), description: 'Per-provider change history mined from the git log of providers.json.', schema: inputs.site + '/api/v1/history.schema.json', history: historyPublic });
}
export const apiHistorySchema = ({ root }) => copy(root, 'data/history.schema.json');

/** api/v1/changes.json: the same weeks as changes.xml, with every field change in full (contract v1, changes.schema.json). */
export const apiChanges = (inputs) => json({ ...apiBase(inputs), description: `Field-level provider changes (from/to), grouped by ISO week, newest first: the last ${CHANGES_WINDOW_WEEKS} weeks ending at the newest change. Mined from the git log of providers.json. Each week matches the item of the same guid in changes.xml.`, ...changesApiBody(inputs.apiV1ChangeWeeks, { site: inputs.site }) });
export const apiChangesSchema = ({ root }) => copy(root, 'data/changes.schema.json');

/** api/v1/models.json: the free-model matrix (model x provider), from the same groups as the model pages (lib/models-api.mjs). */
export function apiModels(inputs) {
  const body = modelsApiBody(groupModels(inputs.providers), { site: inputs.site });
  return json({ ...apiBase(inputs), description: 'The free-model matrix: one record per model, with every provider that lists it in its free-model sample, the exact model ID, the limits that apply to it (published for that ID or provider-wide, marked) and where each row can be checked. Model lists are a sample and change often.', ...body });
}
export const apiModelsSchema = ({ root }) => copy(root, 'data/models.schema.json');

// env_key is operational (which secret to use): a pick carries the provider as providers.json serves it, without it.
const publicProvider = ({ env_key, ...rest }) => rest;

/** api/v1/best.json: the top 10 by the score, in rank order, each pick with its full verified profile. */
export function apiBest(inputs) {
  const { site, asOf, topList } = inputs;
  return json({ ...apiBase(inputs), description: 'The top 10 free LLM APIs by the FLLMAPIHUB score, in rank order, with the score and its parts. Never padded to ten. Every pick carries its full verified profile. Method: ' + site + '/best/methodology/', schema: site + '/api/v1/best.schema.json', updated: asOf, count: topList.length, picks: topList.map((e) => ({ rank: e.rank, podium: e.podium, score: Math.round(e.total * 10) / 10, math: Math.round(e.math * 10) / 10, editorial: Math.round(e.editorial * 10) / 10, confirmed: e.confirmed, of: e.of, parts: Object.fromEntries(Object.entries(e.parts).map(([k, v]) => [k, Math.round(v * 10) / 10])), tier_near_threshold: e.boundary, ...toApiV1Provider(publicProvider(e.p)) })) });
}
export const apiBestSchema = ({ root }) => copy(root, 'data/best.schema.json');

/** api/v1/score.json: the whole score, not only the top 10. Same numbers as best.json (one rounding rule, one source). */
export function apiScore(inputs) {
  const { site, providers, editorial, rankedAll, topList } = inputs;
  return json({
    ...apiBase(inputs),
    description: 'The FLLMAPIHUB score of every eligible provider (verified and inside the freshness window), best first, with its parts and how many of its inputs the data confirms. Method: ' + site + '/best/methodology/',
    schema: site + '/api/v1/score.schema.json',
    method: site + '/best/methodology/',
    weights: { ...SCORE_WEIGHTS, editorial: EDITORIAL_WEIGHT },
    editorial_default: EDITORIAL_DEFAULT,
    editorial_neutral: providers.every((p) => editorialRating(editorial, p.slug) === EDITORIAL_DEFAULT),
    min_confirmed: MIN_CONFIRMED,
    top_size: TOP_SIZE,
    podium_size: PODIUM_SIZE,
    count: rankedAll.length,
    providers: rankedAll.map((r) => {
      const top = topList.find((e) => e.p.slug === r.slug);
      return {
        slug: r.slug, name: r.name, is_text_llm: r.provider.is_text_llm === true,
        score: r1(r.total), math: r1(r.math), editorial: r1(r.editorial), confirmed: r.confirmed, of: r.of,
        parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, r1(v)])),
        meets_minimum: r.confirmed >= MIN_CONFIRMED, in_top: !!top, top_rank: top ? top.rank : null, tier_near_threshold: r.boundary,
      };
    }),
  });
}
export const apiScoreSchema = ({ root }) => copy(root, 'data/score.schema.json');

/**
 * api/v1/free-gpu.json: the Free GPU compute section, apart from the provider ranking. It is the data file as it is
 * (data/gpu-compute.json), with its contract v1 and a JSON Schema at a stable URL; it carries no count of providers and
 * nothing here is read by any other file of the API.
 */
export function apiFreeGpu(inputs) {
  const { root, site } = inputs;
  const freeGpu = readJson(root, 'data/gpu-compute.json');
  return json({
    ...apiBase(inputs),
    description: 'Services that give free GPU time, apart from the provider ranking: each value with the sentence it rests on and the day it was read; a value the provider did not state reads not_stated. Page: ' + site + '/free-gpu/',
    schema: site + '/api/v1/free-gpu.schema.json',
    page: site + '/free-gpu/',
    count: freeGpu.entries.length,
    entries: freeGpu.entries,
    notes: freeGpu.notes || [],
  });
}
export const apiFreeGpuSchema = ({ root }) => copy(root, 'data/free-gpu.schema.json');

/** api/v1/coding-tools.json: the Free AI coding tools section (data/coding-tools.json as it is), apart from the provider ranking. */
export function apiCodingTools(inputs) {
  const { root, site } = inputs;
  const codingTools = readJson(root, 'data/coding-tools.json');
  return json({
    ...apiBase(inputs),
    description: 'Coding tools that say they have a free plan, apart from the provider ranking: each value with the sentence it rests on and the day it was read; a value the tool did not state reads not_stated, which is never no. Page: ' + site + '/coding-tools/',
    schema: site + '/api/v1/coding-tools.schema.json',
    page: site + '/coding-tools/',
    count: codingTools.entries.length,
    entries: codingTools.entries,
    notes: codingTools.notes || [],
  });
}
export const apiCodingToolsSchema = ({ root }) => copy(root, 'data/coding-tools-api.schema.json');

/**
 * api/v1/coding-tools-own-key.json: the coding tools that are free themselves while inference is paid with your own key or
 * a free API. A file of its own so the contract of coding-tools.json never changes and the two lists never mix in a client.
 */
export function apiCodingToolsOwnKey(inputs) {
  const { root, site } = inputs;
  const codingToolsOwnKey = readJson(root, 'data/coding-tools-own-key.json');
  return json({
    ...apiBase(inputs),
    description: 'Coding tools that are free themselves while inference is paid with your own key or a free API, apart from the provider ranking and from the tools with their own free plan: each value with the sentence it rests on and the day it was read; a value the tool did not state reads not_stated, which is never no. Page: ' + site + '/coding-tools/#own-key',
    schema: site + '/api/v1/coding-tools-own-key.schema.json',
    page: site + '/coding-tools/#own-key',
    count: codingToolsOwnKey.entries.length,
    entries: codingToolsOwnKey.entries,
    notes: codingToolsOwnKey.notes || [],
  });
}
export const apiCodingToolsOwnKeySchema = ({ root }) => copy(root, 'data/coding-tools-own-key-api.schema.json');

/**
 * api/v1/status.json: one small freshness record per provider, keyed by slug, for routers that poll (lib/status.mjs).
 * Graded at asOf, never the clock; its last_change comes from the git-mined change list, so it is git-log derived.
 */
export const apiStatus = (inputs) => json(statusPayload({ base: apiBase(inputs), asOf: inputs.asOf, providers: inputs.publicProviders, changes: projectApiV1Changes(inputs.allFieldChanges), schemaUrl: inputs.site + '/api/v1/status.schema.json' }));
export const apiStatusSchema = ({ root }) => copy(root, 'data/status.schema.json');

/** api/v1/<name>.json: the providers of one slice (API_SLICES of lib/dataset-inputs.mjs). */
export function apiSlice(inputs, name) {
  const list = inputs.publicProviders.filter(API_SLICES[name]).map(toApiV1Provider);
  return json({ ...apiBase(inputs), slice: name, count: list.length, providers: list });
}

/** api/v1/modality/<m>.json: the providers with a free modality m (API_MODS). */
export function apiModality(inputs, m) {
  const list = inputs.publicProviders.filter((p) => (p.modalities || []).includes(m)).map(toApiV1Provider);
  return json({ ...apiBase(inputs), modality: m, count: list.length, providers: list });
}

// Client configs (LiteLLM proxy + OpenAI SDK) for the verified OpenAI-compatible providers. These are the only API files
// that publish env_key: the NAME of the variable holding the user's own key, never a value (lib/client-config.mjs). They come
// from inputs.clientConfigs, which datasetInputs() builds behind the ADVISORY-007 guard (publishableClientConfigs).
/** api/v1/openai-clients.json. */
export const apiOpenaiClients = (inputs) => json({ ...apiBase(inputs), description: 'Base URL, API-key env var name and sampled free models for every verified OpenAI-compatible provider. Plug into any OpenAI SDK; confirm free-tier terms in docs_url first.', schema: inputs.site + '/api/v1/openai-clients.schema.json', count: inputs.clientConfigs.clients.length, clients: inputs.clientConfigs.clients });
export const apiOpenaiClientsSchema = ({ root }) => copy(root, 'data/openai-clients.schema.json');
/** api/v1/litellm.yaml. */
export const apiLitellm = ({ clientConfigs }) => clientConfigs.yaml;
// OpenCode fragment for the providers of litellm.yaml (published only once publishableClientConfigs accepted their hosts).
const opencode = ({ data, asOf, providers }) => opencodeFiles({ version: data.version, generated: asOf, providers });
/** api/v1/opencode.json. */
export const apiOpencode = (inputs) => opencode(inputs).config;
/** api/v1/opencode.meta.json. */
export const apiOpencodeMeta = (inputs) => opencode(inputs).meta;

/**
 * api/v1/compat/awesome-free-llm-apis.json: the text LLM providers of the client configs in the shape of the data.json of
 * mnfst/awesome-free-llm-apis, for tools that read that file (lib/compat-awesome.mjs). Its readers send the user's key to
 * baseUrl, so its list comes from inputs.clientConfigs, built behind the ADVISORY-007 guard like openai-clients.json.
 * A lossy projection; models.json is the full record.
 */
export const apiCompatAwesome = (inputs) => json({ ...apiBase(inputs), ...compatBody({ providers: inputs.publicProviders, clientProviders: inputs.clientConfigs?.providers, asOf: inputs.asOf, site: inputs.site }) });
export const apiCompatAwesomeSchema = ({ root }) => copy(root, 'data/compat-awesome-free-llm-apis.schema.json');

/** api/v1/schema.json: the v1 provider schema, projected from data/schema.json. */
export const apiSchema = ({ root }) => json(apiV1ProviderSchema(readJson(root, 'data/schema.json')));

/** api/v1/index.json: the endpoints of the API, relative to /api/. */
export function apiIndex(inputs) {
  const { publicProviders, programs } = inputs;
  const apiEndpoints = {
    providers: 'v1/providers.json',
    programs: 'v1/programs.json',
    'programs-schema': 'v1/programs.schema.json',
    history: 'v1/history.json',
    'history-schema': 'v1/history.schema.json',
    changes: 'v1/changes.json',
    'changes-schema': 'v1/changes.schema.json',
    models: 'v1/models.json',
    'models-schema': 'v1/models.schema.json',
    status: 'v1/status.json',
    'status-schema': 'v1/status.schema.json',
    best: 'v1/best.json',
    'best-schema': 'v1/best.schema.json',
    score: 'v1/score.json',
    'score-schema': 'v1/score.schema.json',
    'free-gpu': 'v1/free-gpu.json',
    'free-gpu-schema': 'v1/free-gpu.schema.json',
    'coding-tools': 'v1/coding-tools.json',
    'coding-tools-schema': 'v1/coding-tools.schema.json',
    'coding-tools-own-key': 'v1/coding-tools-own-key.json',
    'coding-tools-own-key-schema': 'v1/coding-tools-own-key.schema.json',
    schema: 'v1/schema.json',
    'openai-clients': 'v1/openai-clients.json',
    'openai-clients-schema': 'v1/openai-clients.schema.json',
    litellm: 'v1/litellm.yaml',
    opencode: 'v1/opencode.json',
    'opencode-meta': 'v1/opencode.meta.json',
    slices: Object.fromEntries(Object.keys(API_SLICES).map((s) => [s, `v1/${s}.json`])),
    modality: Object.fromEntries(API_MODS.map((m) => [m, `v1/modality/${m}.json`])),
    compat: {
      'awesome-free-llm-apis': 'v1/compat/awesome-free-llm-apis.json',
      'awesome-free-llm-apis-schema': 'v1/compat/awesome-free-llm-apis.schema.json',
    },
  };
  const ongoing = publicProviders.filter((p) => p.category === 'ongoing').length;
  const trial = publicProviders.filter((p) => p.category === 'trial').length;
  return json({ ...apiBase(inputs), description: 'Static, versioned JSON over the free-llm-api-hub dataset. Paths are relative to /api/v1/. Regenerated on every dataset change; no query params, no auth, no rate limits.', counts: { providers: publicProviders.length, ongoing, trial, programs: programs.startups.length + programs.research.length }, endpoints: apiEndpoints });
}

// ---------- the whole dataset ----------
/**
 * Every file of the dataset as [served path, content] (content is a string or, for the schemas copied from data/, a
 * Buffer), in a fixed order. The served path is relative to the site root and to dist/dataset/.
 */
export function datasetFiles(inputs) {
  return [
    ['providers.json', providersJson(inputs)],
    ['providers.csv', providersCsvFile(inputs)],
    ['scores.json', scoresJson(inputs)],
    ['badge-verified.json', badgeVerifiedJson(inputs)],
    ['badge-freshness.json', badgeFreshnessJson(inputs)],
    ['changes.xml', changesXml(inputs)],
    [ATOM_PATH.slice(1), changesAtomFile(inputs)],
    ['api/v1/providers.json', apiProviders(inputs)],
    ['api/v1/programs.json', apiPrograms(inputs)],
    ['api/v1/programs.schema.json', apiProgramsSchema(inputs)],
    ['api/v1/history.json', apiHistory(inputs)],
    ['api/v1/history.schema.json', apiHistorySchema(inputs)],
    ['api/v1/changes.json', apiChanges(inputs)],
    ['api/v1/changes.schema.json', apiChangesSchema(inputs)],
    ['api/v1/models.json', apiModels(inputs)],
    ['api/v1/models.schema.json', apiModelsSchema(inputs)],
    ['api/v1/best.json', apiBest(inputs)],
    ['api/v1/best.schema.json', apiBestSchema(inputs)],
    ['api/v1/score.json', apiScore(inputs)],
    ['api/v1/score.schema.json', apiScoreSchema(inputs)],
    ['api/v1/free-gpu.json', apiFreeGpu(inputs)],
    ['api/v1/free-gpu.schema.json', apiFreeGpuSchema(inputs)],
    ['api/v1/coding-tools.json', apiCodingTools(inputs)],
    ['api/v1/coding-tools.schema.json', apiCodingToolsSchema(inputs)],
    ['api/v1/coding-tools-own-key.json', apiCodingToolsOwnKey(inputs)],
    ['api/v1/coding-tools-own-key.schema.json', apiCodingToolsOwnKeySchema(inputs)],
    ['api/v1/status.json', apiStatus(inputs)],
    ['api/v1/status.schema.json', apiStatusSchema(inputs)],
    ...Object.keys(API_SLICES).map((name) => [`api/v1/${name}.json`, apiSlice(inputs, name)]),
    ...API_MODS.map((m) => [`api/v1/modality/${m}.json`, apiModality(inputs, m)]),
    ['api/v1/openai-clients.json', apiOpenaiClients(inputs)],
    ['api/v1/openai-clients.schema.json', apiOpenaiClientsSchema(inputs)],
    ['api/v1/litellm.yaml', apiLitellm(inputs)],
    ['api/v1/opencode.json', apiOpencode(inputs)],
    ['api/v1/opencode.meta.json', apiOpencodeMeta(inputs)],
    ['api/v1/compat/awesome-free-llm-apis.json', apiCompatAwesome(inputs)],
    ['api/v1/compat/awesome-free-llm-apis.schema.json', apiCompatAwesomeSchema(inputs)],
    ['api/v1/schema.json', apiSchema(inputs)],
    ['api/v1/index.json', apiIndex(inputs)],
  ];
}

/** Writes every file of the dataset under `dir` (dist/dataset/) at its served path. Returns the files written. */
export function writeDatasetFiles(dir, inputs) {
  const files = datasetFiles(inputs);
  for (const [rel, content] of files) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  return files;
}

// The files mined from the git log of data/providers.json: their bytes follow the history, not only the tree.
export const GIT_LOG_DERIVED = new Set(['api/v1/history.json', 'api/v1/changes.json', 'api/v1/status.json', 'changes.xml', ATOM_PATH.slice(1)]);
// The files graded at the build's clock: they move with the calendar.
export const DATE_RELATIVE = new Set(['badge-freshness.json']);

/**
 * derived-fingerprints.json: the sha256 of every file of the dataset that depends on the tree alone, keyed by its path
 * under `prefix` (dist/dataset/), sorted. The date-relative files move with the calendar and the git-log-derived ones
 * with the history (their bytes shift across a squash merge), so neither can be pinned. The file is committed and
 * drift-gated, so a change to any pinned file of the dataset shows up in review without committing dist/.
 */
export function datasetFingerprints(files, prefix = 'dist/dataset/') {
  const pins = {};
  for (const [rel, content] of files) {
    if (DATE_RELATIVE.has(rel) || GIT_LOG_DERIVED.has(rel)) continue;
    pins[prefix + rel] = createHash('sha256').update(Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')).digest('hex');
  }
  return JSON.stringify(Object.fromEntries(Object.keys(pins).sort().map((k) => [k, pins[k]])), null, 2) + '\n';
}

/**
 * manifest.json of dist/dataset/: what was built, from which commit and how complete its history was. Deterministic for a
 * given tree and history: no build time, keys sorted at every level. `files` lists every file of the dataset (not the
 * manifest itself) with its sha256 and size.
 */
export function datasetManifest({ files, data, asOf, publicSha, historyComplete, headOfProvidersJson }) {
  const entries = {};
  for (const [rel, content] of files) {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    entries[rel] = { bytes: buf.length, date_relative: DATE_RELATIVE.has(rel), git_log_derived: GIT_LOG_DERIVED.has(rel), sha256: createHash('sha256').update(buf).digest('hex') };
  }
  const manifest = {
    schema_version: 1,
    dataset: 'free-llm-api-hub',
    dataset_version: data.version,
    as_of: asOf,
    public_sha: publicSha,
    history: { complete: historyComplete, head_of_providers_json: headOfProvidersJson },
    files: entries,
  };
  return json(sortKeys(manifest));
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
