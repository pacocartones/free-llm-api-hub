### Changed and fixed

- **`/feed.xml` lists changes to the dataset and the site, not maintenance
  commits.** Commits whose conventional-commit type is `chore` (the
  regeneration bot's `chore(generated): …` included), `docs` (changelog
  fragments included), `test` or `ci` no longer appear in it; `/updates/`
  still lists every commit. The feed's URL, format and item ids (the commit
  URL) are unchanged, so a reader does not see existing items again. The
  builder is `scripts/lib/updates-feed.mjs`, tested on a fixed commit list
  (#1136).
- `docs/api.md` says that `oldest_field_check` in `status.json` may be later
  than `last_verified`: a single field re-checked after the last full
  verification does not move `last_verified`. A test pins it (#1136).
