### Removed

- The website's code, assets and site-only workflows (`pages.yml`, `lighthouse.yml`, `screenshots.yml`) are no
  longer in this repository. The dataset, the files of `/api/v1/`, the MCP server and the maintenance tooling stay.
  `npm run build` now runs `npm run dataset` and then `npm run repo-docs`; `npm run og` and `check-og` are gone, and
  `npm run check-live` checks the live sitemaps without reading a local copy. Website pull requests are no longer
  accepted here; contributions to the data and the tooling stay MIT (#1280).
