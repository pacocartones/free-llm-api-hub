// provider-summaries.mjs — what a provider is, in a few lines, written only from the provider's own pages.
//
// data/provider-summaries.json holds, for a provider, up to five short plain-text lines (what it is, what it is good
// for, who operates it, who owns it, where it is from). A line exists only if a source says it: every line must be
// named in the `supports` of at least one source, a source has a URL and the day it was read, and the page of that
// URL must be the provider's own. "Its own" is the registrable domain of a URL already in the provider's record
// (docs_url, openai_base_url), or a host that data/provider-summaries.json lists in `exceptions` with the reason
// (the parent company that owns it, the project's own repository, the same service on its other domain).
// A line nobody could source is left empty and not shown: empty is a valid state, an invented line is not.
import { timeHtml } from './dates.mjs';
import { escapeHtml } from './html.mjs';
// The checks of the file are a data module of their own (lib/provider-summaries-data.mjs); they are re-exported here so
// callers of this module keep working.
import { SUMMARY_FIELDS, hostOf } from './provider-summaries-data.mjs';

export { SUMMARY_FIELDS, registrableDomain, ownDomains, summaryErrors } from './provider-summaries-data.mjs';

export const FIELD_LABELS = { what: 'What it is', good_for: 'Good for', operator: 'Operated by', owner: 'Owned by', origin: 'Origin' };
/** The "About" block of a provider page: each line with the pages that support it and the day they were read. */
export const aboutHtml = (summary, name) => {
  if (!summary) return '';
  const rows = SUMMARY_FIELDS.filter((f) => summary[f]).map((f) => {
    const links = summary.sources.filter((s) => s.supports.includes(f)).map((s) => {
      const host = hostOf(s.url);
      return `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(host)}</a>, read ${timeHtml(s.fetched_at.slice(0, 10), escapeHtml)}`;
    });
    return `<div class="about-row"><dt>${FIELD_LABELS[f]}</dt><dd>${escapeHtml(summary[f])}<span class="about-src">Source: ${links.join('; ')}</span></dd></div>`;
  });
  if (!rows.length) return '';
  return `<h2 id="about">About ${escapeHtml(name)}</h2><dl class="prov-about">${rows.join('')}</dl>` +
    `<p class="muted">Each line is written from the provider's own pages, with the page and the day it was read next to it. A line nobody could source is left out.</p>`;
};
