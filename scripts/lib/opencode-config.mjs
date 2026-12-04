// opencode-config.mjs — an OpenCode configuration fragment generated from the dataset.
//
// Two outputs, both under /api/v1/, next to litellm.yaml:
//   - opencode.json       a `providers` block to merge into your own opencode.json
//   - opencode.meta.json  dataset version and each provider's docs_url and last_verified
//
// Format, read on 2026-11-29:
//   https://opencode.ai/docs/providers/ ("Custom": a `providers` object keyed by provider ID, each with `name`,
//     `env`, `package: "@opencode/ai/providers/openai-compatible"`, `settings.baseURL` and a `models` map keyed
//     by the OpenCode model ID; the Ollama example sets `settings.apiKey` to "{env:OLLAMA_API_KEY}")
//   https://opencode.ai/docs/config/ (`{env:VARIABLE_NAME}` substitution inside JSON strings; the schema at
//     https://opencode.ai/config.json is the source of truth for accepted fields)
// The schema closes the top level, each provider and each model (additionalProperties: false), so the dataset
// version and the provider's docs_url cannot ride along in opencode.json; they go to opencode.meta.json. The
// older `provider` / `npm: "@ai-sdk/openai-compatible"` / `options` shape is marked deprecated in that schema and
// is not used.
//
// Same eligibility as the other client configs (clientConfigProviders): verified, OpenAI-compatible, with an
// openai_base_url and an env_key. The key is only ever referenced as {env:<env_key>}, never written. Provider IDs
// are `fllmh-<slug>` so they never collide with a provider OpenCode already ships. Models are the dataset's
// sampled models_free; a provider without a sample gets an empty `models` map.
//
// Pure functions of their input, so the output is byte-stable for a given dataset.
import { clientConfigProviders } from './client-config.mjs';

export const OPENCODE_SCHEMA = 'https://opencode.ai/config.json';
export const OPENCODE_PACKAGE = '@opencode/ai/providers/openai-compatible';
export const OPENCODE_FORMAT_DOCS = ['https://opencode.ai/docs/providers/', 'https://opencode.ai/docs/config/'];
export const OPENCODE_FORMAT_READ = '2026-11-29';
export const OPENCODE_ID_PREFIX = 'fllmh-';

// OpenCode substitutes only {env:…} and {file:…} in strings, so a base-URL placeholder OpenCode cannot fill is
// rewritten for this output only (data/providers.json and the other client configs keep it as recorded).
export const OPENCODE_URL_PLACEHOLDERS = Object.freeze({
  'cloudflare-workers-ai': Object.freeze({ '{account_id}': '{env:CLOUDFLARE_ACCOUNT_ID}' }),
});
const opencodeBaseURL = (p) =>
  Object.entries(OPENCODE_URL_PLACEHOLDERS[p.slug] ?? {}).reduce((url, [from, to]) => url.replaceAll(from, to), p.openai_base_url);
// True when the base URL opencode.json publishes still has a placeholder the user must fill by hand, i.e. one
// left after removing the {env:…} and {file:…} references OpenCode substitutes itself.
const hasUnsubstitutedPlaceholder = (url) => /[{}]/.test(url.replace(/\{(?:env|file):[^{}]+\}/g, ''));

const freeModels = (p) => (Array.isArray(p.models_free) ? p.models_free.filter((m) => typeof m === 'string' && m !== '') : []);

/** The opencode.json fragment: `$schema` and `providers`, nothing OpenCode's schema would reject. */
export function opencodeConfig({ providers }) {
  const out = {};
  for (const p of clientConfigProviders(providers)) {
    const models = {};
    for (const m of freeModels(p)) models[m] = { name: m };
    out[`${OPENCODE_ID_PREFIX}${p.slug}`] = {
      name: `${p.name} (free tier)`,
      env: [p.env_key],
      package: OPENCODE_PACKAGE,
      settings: { baseURL: opencodeBaseURL(p), apiKey: `{env:${p.env_key}}` },
      models,
    };
  }
  return { $schema: OPENCODE_SCHEMA, providers: out };
}

/** The fields opencode.json cannot carry, keyed by the same provider IDs. */
export function opencodeMeta({ version, generated, providers }) {
  const out = {};
  for (const p of clientConfigProviders(providers)) {
    out[`${OPENCODE_ID_PREFIX}${p.slug}`] = {
      slug: p.slug,
      docs_url: p.docs_url ?? null,
      last_verified: p.last_verified ?? null,
      models_sampled: freeModels(p).length > 0,
      base_url_has_placeholder: hasUnsubstitutedPlaceholder(opencodeBaseURL(p)),
    };
  }
  return {
    dataset: 'free-llm-api-hub',
    version,
    generated,
    description: 'Companion to opencode.json: dataset version and, per OpenCode provider ID, the provider docs_url and last_verified. Free-tier terms change without notice; check docs_url before relying on a provider.',
    format: { docs: OPENCODE_FORMAT_DOCS, read: OPENCODE_FORMAT_READ, schema: OPENCODE_SCHEMA },
    count: Object.keys(out).length,
    providers: out,
  };
}

const json = (obj) => JSON.stringify(obj, null, 2) + '\n';

/** Both files as text, ready to write. */
export function opencodeFiles({ version, generated, providers }) {
  return { config: json(opencodeConfig({ providers })), meta: json(opencodeMeta({ version, generated, providers })) };
}
