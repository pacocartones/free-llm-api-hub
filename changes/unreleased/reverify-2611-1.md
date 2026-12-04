### Changed and fixed

- Re-verified five entries last verified on 2026-11-26 (agent-assisted,
  official pages only, read 2026-12-01): AI21 Labs, Experiential Labs, Google
  Cloud Speech-to-Text and Google Cloud Text-to-Speech move `last_verified` to
  2026-12-01. Their flag checks, free limits and data policies were re-read, and
  no value changed (#1206).
- Experiential Labs now records both terms flags: its terms forbid using
  multiple accounts to circumvent usage limits or fees
  (`multi_account_forbidden: true`) and circumventing usage or rate limits
  (`limit_circumvention_forbidden: true`). Its billing docs moved to
  docs.experientiallabs.ai/kb/credits-and-billing, and the sources follow (#1206).
- Fireworks AI keeps its 2026-11-26 verification: its terms are a PDF that the
  host's robots.txt disallows, so the terms-based flags were not re-read. Its
  pricing, billing FAQ, account quotas, quickstart and privacy policy were
  re-read and are unchanged (#1206).
