### Changed and fixed

- `feed.xml` and `/updates/` link each commit by its full hash, so an item's id
  no longer changes as the repository grows. Every current item gets its new id
  once. The feed's maintenance filter also reads the type after one leading
  `[Tag] ` (`[Muse] docs: …` is left out), and the `/updates/` intro says that
  the RSS leaves maintenance commits out (#1197).
- `opencode.json`: Cloudflare Workers AI's base URL uses
  `{env:CLOUDFLARE_ACCOUNT_ID}` instead of `{account_id}`, which OpenCode does
  not substitute. `data/providers.json` and the other client configs are
  unchanged (#1197).
- `status.schema.json`: the `oldest_field_check` description says it can be
  later than `last_verified`, as `docs/api.md` does (#1197).
- Inclusion criteria: providers run by entities under EU or US sanctions are
  rejected, linking the existing GigaChat decision (#1197).
