// state-sitemap.mjs — what a live /sitemap-state.xml must look like.
//
// The monthly /state/YYYY-MM/ reports are listed in a separate, git-derived sitemap because their months follow commit
// dates. Nothing here can say which months the live file should list, so the live check validates its shape instead.
//
// The check itself is a data module of its own (lib/state-sitemap-data.mjs); it is re-exported here so callers of this
// module keep working.
export { stateSitemapProblems } from './state-sitemap-data.mjs';
