### Changed and fixed

- Re-verified Google Cloud Vision, Hugging Face, IBM watsonx.ai, Kilo Gateway,
  LlamaParse and Nanonets against their official pages (agent-assisted, read
  2026-12-01); all six move `last_verified` to 2026-12-01 (#1207).
- Kilo Gateway now records both terms flags: its terms bar more than one
  account per person or entity (`multi_account_forbidden: true`) and name no
  usage or rate limit to circumvent (`limit_circumvention_forbidden: null`) (#1207).
- Hugging Face and IBM watsonx.ai: notes that no official page states any more
  are removed (the Custom Provider Key remark; IBM's fine-tuning, "never
  expires" and ~$1 hold claims). IBM's notes now follow its plans page and
  account FAQ (#1207).
- Hugging Face's sign-up page and Nanonets' API reference could not be read by
  script; their checks keep their earlier dates and say why (#1207).
