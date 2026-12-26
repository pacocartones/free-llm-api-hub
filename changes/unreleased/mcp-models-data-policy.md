### Added

- **MCP server `search_models` now returns each provider row's `data_policy`:** the recorded prompt-training and retention fields (`trains_on_prompts`, `retention`, `source`, `checked`), or `null` when nothing is recorded. Unknown fields are dropped, and a non-boolean `trains_on_prompts` reads as `null` ("not confirmed"), never `false` (#1643).
