### Changed and fixed

- Re-verified ElevenLabs, Entrim, Gladia and Inception (agent-assisted, official
  pages only, read 2026-12-01): they move `last_verified` to 2026-12-01, and their
  data policies, flag quotes and the two terms flags were re-read (#1199).
- Inception: the Mercury API is winding down. It stays fully available through
  2026-12-28, and after that API requests stop being served. `free_tier` and
  `notes` now say so. `mercury-decide` is added to `models_free`, because the free
  credit is shared across all models (#1199).
- Gladia: the docs now give free accounts (the one-time €50 credit) 3 concurrent
  pre-recorded jobs and 1 live session. The 25 async / 30 real-time figures are
  the paid Self-serve defaults (#1199).
- ElevenLabs: "No credit card to sign up" is removed from `notes`, because no
  official page read states it. `notes` also says that the models page lists API
  concurrency limits for the Free plan (#1199).
- Inception: the `commercial_ok` check now quotes the terms' clause limiting use
  to "your own internal, personal use"; the value stays `null` (#1199).
- Google Gemini keeps its 2026-11-25 verification: its ai.google.dev docs now
  redirect to aistudio.google.com/docs, which renders only with JavaScript. Its
  stored values are kept, and the affected `field_checks` say why (#1199).
