### Changed and fixed

- The merge manager now voids the approval of a fork pull request itself when
  its head arrived after the `merge-train` label (from GitHub-side times:
  workflow runs of the head and force pushes), and does not put a fork pull
  request in a train while that time is unknown, so this no longer depends
  only on the `pull_request_target` revoke job (#1225).
