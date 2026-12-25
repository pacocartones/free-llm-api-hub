// fetch-models.mjs — refresh `models_free` from providers' own /models endpoints.
//
// This is a MAINTENANCE script (like staleness.mjs), not part of the build.
// Its output is non-deterministic (live model catalogs change), so a human runs
// it, reviews the diff, and commits data/providers.json. The build then
// regenerates everything else deterministically from the committed file.
//
//   node scripts/fetch-models.mjs            # public endpoints only
//   node scripts/fetch-models.mjs --write    # actually write data/providers.json
//   node scripts/fetch-models.mjs --self-test
//
// Key-gated providers are refreshed only when the matching env var is set
// (e.g. GROQ_API_KEY). Without it, that provider is left untouched — never
// blanked. Fetched IDs are real; nothing here is guessed.

import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serialize, roundTripError } from './_serialize.mjs';
import { keyHostError } from './lib/key-hosts.mjs';
import { discardBody, readBoundedJson, ResponseTooLargeError } from './lib/bounded-read.mjs';
import { isFreeModelId } from './lib/discover-comparison.mjs';
import {
  assertCredentialFree, configuredCredentials, safeModelIds, UnsafeProviderOutputError,
} from './lib/provider-output-safety.mjs';

const FILE = new URL('../data/providers.json', import.meta.url);
const SAMPLE = 8; // cap: models_free is a *sample*, not the full catalog
const TIMEOUT = 20000;

class ProviderFetchError extends Error {}

// --- extractors: each returns a de-duped, sorted sample of real model IDs -----

// Deterministic, publisher-diverse sample: round-robin across the vendor
// prefix (before "/") so the sample reads as a representative spread rather
// than an alphabetical clump of one vendor. Publishers are visited largest
// catalogue first (ties alphabetical): with more publishers than slots, an
// alphabetical walk only ever reached vendors starting with A–D, so the
// sample showed niche, older models instead of a provider's main lines.
// Final list is sorted.
export const sample = (ids, preferred = []) => {
  const available = new Set(ids.filter(Boolean));
  // Preferences are advisory: only use IDs returned by the current catalog.
  // Deduplicate them, preserve the configured order, and respect the sample cap.
  const out = [...new Set(preferred)].filter((id) => available.has(id)).slice(0, SAMPLE);
  const selected = new Set(out);
  const groups = new Map();
  for (const id of [...new Set(ids.filter(Boolean))].filter((id) => !selected.has(id)).sort()) {
    const pub = id.includes('/') ? id.slice(0, id.indexOf('/')) : id;
    (groups.get(pub) || groups.set(pub, []).get(pub)).push(id);
  }
  const keys = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length || (a < b ? -1 : a > b ? 1 : 0));
  for (let i = 0; out.length < SAMPLE && keys.some((k) => groups.get(k).length); i++) {
    const g = groups.get(keys[i % keys.length]);
    if (g.length) out.push(g.shift());
  }
  return out.sort();
};

// Keyed requests refuse redirects so the Authorization header can never be
// replayed to a host other than the pinned one (lib/key-hosts.mjs). Bodies are
// read with a byte cap; the fetch implementation is injectable for tests.
export async function getJson(url, headers, { fetchImpl = fetch } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  const keyed = Boolean(headers && Object.keys(headers).some((h) => h.toLowerCase() === 'authorization'));
  try {
    try {
      const res = await fetchImpl(url, { headers, signal: ctrl.signal, redirect: keyed ? 'error' : 'follow' });
      if (!res.ok) {
        discardBody(res);
        throw new ProviderFetchError(`HTTP ${res.status}`);
      }
      try {
        return await readBoundedJson(res);
      } catch (error) {
        if (error instanceof ResponseTooLargeError) throw new ProviderFetchError('response too large');
        if (error && error.name === 'AbortError') throw error;
        throw new ProviderFetchError('invalid JSON');
      }
    } catch (error) {
      if (error instanceof ProviderFetchError) throw error;
      if (error && error.name === 'AbortError') throw new ProviderFetchError('request timed out');
      throw new ProviderFetchError('request failed');
    }
  } finally {
    clearTimeout(t);
  }
}

// Model IDs verified on 2026-12-25 (nvidia-nim: the model page on build.nvidia.com says "Free Endpoint: Available") and, in the
// provider's public API catalogue, on 2026-11-14 (modelscope).
// Preferences remain advisory: sample() ignores IDs absent from a live response.
export const PREFERRED_MODELS = {
  'nvidia-nim': [
    'minimaxai/minimax-m3.1-flash',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    'nvidia/nemotron-3-ultra-550b-a55b',
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'poolside/laguna-xs-2.1',
    'stepfun-ai/step-5-preview',
    'thinkingmachines/inkling-2-small',
  ],
  modelscope: [
    'deepseek-ai/DeepSeek-V4-Flash-0731',
    'MiniMax/MiniMax-M3',
    'Qwen/Qwen3.5-397B-A17B',
    'ZhipuAI/GLM-5.2',
  ],
};

// Pollinations: regular models (not paid-only, not community) from the OpenAI-shaped catalogue.
export const pollinationsFreeIds = (d) => (Array.isArray(d && d.data) ? d.data : [])
  .filter((m) => m && m.paid_only === false && m.community !== true && typeof m.id === 'string')
  .map((m) => m.id);

// A standard OpenAI-shaped /models list that needs no key. The JSON fetcher is
// injectable so tests can exercise retrieval without making a network request.
export const openaiPublic = (url, fetchJson = getJson) => async () => {
  const d = await fetchJson(url);
  return (d.data || []).map((m) => m.id);
};

// Public endpoints — no API key required.
const PUBLIC = {
  openrouter: async () => {
    const d = await getJson('https://openrouter.ai/api/v1/models');
    // Keep only genuinely-free models (the :free suffix), a diverse spread.
    return d.data.map((m) => m.id).filter(isFreeModelId);
  },
  // Pollinations' current OpenAI-shaped catalogue. Its free usage is the Quest balance, which the FAQ says covers
  // regular models but not paid-only ones; community models are left out of the sample. (The legacy
  // text.pollinations.ai/models listed a single "anonymous" model, and anonymous access ended on 2026-11-01.)
  pollinations: async () => pollinationsFreeIds(await getJson('https://gen.pollinations.ai/v1/models')),
  // Free credit / free-inference tiers with public OpenAI-shaped catalogs.
  // NVIDIA's catalogue also lists retired models and models served only by paid partners, with nothing to tell them apart,
  // so only the ones checked in PREFERRED_MODELS count.
  'nvidia-nim': async () => (await openaiPublic('https://integrate.api.nvidia.com/v1/models')()).filter((id) => PREFERRED_MODELS['nvidia-nim'].includes(id)),
  // A suffix after a colon names an external API provider, called with the user's own key and billed by that provider
  // (https://www.modelscope.cn/docs/model-service/API-Inference/api-provider), so those ids are not free here.
  modelscope: async () => (await openaiPublic('https://api-inference.modelscope.cn/v1/models')()).filter((id) => !String(id).includes(':')),
  // Typhoon's /models is public and returns a bare array, not the OpenAI
  // {data: [...]} shape — handle both so the extractor survives a shape change.
  typhoon: async () => {
    const d = await getJson('https://api.opentyphoon.ai/v1/models');
    const list = Array.isArray(d) ? d : (d.data || []);
    return list.map((m) => m.id);
  },
};

// The canonical registry of providers whose /models endpoint is public. This
// list is deliberately separate from the PUBLIC map: an extractor that quietly
// vanishes (the ollama-cloud incident — an edit replaced its entry and the
// provider went stale for a whole session) or a stale entry otherwise slips
// through silently. The self-test fails if PUBLIC and this registry diverge,
// so adding or removing a public extractor is an explicit, reviewed change.
// ollama-cloud was removed on 2026-11-20: https://ollama.com/api/tags lists the whole public
// model catalogue, not the models usable on Ollama's free cloud access, so --write would have
// recorded every model as free (see #455). The provider is also verified: false. Add a new
// extractor only if Ollama publishes an endpoint that identifies its free subset.
const PUBLIC_REQUIRED = [
  'openrouter',
  'pollinations',
  'nvidia-nim',
  'modelscope',
  'typhoon',
];

// Key-gated providers exposing a standard OpenAI-compatible /models endpoint.
// The base URL is read from the provider's own openai_base_url in the data.
const KEYED = {
  groq: 'GROQ_API_KEY',
  cerebras: 'CEREBRAS_API_KEY',
  sambanova: 'SAMBANOVA_API_KEY',
  scaleway: 'SCALEWAY_API_KEY',
  'wandb-inference': 'WANDB_API_KEY',
};

async function openaiModels(baseUrl, key) {
  const d = await getJson(`${baseUrl.replace(/\/$/, '')}/models`, {
    Authorization: `Bearer ${key}`,
  });
  return (d.data || []).map((m) => m.id);
}

// --- self-test: serializer must round-trip the file byte-for-byte -----------

function selfTest() {
  const err = roundTripError(readFileSync(FILE, 'utf8'));
  if (err) {
    console.error('✗ serializer does not round-trip.\n  ' + err);
    process.exit(1);
  }
  // Extractor-registry guard: every extractor slug must exist in the dataset
  // (a stale extractor silently skips in main), and PUBLIC must exactly match
  // the PUBLIC_REQUIRED registry — a deleted extractor otherwise goes
  // unnoticed until the provider's sample is stale (the ollama-cloud case).
  const { providers } = JSON.parse(readFileSync(FILE, 'utf8'));
  const slugs = new Set(providers.map((p) => p.slug));
  const bySlug = Object.fromEntries(providers.map((p) => [p.slug, p]));
  const orphaned = [...Object.keys(PUBLIC), ...Object.keys(KEYED)].filter((s) => !slugs.has(s));
  if (orphaned.length) {
    console.error('✗ extractor slug(s) not in data/providers.json: ' + orphaned.join(', ') + ' — remove the extractor or restore the provider.');
    process.exit(1);
  }
  const keyDrift = Object.entries(KEYED)
    .filter(([slug, envVar]) => bySlug[slug].env_key !== envVar)
    .map(([slug, envVar]) => `${slug}: extractor ${envVar}, dataset ${bySlug[slug].env_key || '(missing)'}`);
  if (keyDrift.length) {
    console.error('✗ keyed extractor env mismatch:\n  ' + keyDrift.join('\n  '));
    process.exit(1);
  }
  const registered = Object.keys(PUBLIC).sort();
  const required = [...PUBLIC_REQUIRED].sort();
  if (JSON.stringify(registered) !== JSON.stringify(required)) {
    console.error(`✗ PUBLIC extractors drifted from the registry.
  registered: ${registered.join(', ')}
  required:   ${required.join(', ')}`);
    process.exit(1);
  }
  console.log('✓ serializer round-trips data/providers.json exactly');
  console.log('✓ extractor registry intact (' + Object.keys(PUBLIC).length + ' public, ' + Object.keys(KEYED).length + ' keyed)');
}

// --- main -------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) return selfTest();
  selfTest(); // never write if the serializer can't reproduce the file

  const write = args.includes('--write');
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  const credentials = configuredCredentials(data.providers);
  const logCredentialFree = (message) => {
    assertCredentialFree(message, credentials);
    console.log(message);
  };
  const bySlug = Object.fromEntries(data.providers.map((p) => [p.slug, p]));

  const jobs = [];
  for (const [slug, fn] of Object.entries(PUBLIC)) {
    if (bySlug[slug]) jobs.push({ slug, run: fn, kind: 'public' });
  }
  for (const [slug, envVar] of Object.entries(KEYED)) {
    const p = bySlug[slug];
    if (!p) continue;
    const key = process.env[envVar];
    if (!key) {
      console.log(`- ${slug}: skipped (set ${envVar} to refresh)`);
      continue;
    }
    if (!p.openai_base_url) {
      console.log(`- ${slug}: skipped (no openai_base_url in data)`);
      continue;
    }
    const hostError = keyHostError({ env_key: envVar, openai_base_url: p.openai_base_url });
    if (hostError) {
      console.log(`- ${slug}: skipped (${hostError})`);
      continue;
    }
    jobs.push({ slug, run: () => openaiModels(p.openai_base_url, key), kind: 'keyed' });
  }

  let changed = 0;
  const failed = [];
  for (const { slug, run } of jobs) {
    try {
      const safeIds = safeModelIds(await run(), credentials);
      // The model behind model_tier leads the sample while the catalogue lists it, so the tier never cites a model the list leaves out.
      const preferred = [bySlug[slug].model_tier_source?.model, ...(PREFERRED_MODELS[slug] ?? [])];
      const ids = safeModelIds(sample(safeIds, preferred), credentials);
      if (!ids.length) {
        logCredentialFree(`- ${slug}: endpoint returned no usable IDs, left unchanged`);
        continue;
      }
      const prev = bySlug[slug].models_free;
      const same = Array.isArray(prev) && prev.length === ids.length && prev.every((v, i) => v === ids[i]);
      bySlug[slug].models_free = ids;
      if (same) {
        logCredentialFree(`= ${slug}: ${ids.length} models (unchanged)`);
      } else {
        logCredentialFree(`✓ ${slug}: ${ids.length} models — ${ids.join(', ')}`);
        changed++;
      }
    } catch (e) {
      if (e instanceof UnsafeProviderOutputError) throw e;
      const reason = e instanceof ProviderFetchError ? e.message : 'invalid response';
      logCredentialFree(`✗ ${slug}: fetch failed (${reason}), left unchanged`);
      failed.push(slug);
    }
  }
  const noneRead = failed.length > 0 && failed.length === jobs.length;

  if (write && changed) {
    const out = serialize(data);
    assertCredentialFree(out, credentials);
    writeFileSync(FILE, out);
    logCredentialFree(`\n→ wrote data/providers.json (${changed} provider(s) updated). Now run: npm run build`);
  } else if (changed) {
    logCredentialFree(`\n${changed} provider(s) would change. Re-run with --write to apply.`);
  } else if (!noneRead) {
    logCredentialFree('\nNo changes.');
  }
  if (failed.length) logCredentialFree(`\nCould not read ${failed.length} of ${jobs.length} catalogues: ${failed.join(', ')}.`);
  if (noneRead) process.exitCode = 1;
}

// Importing this module in tests must not trigger network requests or mutate data.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
