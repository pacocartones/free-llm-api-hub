### Changed and fixed

- A dataset release now needs the owner's recorded OK and three runs: `npm run release:pr` prepares the release
  pull request with its checklist and notes, `Tag release` builds the snapshot assets and a draft release when it
  creates the tag, and `scripts/release-publish.sh` checks the draft and publishes it (#1252).
