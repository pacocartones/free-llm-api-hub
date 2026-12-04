### Changed and fixed

- Merge manager: a pull request labelled `blocked` or `needs-coordinator` gets native auto-merge turned off whoever
  enabled it, not only when an account in `MERGE_TRAIN_LABELERS` did, so GitHub never merges it (#1251).
