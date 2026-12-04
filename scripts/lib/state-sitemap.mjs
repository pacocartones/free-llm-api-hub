// state-sitemap.mjs — what a live /sitemap-state.xml must look like.
//
// The monthly /state/YYYY-MM/ reports are listed in a separate, git-derived sitemap
// (build.mjs) because their months follow commit dates and cannot sit in the
// drift-gated sitemap.xml. Being unpinned, it cannot be compared byte for byte with a
// committed copy, so the live check validates its shape instead.

// The check of the live file is a data module of its own (lib/state-sitemap-data.mjs); it is re-exported here so callers of
// this module keep working.
export { stateSitemapProblems } from './state-sitemap-data.mjs';

// The sitemap index: the one URL to submit in Search Console, so the monthly reports' sitemap is found with the main
// one (sitemaps.org protocol: a <sitemapindex> may list sitemaps of the same host). No <lastmod>: the child sitemaps
// carry their own per-URL dates, and leaving it out keeps the index byte-stable, so it is committed and drift-gated.
export const SITEMAP_INDEX = 'sitemap-index.xml';

export const sitemapIndexXml = (site, files) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  files.map((f) => `  <sitemap><loc>${site}/${f}</loc></sitemap>`).join('\n') +
  `\n</sitemapindex>\n`;
