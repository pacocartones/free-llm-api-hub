### Changed and fixed

- Maintenance: approved pull requests are now merged by a manager that runs in
  GitHub Actions. A pull request is approved with the `merge-train` label,
  which only counts from an account on the allow-list; from anyone else it is
  removed. When several wait, the manager tests them together on a temporary
  branch with the required checks and merges each one if they pass. New commits
  on a labelled pull request from a fork void the approval. How it works:
  `docs/maintenance/merge-train.md` (#1009).
