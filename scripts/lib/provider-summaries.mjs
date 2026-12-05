// provider-summaries.mjs — what a provider is, in a few lines, written only from the provider's own pages.
//
// data/provider-summaries.json holds, for a provider, up to five short plain-text lines (what it is, what it is good
// for, who operates it, who owns it, where it is from). A line exists only if a source says it: every line must be
// named in the `supports` of at least one source, a source has a URL and the day it was read, and the page of that
// URL must be the provider's own. "Its own" is the registrable domain of a URL already in the provider's record
// (docs_url, openai_base_url), or a host that data/provider-summaries.json lists in `exceptions` with the reason
// (the parent company that owns it, the project's own repository, the same service on its other domain).
// A line nobody could source is left empty and not shown: empty is a valid state, an invented line is not.
// The checks of the file are a data module of their own (lib/provider-summaries-data.mjs); they are re-exported here so
// callers of this module keep working.
export { SUMMARY_FIELDS, registrableDomain, ownDomains, summaryErrors } from './provider-summaries-data.mjs';
