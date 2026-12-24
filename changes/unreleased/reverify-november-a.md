### Changed

- Re-verified on 24 December 2026 against the providers' own pages: Groq, OpenRouter, Modal, Jina AI, Deepgram and Mixedbread. (#1558)
- NVIDIA NIM: `card_required` is now `false`, because its site says the free trial tier needs no credit card. Two Gemma 3 models that are no longer in its catalogue left the sample. (#1558)

### Fixed

- Mixedbread: `openai_compatible` is now `false`, because its Chat Completions API needs a paid plan, and the free credit now shows that it expires after 12 months. (#1558)
