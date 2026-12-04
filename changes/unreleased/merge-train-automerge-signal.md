### Changed and fixed

- Merge manager: with the new repository variable `MERGE_TRAIN_SIGNAL` set to `both` or `automerge`, GitHub's native auto-merge enabled by a maintainer counts as approval next to the `merge-train` label; the manager keeps one such pull request at a time up to date with `main` and turns auto-merge off on any pull request it parks or that is labelled `blocked` or `needs-coordinator`. Unset, nothing changes (#1241).
