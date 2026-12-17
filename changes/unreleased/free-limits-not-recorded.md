### Changed

- `/api/v1/models.json`: `limits_scope` is `not_recorded` when a provider's `free_limits` is absent or `null`, and `none_published` only when `field_checks.free_limits` is `source_silent` (the official pages were read and give no number). An absent or `null` `free_limits` means "not recorded" since dataset 2.17.0; 11 providers move from `none_published` to `not_recorded` (#1395).

### Added

- `tokens_per_minute` in every list of limit units: `free_limits.per_model` entries, the `free_limits` of `/api/v1/models.json` and the compatibility file, and the short limit figures of pages and the MCP server (`TPM`) (#1395).
