### Changed

- Alibaba Model Studio: `models_free` leaves out `qwen-flash` and `qwen3.7-plus`. New users no longer get a free quota for them (#1592).

### Removed

- Models past their retirement date, from three `models_free` samples: `deepseek-r1-distill-qwen-32b` (Cloudflare Workers AI), `qwen3-coder-30b-a3b-instruct` (Scaleway), and `gemini-2.5-pro`, `gemini-2.5-flash` and `gemini-2.5-flash-lite` (Google Agent Platform express mode) (#1592).
