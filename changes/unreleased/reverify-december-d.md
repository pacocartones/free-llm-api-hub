### Changed

- Re-verified on 24 December 2026 against the providers' own pages: ModelScope, Nscale and Moark (#1564).
- Moark: the notes now say that its terms require an identity check when you create an account, and give the current address of the Anthropic-format API, `https://api.moark.com/anthropic` (#1564).
- Moark: added `data_policy`. Its terms say it does not use your content as AI training input without your permission; no retention period for prompts is given (#1564).
- Morph: `openai_compatible` is now `true`, with the base URL `https://api.morphllm.com/v1` (#1564).
- Gonka Broker: added `data_policy`. Its home page says prompts and completions are never logged or stored; whether they are used for training is not stated (#1564).
- OCI Generative AI: `data_policy` now also covers Gemini and Grok, which Google and xAI process under zero data retention agreements with Oracle (#1564).
