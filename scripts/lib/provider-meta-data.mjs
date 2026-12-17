// provider-meta-data.mjs — the figures of a provider's free limits as short text ("30 RPM", "200K TPD"), and the word-boundary
// cut every short text of the site uses. No page markup: the meta description of a provider page (lib/provider-meta.mjs)
// and the answer-first paragraph (lib/answer-first.mjs) both read it, and so does the MCP parity test.

export const META_MAX = 160;

/** 1000 → "1,000", 14400 → "14.4K", 200000 → "200K", 1500000 → "1.5M": exact below 10,000, compact above. */
export function compactNumber(n) {
  if (!Number.isInteger(n) || n < 0) return null;
  if (n < 10000) return n.toLocaleString('en-US');
  const [div, unit] = n >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
  const v = n / div;
  return `${Number.isInteger(v) ? v : Number(v.toFixed(1))}${unit}`;
}

// The free_limits fields, in the order a description lists them, with their unit.
export const LIMIT_UNITS = [
  ['requests_per_second', (v) => `${v} RPS`],
  ['requests_per_minute', (v) => `${v} RPM`],
  ['requests_per_day', (v) => `${v} RPD`],
  ['requests_per_month', (v) => `${v} requests/month`],
  ['tokens_per_minute', (v) => `${v} TPM`],
  ['tokens_per_day', (v) => `${v} TPD`],
  ['tokens_per_month', (v) => `${v} tokens/month`],
];

/** The limit figures of a free_limits object, e.g. ["30 RPM", "1,000 RPD", "200K TPD"]. */
export function limitFigures(fl) {
  if (!fl || typeof fl !== 'object') return [];
  return LIMIT_UNITS.filter(([k]) => Number.isInteger(fl[k])).map(([k, unit]) => unit(compactNumber(fl[k])));
}

/** `text` cut to at most `max` characters at a word boundary, with an ellipsis when it was cut. */
export function trimAtWord(text, max = META_MAX) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '')}…`;
}
