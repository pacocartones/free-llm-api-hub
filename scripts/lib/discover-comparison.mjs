// Publishers whose free models on OpenRouter we already understand — either we
// list them as a first-party free provider, or they are only ever reachable via
// an aggregator (no direct free API to add). Keeps the "uncovered" list signal-
// rich. Extend as leads get triaged.
const KNOWN_PUBLISHERS = new Set([
  'openrouter', 'google', 'mistralai', 'mistral', 'meta-llama', 'meta',
  'microsoft', 'nvidia', 'qwen', 'alibaba', 'deepseek', 'moonshotai',
  'z-ai', 'zai', 'nousresearch', 'openai', 'cohere', 'ai21', 'minimax',
  'tencent', 'baidu', 'bytedance', 'stepfun', 'sarvamai',
]);

const publisherOf = (id) => (id.includes('/') ? id.slice(0, id.indexOf('/')) : id);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// OpenRouter's `~vendor/family-latest` ids always redirect to another model of the catalogue, so they are not models of their own.
export const isAliasId = (id) => typeof id === 'string' && id.startsWith('~');
export const isFreeModelId = (id) => typeof id === 'string' && id.endsWith(':free') && !isAliasId(id);

export function freeModelIds(catalogue) {
  return [...new Set((catalogue.data || [])
    .map((m) => m.id)
    .filter(isFreeModelId))].sort();
}

// Compare sorted, unique live IDs without fetching or reading files.
// A missing snapshot establishes a baseline; an empty one is a prior run.
export function compareDiscovery(freeIds, providers, snapshot) {
  const publishers = [...new Set(freeIds.map(publisherOf))].sort();

  // Cross-reference publishers against our first-party providers (loose name
  // match) plus the KNOWN set, so "uncovered" reads as genuine research leads.
  const providerKeys = new Set();
  for (const p of providers) {
    providerKeys.add(norm(p.slug));
    providerKeys.add(norm(p.name));
  }
  const covered = (pub) => {
    const n = norm(pub);
    if (KNOWN_PUBLISHERS.has(pub) || KNOWN_PUBLISHERS.has(n)) return true;
    for (const k of providerKeys) if (k && (k.includes(n) || n.includes(k))) return true;
    return false;
  };
  const uncoveredPublishers = publishers.filter((p) => !covered(p));

  const prevIds = new Set(snapshot?.free_model_ids || []);
  const prevPubs = new Set(snapshot?.publishers || []);
  const newModels = snapshot ? freeIds.filter((id) => !prevIds.has(id)) : [];
  const goneModels = snapshot ? (snapshot.free_model_ids || []).filter((id) => !freeIds.includes(id)) : [];
  const newPublishers = snapshot ? publishers.filter((p) => !prevPubs.has(p)) : [];

  return { publishers, newModels, goneModels, newPublishers, uncoveredPublishers };
}
