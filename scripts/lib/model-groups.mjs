// model-groups.mjs — the rules over the model groups of lib/model-keys.mjs that are not page markup: the sample caveat
// every model record repeats, which model pages may be indexed, and the order of a group's providers. The model pages
// (lib/model-pages.mjs) and the free-model matrix of the API (lib/models-api.mjs) both read them from here, so the API
// does not depend on a page renderer.

import { comparator } from './sort.mjs';

/** The fixed sample caveat. Every model page carries it, word for word (the tests look for it). */
export const MODEL_SAMPLE_CAVEAT = "Model lists are a sample and change often; confirm on the provider's catalogue before you build.";

/**
 * Which model pages search engines may index (the rest are built, linked from /models/, and carry noindex):
 *   'multi-provider' - two or more verified providers list the model. The default until the maintainer
 *                      chooses (spec 1.6 leaves the rule open; this is the narrower, thin-content-safe one).
 *   'quickstart'     - the spec's proposal: two or more verified providers, or one verified provider with its
 *                      own quickstart (openai_compatible and a base URL).
 */
export const MODEL_PAGE_INDEX_RULES = Object.freeze(['multi-provider', 'quickstart']);
export const MODEL_PAGE_INDEX_RULE = 'multi-provider';

export const hasQuickstart = (p) => p.openai_compatible === true && typeof p.openai_base_url === 'string' && /^https:\/\//i.test(p.openai_base_url);

/** Whether the page may be indexed. An unverified provider never counts. */
export function isIndexable(group, rule = MODEL_PAGE_INDEX_RULE) {
  if (!MODEL_PAGE_INDEX_RULES.includes(rule)) throw new Error(`unknown model page index rule: ${rule}`);
  const verified = group.entries.filter((e) => e.p.verified === true);
  if (verified.length >= 2) return true;
  return rule === 'quickstart' && verified.some((e) => hasQuickstart(e.p));
}

/** Entries in the explorer's "recommended" order (the same comparator the explorer runs). */
export const sortedEntries = (group) => [...group.entries].sort((a, b) => comparator('recommended', 1, a.p, b.p));
