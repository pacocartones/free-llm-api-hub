### Changed

- Refreshed the `models_free` samples of OpenRouter, Pollinations, NVIDIA NIM, ModelScope and Typhoon from their public catalogues, read on 2026-12-25 (#1590).

### Fixed

- `npm run models` leaves out the ModelScope ids with a provider suffix, such as `:auto`: they run on your own key at an external provider, which bills them (#1590).
- `npm run models` keeps in the sample the model that `model_tier` cites, as long as the catalogue still lists it (#1590).
- `npm run models` takes from NVIDIA NIM only the models whose page says the free endpoint is available. Its catalogue also lists retired and partner-only models (#1590).
