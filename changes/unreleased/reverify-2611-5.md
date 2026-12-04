### Changed and fixed

- Re-verified Smallest.ai, Typhoon, Upstage, Vercel AI Gateway, Veryfi and Voyage
  AI (official pages only, read 2026-12-01): they move `last_verified` to
  2026-12-01, and their data policies, flag quotes and the two terms flags were
  re-read (#1211).
- Vercel AI Gateway: three ids of the `models_free` sample left Vercel's
  catalogue, so the sample was built again by the method in its `notes`
  (`bytedance/seed-2.1-turbo`, `elorian/glimpse` and `google/gemini-2.5-flash`
  replace `anthropic/claude-3-haiku`, `arcee-ai/trinity-large-thinking` and
  `bytedance/seed-1.6`). The zero-priced models it names are now
  `reflection/beam` and `reflection/beam-free` (#1211).
- Voyage AI: "one-time complimentary" is removed from `free_tier` and `notes`,
  because no official page says it. The pricing page makes the first tokens of
  each model free for every account (#1211).
- Typhoon: `notes` now says the terms give the user ownership of the Output,
  instead of "SCB claims no rights in outputs" (#1211).
- Veryfi: `notes` records that the pricing page ("Up to 100 docs / mo") and
  the FAQ on API plans ("Free plan includes 100 Documents in total") still
  disagree. The Starter API terms page still answers 404 (#1211).
- Upstage, Vercel AI Gateway and Veryfi: the `openai_compatible` sources point
  to the pages their old addresses now redirect to (#1211).
