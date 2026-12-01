### Changed and fixed

- Re-verified six entries on official pages only (agent-assisted, read
  2026-12-01): Aion Labs, Azure Speech, Baseten, Bytez, Camb.ai and SambaNova
  move `last_verified` to 2026-12-01, including a first re-reading of the
  `multi_account_forbidden` and `limit_circumvention_forbidden` flags (#1198).
- Aion Labs: `limit_circumvention_forbidden` is now `true`. Its terms list
  trying to "bypass our security, limits or billing" among the uses not
  allowed (#1198).
- Bytez: the free plan's credit amount is no longer stated on its billing
  docs or pricing page, so "$1" is removed from `free_tier`; the credits still
  refresh every 4 weeks (#1198).
- Baseten: the Model APIs rate limits are now described as account defaults
  that a model, service tier or organization configuration can change; the
  figures are unchanged (#1198).
- SambaNova: docs.sambanova.ai can be read again, so its rate limits, Free Tier
  table and Preview-model note were re-read unchanged, and its
  OpenAI-compatibility quote is now registered (#1198).
- AI Horde keeps its 2026-11-25 verification: its main sources could not be
  read under the robots rules, so only its submit limits were re-read (#1198).
