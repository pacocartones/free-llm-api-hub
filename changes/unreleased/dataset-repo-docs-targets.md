### Added

- `npm run dataset` writes every file of the dataset to `dist/dataset/`, at
  the path the site serves it (`providers.json`, `providers.csv`,
  `scores.json`, the badges, `changes.xml`, `changes.atom` and all of
  `/api/v1/`), with a deterministic `manifest.json` (sha256 and size of each
  file, the commit, and whether the Git history was complete; a shallow clone
  fails unless `--allow-shallow`). `npm run repo-docs` writes the committed
  files generated from the data (the README regions, `docs/schema.md`,
  `docs/api.md`, `docs/comparison-dimensions.md`, `docs/credit-programs.md`,
  `CITATION.cff`, `badge-verified.json` and `collections/`) without building
  the site. Both run the code `scripts/build.mjs` now calls
  (`scripts/lib/dataset-outputs.mjs`, `scripts/lib/repo-docs-outputs.mjs`), so
  their files are byte for byte the ones the build writes. Every built file is
  unchanged. `docs/api.md` says how to build and check `dist/dataset/` (#1200).
