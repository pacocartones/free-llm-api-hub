// dataset-diff.mjs — what a change does to the published dataset, for the "Derived files" summary of the drift gate
// (scripts/regenerate-guard.mjs drift-gate): which providers of data/providers.json changed, which files of the
// dataset (providers.json and /api/v1/*) a fresh build changes, and which scores move. Pure functions over values
// the caller reads; nothing here runs git or writes a file.

/** The fields whose value differs between two provider records, sorted. */
export function changedFields(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])).sort();
}

/** Providers added, removed and changed (with the fields that changed) between two lists of provider records. */
export function providerChanges(before = [], after = []) {
  const bySlug = (list) => new Map((Array.isArray(list) ? list : []).filter((p) => p && typeof p.slug === 'string').map((p) => [p.slug, p]));
  const b = bySlug(before);
  const a = bySlug(after);
  const added = [...a.keys()].filter((s) => !b.has(s)).sort();
  const removed = [...b.keys()].filter((s) => !a.has(s)).sort();
  const changed = [...a.keys()].filter((s) => b.has(s))
    .map((slug) => ({ slug, fields: changedFields(b.get(slug), a.get(slug)) }))
    .filter((c) => c.fields.length)
    .sort((x, y) => (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0));
  return { added, removed, changed };
}

/**
 * Scores that move between two score maps (slug -> { total, rank }, as scores.json publishes them): a provider whose
 * total or rank differs, or that enters or leaves the scored set. Largest move first, then by slug.
 */
export function scoreMoves(before = {}, after = {}) {
  const slugs = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const moves = [];
  for (const slug of slugs) {
    const from = before?.[slug] ?? null;
    const to = after?.[slug] ?? null;
    if (from?.total === to?.total && (from?.rank ?? null) === (to?.rank ?? null)) continue;
    moves.push({ slug, from: from?.total ?? null, to: to?.total ?? null, rankFrom: from?.rank ?? null, rankTo: to?.rank ?? null });
  }
  const size = (m) => Math.abs((m.to ?? 0) - (m.from ?? 0));
  return moves.sort((x, y) => size(y) - size(x) || (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0));
}

const API_FILE = /^(providers\.json|api\/v1\/.+)$/;

/**
 * The files of the dataset among providers.json and api/v1/* whose pins differ between two derived-fingerprints.json
 * objects (path -> sha256, paths under `prefix`). Returns null when the base pins none of these files under `prefix`
 * (nothing to compare with). Git-log and date-relative files are never pinned, so they never show here.
 */
export function apiFileChanges(beforePins = {}, afterPins = {}, prefix = 'dist/dataset/') {
  const pick = (pins) => new Map(Object.entries(pins ?? {})
    .filter(([k]) => k.startsWith(prefix) && API_FILE.test(k.slice(prefix.length)))
    .map(([k, v]) => [k.slice(prefix.length), v]));
  const b = pick(beforePins);
  const a = pick(afterPins);
  if (!b.size) return null;
  return [...new Set([...b.keys(), ...a.keys()])].filter((f) => b.get(f) !== a.get(f)).sort();
}

const fmt = (n) => (n === null || n === undefined ? '—' : String(n));
const rank = (r) => (r === null || r === undefined ? '' : ` #${r}`);

/** The markdown lines of the dataset-diff section. `max` bounds each list. */
export function datasetDiffLines({ providers, scores, apiFiles }, max = 50) {
  const lines = ['#### Dataset diff', ''];
  const cut = (list, render) => [...list.slice(0, max).map(render), ...(list.length > max ? [`- … and ${list.length - max} more`] : [])];
  const { added, removed, changed } = providers;
  if (!added.length && !removed.length && !changed.length) lines.push('No provider of `data/providers.json` changes.', '');
  else {
    lines.push(`Providers in \`data/providers.json\`: ${added.length} added, ${removed.length} removed, ${changed.length} changed.`, '');
    lines.push(...cut(added, (s) => `- added \`${s}\``), ...cut(removed, (s) => `- removed \`${s}\``),
      ...cut(changed, (c) => `- \`${c.slug}\`: ${c.fields.map((f) => `\`${f}\``).join(', ')}`), '');
  }
  if (apiFiles === null) lines.push('Files of the dataset: the base pins none, so there is nothing to compare with.', '');
  else if (!apiFiles.length) lines.push('`providers.json` and `/api/v1/*`: no file changes.', '');
  else lines.push(`\`providers.json\` and \`/api/v1/*\`: ${apiFiles.length} file(s) change.`, '', ...cut(apiFiles, (f) => `- \`/${f}\``), '');
  if (!scores.length) lines.push('No score moves.', '');
  else lines.push(`Score moves: ${scores.length}.`, '', ...cut(scores, (m) => `- \`${m.slug}\`: ${fmt(m.from)}${rank(m.rankFrom)} → ${fmt(m.to)}${rank(m.rankTo)}`), '');
  return lines;
}
