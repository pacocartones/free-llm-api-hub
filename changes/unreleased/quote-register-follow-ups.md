### Added

- `npm run quotes:add -- <slug> --no-expiry` registers the quote of a provider's `no_expiry` as a `no_expiry_sentence` entry of `data/quotes.json`, and CI checks that such an entry is byte for byte the quote and the source of its `no_expiry` (#1390).

### Fixed

- `npm run quotes:add -- <slug> --field <flag>` removes the flag's sentence from `data/quotes.json`, without reading any page, when the flag is no longer stated, instead of refusing; the register is committed in the order the command writes, so a run for one provider no longer moves other entries (#1390).
