### Added

- `/api/v1/compat/awesome-free-llm-apis.json`: the verified OpenAI-compatible text LLM providers in the shape of the `data.json` of mnfst/awesome-free-llm-apis, so tools that read that file can switch by changing one URL. A lossy projection with its own JSON Schema; `models.json` stays the full record (#1383).
- `/api/v1/openai-clients.schema.json`: a JSON Schema for `openai-clients.json`, which now names it in a `schema` field (#1383).
