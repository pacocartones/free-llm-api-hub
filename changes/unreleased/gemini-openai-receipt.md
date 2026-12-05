### Changed and fixed

- Google Gemini: `openai_compatible` now has its provider sentence, from
  aistudio.google.com/docs/openai read in a browser on 2026-12-05 (the page
  renders only with JavaScript), so its unsourced allowlist entry is removed
  and the allowlist is empty (#1303).
- Google Gemini: `models_free` drops the deprecated Gemini 2.5 Pro and 2.5
  Flash, whose API requests now route to Gemini 3.8 Flash and 3.5 Flash-Lite,
  and lists the text models free on the Free Tier (Gemini 4 Hydrogen, 3.8
  Flash, 3.6 Flash, 3.5 Flash-Lite, 3.1 Flash-Lite, 3 Flash Preview and 2.5
  Flash-Lite) (#1303).
- Google Gemini: the terms and billing sources point to the
  aistudio.google.com/docs addresses that ai.google.dev now redirects to;
  Pollinations' privacy quotes are recorded as read in a browser on
  2026-12-05. No quoted text changed (#1303).
