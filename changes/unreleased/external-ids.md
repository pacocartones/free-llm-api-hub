### Added

- `external_ids` on providers (dataset 2.17.0): an optional object with `models_dev` and `litellm`, the provider's id in the models.dev and LiteLLM catalogs, so API routers and gateways can join the dataset with them. A key is written only for the same provider and checked against a dated snapshot in `data/external-catalogs/` (no network in CI; `node scripts/external-catalogs.mjs` refreshes them by hand). First values: `litellm` on 20 text providers; no `models_dev` yet (#1393).
