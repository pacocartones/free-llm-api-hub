### Changed and fixed

- Re-verification batch R8 (agent-assisted; quotes in the pull request): Requesty, Retell AI, Rev AI, Rime, Runware and Sarvam AI re-read on their own pages; `last_verified` and every re-read `checked` moved to 2026-12-01 (#1208).
  - Sarvam AI (`sarvam-ai`): the published Pay as you go limits for Speech to Text (REST and realtime streaming) and Text to Speech (REST, HTTP streaming and WebSocket) are now 150 requests a minute each, and `glm5.3-flash` is listed among the 50-a-minute language models (#1208).
  - Retell AI (`retell-ai`): the 20 included concurrent calls are per account, with more at $8 per concurrent call a month; its notes add that each person can verify only one account for outbound-call KYC (#1208).
  - Requesty (`requesty`): its terms now give both terms flags, `multi_account_forbidden` and `limit_circumvention_forbidden`, each `true` with the provider's sentence (#1208).
