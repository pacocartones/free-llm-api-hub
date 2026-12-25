### Fixed

- `npm run models` refreshes the catalogues again. It stopped at OpenRouter, whose list now includes aliases that only redirect to another model; `npm run models`, `npm run discover` and the probe skip them (#1589).
