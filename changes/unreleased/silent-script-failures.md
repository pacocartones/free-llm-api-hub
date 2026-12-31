### Fixed

- `check-release-stamp.mjs` fails on a `--base` it cannot read instead of skipping the check, and `quotes:add` rejects `--passage-url` together with `--field`, `--speed` or `--no-expiry` instead of ignoring it (#1595).
- The git history miner warns when it skips a revision of `data/providers.json` it cannot read, and the weekly worklist says when it could not read the source watch issue instead of "Source watch has not reported yet" (#1595).
