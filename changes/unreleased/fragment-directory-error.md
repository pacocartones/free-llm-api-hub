### Fixed

- A directory in `changes/unreleased/` now stops `npm run validate` and
  `npm run release:prepare` with an error that names it, instead of
  "EISDIR: illegal operation on a directory" (#1375).
