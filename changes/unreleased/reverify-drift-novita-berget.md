### Removed

- Novita AI leaves the dataset and moves to the "Notably NOT free" list
  (`data/not-free.json`, group `removed`). Its sandbox pricing doc no longer
  mentions the $100 promotional Sandbox credits, no official page read on
  2026-11-29 states a free credit or free tier for the Model API, and every LLM
  on its pricing page is priced above $0. `/p/novita` now redirects to
  `/not-free/#novita` (#1134).

### Changed and fixed

- Berget AI: re-verified on 2026-11-29 after the weekly source watch (#1128).
  The pricing page no longer says a card is required at signup, and no other
  official page does (the terms say only that Berget may require payment
  details), so `card_required` goes back to `null` (`source_silent`). The Trial
  plan's rate limits now read "standard", as the page does (#1134).
