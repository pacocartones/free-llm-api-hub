// compat-awesome.mjs — /api/v1/compat/awesome-free-llm-apis.json: the dataset in the shape of the `data.json` of
// mnfst/awesome-free-llm-apis (CC0-1.0), so a tool that reads that file can read ours by changing one URL.
//
// Only the shape comes from there (a copy of the reference file is kept in scripts/fixtures/compat/ for the tests);
// every value comes from data/providers.json. It is a lossy projection: the text LLM providers of the client configs
// (lib/client-config.mjs: verified, OpenAI-compatible, with a key variable whose host is pinned, ADVISORY-007), one model
// row per (provider, model) pair of /api/v1/models.json. Readers of that shape send the user's key to `baseUrl`, so the
// list comes only from publishableClientConfigs(), the guard every client config passes. Where the reference
// shape asks for a value the dataset does not record, the row carries the reference file's own "not stated" marker
// (UNKNOWN) or null, never an estimate. The extra fields (slug, source, freshness...) are ignored by readers of the
// reference shape. Pure and deterministic: byte-stable for a given dataset.

import { groupModels } from './model-keys.mjs';
import { limitsForModel, LIMIT_KEYS } from './free-limits.mjs';
import { freshnessAt, freeNow } from './status.mjs';

/** The credit line of docs/integrators.md ("Use and attribution"). */
export const COMPAT_ATTRIBUTION = 'Free-tier data: [Free LLM API Hub](https://freellmapihub.com/) (MIT)';
/** The reference file's marker for a string value it does not state. */
export const UNKNOWN = '—';

const https = (u) => (typeof u === 'string' && /^https:\/\/\S+$/i.test(u) ? u : null);
const text = (s) => (typeof s === 'string' && s.trim() ? s : null);

const MODALITY = { text: 'Text', vision: 'Vision', image: 'Image', audio: 'Audio', embeddings: 'Embeddings', rerank: 'Rerank', ocr: 'OCR' };
const UNIT = {
  requests_per_second: 'RPS', requests_per_minute: 'RPM', requests_per_day: 'RPD', requests_per_month: 'requests/month',
  tokens_per_minute: 'TPM', tokens_per_day: 'TPD', tokens_per_month: 'tokens/month',
};
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * The providers of the file: the text LLMs among `clientProviders`, the providers publishableClientConfigs() accepted
 * (verified, OpenAI-compatible, with an env_key pinned to the host of their https base URL), in dataset order.
 */
export const compatProviders = (clientProviders) => (clientProviders || []).filter((p) => p.is_text_llm === true && p.verified === true && https(p.openai_base_url));

/** The numeric limits as a short text ("30 RPM, 1,000 RPD"), or null when there are none. */
export function limitsText(limits) {
  const parts = LIMIT_KEYS.filter((k) => limits && Number.isInteger(limits[k])).map((k) => `${thousands(limits[k])} ${UNIT[k]}`);
  return parts.length ? parts.join(', ') : null;
}

/** "Text + Vision" from the provider's free modalities. */
const modalityText = (p) => (Array.isArray(p.modalities) ? p.modalities.map((m) => MODALITY[m] || m).join(' + ') : '') || UNKNOWN;

/** A two-letter ISO country code as its flag emoji, else null. */
const flagOf = (country) => (/^[A-Z]{2}$/.test(country || '') ? String.fromCodePoint(...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : null);

/** One model row: provider `p` listing model `id`, named as its model group. */
export function compatModel(p, id, groupName) {
  const lim = limitsForModel(p, id);
  return {
    id,
    name: groupName || id,
    context: UNKNOWN,
    maxOutput: UNKNOWN,
    modality: modalityText(p),
    rateLimit: (lim.limits && limitsText(lim.limits)) || text(p.rate_limits) || UNKNOWN,
    free_limits: lim.limits ? { ...lim.limits, applies_to: lim.applies_to, scope: lim.scope ?? null, source: lim.source ?? null, checked: lim.checked ?? null } : null,
  };
}

/** One provider object in the reference shape, plus our extras. `rows` are its [id, group name] pairs. */
export function compatProvider(p, rows, { asOf, site }) {
  const country = text(p.country);
  return {
    name: p.name,
    category: p.category,
    country,
    flag: flagOf(country),
    url: https(p.keys_url) || p.docs_url,
    baseUrl: p.openai_base_url,
    description: p.free_tier,
    footnoteRef: null,
    models: rows.map(([id, name]) => compatModel(p, id, name)),
    slug: p.slug,
    source: `${site}/p/${p.slug}`,
    last_verified: p.last_verified ?? null,
    freshness: freshnessAt(p, asOf),
    free_now: freeNow(p),
    multi_account_forbidden: p.multi_account_forbidden ?? null,
    limit_circumvention_forbidden: p.limit_circumvention_forbidden ?? null,
  };
}

/**
 * The body of the file after the shared API envelope. `providers` is the dataset's list, `clientProviders` the
 * providers of the client configs (publishableClientConfigs().providers); the model rows are the (provider, model)
 * pairs of /api/v1/models.json (groupModels over the whole dataset), in the order of the provider's models_free.
 */
export function compatBody({ providers, clientProviders, asOf, site }) {
  if (!Array.isArray(clientProviders)) throw new Error('the compat export lists only the providers of the guarded client configs (publishableClientConfigs)');
  const rowsBySlug = new Map();
  for (const g of groupModels(providers)) {
    for (const { id, p } of g.entries) {
      if (!rowsBySlug.has(p.slug)) rowsBySlug.set(p.slug, new Map());
      rowsBySlug.get(p.slug).set(id, g.name);
    }
  }
  const list = compatProviders(clientProviders).map((p) => {
    const rows = rowsBySlug.get(p.slug) || new Map();
    return compatProvider(p, (p.models_free || []).filter((id) => rows.has(id)).map((id) => [id, rows.get(id)]), { asOf, site });
  });
  return {
    description: 'The text LLM providers of the client configs (verified, OpenAI-compatible, with an API-key variable pinned to the host of their base URL, as in openai-clients.json) in the shape of the data.json of mnfst/awesome-free-llm-apis (CC0-1.0), so tools that read that file can read this one. A lossy projection: context and maxOutput are not recorded here, and the full record of every model is /api/v1/models.json.',
    schema: `${site}/api/v1/compat/awesome-free-llm-apis.schema.json`,
    attribution: COMPAT_ATTRIBUTION,
    lastUpdated: asOf,
    providers: list,
  };
}
