### Added

- **MCP server 0.3.0 (`packages/mcp`, not yet on npm): a `search_models` tool.** It reads `/api/v1/models.json`, the free-model matrix, and returns one row per (model, provider) with the exact `model_id` to pass as `model`, the provider's free type, tri-state flags, OpenAI base URL, per-model limits and provenance. Filters: words, provider slug, category and a bounded `limit`. New optional local override `--models` / `FLAH_MODELS`. Existing tools are unchanged; the sample caveat and "null is not confirmed" stay in every reply (#1606).
