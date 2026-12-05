### Changed and fixed

- Merge manager: GitHub's native auto-merge, enabled by an account in `MERGE_TRAIN_LABELERS`, is the only approval; no label approves a pull request, and a `merge-train` label still on one is ignored. The manager puts approved pull requests through its trains and turns auto-merge off on any pull request it parks or that is labelled `blocked` or `needs-coordinator` (#1241, #1256).
