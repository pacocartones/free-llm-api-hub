### Changed

- Re-verified on 24 December 2026 against the providers' own pages: Vercel AI Gateway, SambaNova Cloud, SiliconFlow, ElevenLabs, Baseten, Z.ai, Voyage AI, AI21 Labs, Kilo Gateway, Netlify AI Gateway and Requesty (#1562).
- W&B Inference is no longer marked as verified: its docs give every plan an Inference allowance, but its pricing page now shows "Upgrade to Pro" for Inference on the Free plan. It also leaves the picks behind the static comparison pages, and its four old comparison pages redirect (#1562).
- SiliconFlow: `THUDM/GLM-Z1-9B-0414` replaces `XingChenAGI/Xing4.0-29B`, retired on 4 December 2026, in the free models. API keys created before 9 December 2026, 20:00 have to be replaced: SiliconFlow set 1 January 2027 as their end (#1562).
- Vercel AI Gateway: `data_policy` now says that the gateway does not train on prompts, and that Vercel's general terms allow training on the content of Hobby and trial Pro teams unless they opt out (#1562).
- Hugging Face: added the daily ZeroGPU quota (5 minutes with a free account, 2 without one) (#1562).
- Kilo Gateway: the `data_policy` note now says that its terms let Kilo use customer data to improve its products (#1562).
- ElevenLabs: Voice Library voices cannot be used through the API on the free plan (#1562).
- NVIDIA NIM: `mistralai/mistral-large-4-1t-a52b`, shut down on 15 December 2026, leaves the free models (#1562).
- Google Gemini: added `gemini-live-1` and `gemini-transcribe-1`, which have a free tier (#1562).
