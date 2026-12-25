### Added

- Kilo Gateway is now in the "no account needed" collection: its docs say the free models can be called without signing in (#1578).
- AI Horde now has its OpenAI-compatible base URL, `https://oai.aihorde.net/v1` (#1578).
- Nanonets: `no_expiry` now records the provider's sentence that its credits never expire (#1578).

### Fixed

- Hugging Face: `free_type` is now `renewing-quota` instead of `recurring-credit`. The free plan has no monthly credit; what renews is the daily ZeroGPU allowance (#1578).
- Nutrient: the notes no longer say that commercial use is unconfirmed. `commercial_ok` was already `conditional`, because the free plan lists limited commercial use (#1578).
- `best_for` no longer contradicts the rest of the data for Google Gemini, Groq, OpenRouter, Hugging Face, Unreal Speech and Voicegain. It claimed "only", "largest" or "no-card" where the data says otherwise, or ranked speed, which this dataset does not do (#1578).
- `data/best.json`: the reasons given for Typhoon, Cloudflare Workers AI, Google Gemini, OpenRouter, Speechify and Voyage AI now match their entries. The one for Voyage AI no longer says that no card is required, because Voyage does not say (#1578, #1587).
