### Changed and fixed

- CI: the commit policy now calls the shared reusable workflow of `pacocartones/.github` (pinned by full sha) instead of `scripts/check-commit-policy.sh`, so its required check is `commits / Commit policy`; the maintainer description check stays as its own job, and a new `not-blocked / Not blocked` check fails while a pull request is labelled `blocked` (#1190).
