### Changed

- Re-verified on 23 December 2026 against the providers' own pages: Cartesia, OVHcloud AI Endpoints, Fireworks AI, Alibaba Model Studio, Amazon Bedrock, AssemblyAI, BytePlus ModelArk, Cerebras, Cloudflare Workers AI and Cohere (#1513).
- OVHcloud AI Endpoints: eight free models instead of ten. The two Qwen3Guard moderation models now have a price (#1513).
- Alibaba Model Studio: `qwen-flash` has a free quota again and `qwen3.7-max` has none (#1513).
- AssemblyAI: the $50 credit also covers streaming text-to-speech, which has an OpenAI-compatible route, so `openai_compatible` is now `true` (#1513).
- Cerebras: added the trial limits of Inkling 2 Small, available for evaluation until 13 January 2027 (#1513).
- Azure Document Intelligence: `data_policy` now says inputs and results are stored for 24 hours (#1513).
