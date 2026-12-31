### Changed

- Re-verified on 24 December 2026 against the providers' own pages: Synap by Linkrra, Berget AI, Typhoon, Aion Labs, MegaNova AI, SEA-LION API, Lemonfox.ai, Bytez, Liquid AI, Public AI Inference Utility and Entrim (#1575).
- Berget AI: `card_required` is now `true` (its docs ask for a card when you create the account; the trial is not charged) and `commercial_ok` is now `true` (its terms describe the service as for business and professional use, not for personal use by consumers) (#1575).
- Liquid AI: the one-time $2 credit needs no card (`card_required` is `false`) and lasts 364 days (`expires`). `data_policy` now says that zero data retention endpoints are left out of model training (#1575).
- Entrim: `deepseek-ai/DeepSeek-V4.1-Flash-1214` replaces `deepseek-ai/DeepSeek-V4.1-Flash-1017` in the free models; Entrim set 28 December 2026 as the last day of the old one (#1575).
- SEA-LION API: the free models now follow the current API guide, with `aisingapore/Qwen-SEA-LION-v5-27B` and `aisingapore/Gemma-SEA-LION-Guard-v2-31B` in place of two older models. Why `data_policy` is empty is now recorded (#1575).
- MegaNova AI: why `data_policy` is empty is now recorded. Its FAQ says prompts and outputs are not stored beyond temporary processing, but its privacy policy lists prompts among the data it collects and keeps (#1575).
- Synap by Linkrra: its terms allow one account per person and forbid getting around rate limits (`multi_account_forbidden` and `limit_circumvention_forbidden` are `true`), and its own models run on GPUs it operates, rented from cloud marketplaces (#1575).
- Public AI Inference Utility: Olmo, no longer in its catalogue, leaves the free models and Bielik joins them. The notes now say that its terms let it share conversation data with vetted researchers unless you delete your chats or opt out (#1575).
