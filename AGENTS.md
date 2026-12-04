# Working in this repository

- How a change gets in: [CONTRIBUTING.md](CONTRIBUTING.md). How we work, AI agents included: [AI_POLICY.md](AI_POLICY.md). Community files this repository does not carry are inherited from [pacocartones/.github](https://github.com/pacocartones/.github): read them there, they are not in this clone.
- A session working on a change never merges, not even its own pull request: open a draft and leave the merge to the maintainers ([MAINTAINERS.md](MAINTAINERS.md)) and the merge queue ([docs/maintenance/merge-train.md](docs/maintenance/merge-train.md)). Never add or remove the `merge-train` label.
- A user-visible change adds a fragment in `changes/unreleased/` instead of editing `CHANGELOG.md`. Derived files follow [docs/regeneration-bot.md](docs/regeneration-bot.md).
- A new or changed workflow: the narrowest permissions per job, actions pinned by full commit SHA with the version as a comment, `persist-credentials: false` on checkout, and no `pull_request_target` with a checkout of the pull request.
