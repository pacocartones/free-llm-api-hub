// provider-meta.mjs — the meta description of a provider page (/p/<slug>), Q11 of the 2026-11-25 audit.
//
// A search result is where a developer decides whether to click, and the numbers are what they search for. When the
// provider publishes numeric free limits (free_limits, each with its source and the day it was read), the description
// leads with them: "Groq free tier: 30 RPM, 1,000 RPD, 200K TPD, no card. Verified 24 Nov 2026 with source."
// Otherwise it keeps the previous text ("<name>: <free_tier>"), now cut at a word boundary instead of mid-word.
// Only recorded values are used: an unknown card requirement says nothing rather than "no card".

import { humanDate } from './dates.mjs';

// The limit figures and the word cut are a data module of their own (lib/provider-meta-data.mjs), shared with the answer-first
// paragraph and the MCP parity test; they are re-exported here so callers of this module keep working.
import { META_MAX, compactNumber, LIMIT_UNITS, limitFigures, trimAtWord } from './provider-meta-data.mjs';

export { META_MAX, compactNumber, LIMIT_UNITS, limitFigures, trimAtWord };

/**
 * The meta description of a provider page. With `lead` (the page's question and its answer word, lib/provider-title.mjs:
 * "Is the Groq API free? Yes") the description opens with it, so its first clause is the title's.
 */
export function providerMetaDescription(p, { lead } = {}) {
  const figures = limitFigures(p.free_limits);
  if (!figures.length) return trimAtWord(`${lead ?? p.name}: ${p.free_tier}`);
  const card = p.card_required === false ? ['no card'] : p.card_required === true ? ['card required'] : [];
  const when = p.verified === true && humanDate(p.last_verified)
    ? `Verified ${humanDate(p.last_verified)} with source.`
    : humanDate(p.free_limits.checked) ? `Limits read ${humanDate(p.free_limits.checked)} at the source.` : '';
  return trimAtWord(`${lead ?? `${p.name} free tier`}: ${[...figures, ...card].join(', ')}.${when ? ` ${when}` : ''}`);
}
