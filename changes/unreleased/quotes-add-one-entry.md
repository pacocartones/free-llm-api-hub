### Fixed

- `npm run quotes:add -- <slug>` is no longer refused because of other providers whose rows changed in the same pull request: only the errors of that provider stop it, and it says how many others are left for `npm test` (#1560).
