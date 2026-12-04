# Changelog fragments

One file per pull request in `unreleased/`, in the format of `CHANGELOG.md` (a `### Added`, `### Changed and fixed`, `### Removed`, `### Breaking changes and upgrade` or `### Security` heading, then entries starting with `- `). The release moves them into `CHANGELOG.md` with `npm run release:prepare`; see [CONTRIBUTING.md](../CONTRIBUTING.md) and [RELEASING.md](../RELEASING.md).

Any other text under a heading (a paragraph after the list, a line that is not indented by two spaces or more under its entry) is an error; an entry with no `#NNN` is a warning in `npm run validate` and an error at release, and an entry that cites only numbers that are not merged pull requests (an issue number) is a warning at release. In a pull request, that warning prints the exact line to write, with the pull request's number.
