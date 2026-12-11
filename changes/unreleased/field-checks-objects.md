### Added

- `field_checks` takes `free_limits` and `data_policy` (dataset 2.17.0): an absent object can now record why it is absent (`source_silent`, `needs_account` or `sources_disagree`), with the pages read and the day. A reason goes only with an absent or `null` object; `data_policy` is never `stated` there, since its own `quote` is the receipt; a stated `free_limits` check carries the sentence of its main figure and shares the object's `source` and `checked` (#1391).
- `free_limits` accepts an optional `tokens_per_minute`, which the code already read but the schema refused (#1391).

### Changed

- An absent or `null` `free_limits` now reads "not recorded", no longer "the provider publishes no numeric free limits"; `field_checks.free_limits` says why when someone read the pages (#1391).
