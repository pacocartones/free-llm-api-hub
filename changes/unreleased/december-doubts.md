### Changed

- Contextual AI: the entry now says what the free credits are for, building and querying agents, and that the docs do not say whether they also cover the separate Parse, Rerank, Generate and LMUnit APIs. `best_for` no longer promises the reranker for free (#1587).
- Kilo Gateway: `phone_required` is now `false`. Its free models work without an account, the same reading already used for OVHcloud and AI Horde (#1587).
- The README suggests Amazon Bedrock instead of AI21 Labs for a large one-time LLM credit: up to $200, against $10 (#1587).

### Fixed

- ModelScope: the model quality tier now cites DeepSeek-V4-Pro. Hy3, cited before, is no longer in ModelScope's public API catalogue. The tier stays at 4 (#1587).
- The "no phone number required" collection now says that it also lists providers whose free access works without an account (#1587).
