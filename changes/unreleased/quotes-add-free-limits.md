### Added

- `npm run quotes:add -- <slug> --field free_limits` registers the provider's sentence of a stated `field_checks.free_limits` in `data/quotes.json`, and removes it without reading any page when the check is no longer stated. `--field data_policy` is refused with the command to use instead (#1496).
- `npm run quotes:add -- <slug>`, alone or with `--speed` or `--no-expiry`, removes the entries of a `data_policy`, `published_speed` or `no_expiry` that is no longer in the data, without reading any page, instead of refusing (#1496).
