# Changelog fragments

One file per pull request in `unreleased/`, named `<short-name>.md` (lowercase letters, digits and hyphens), in the format of `CHANGELOG.md` (a `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed` or `### Security` heading, the groups of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), then entries starting with `- `; a breaking change is an entry of `### Changed` that starts with `**BREAKING:** `). For example:

```markdown
### Changed

- Modal re-verified: the Starter plan's monthly credit is still not settled for commercial use (#688).
```

Say what changes for someone who uses the data. End each entry with the number of the pull request, not of the issue, once it is open. A maintainer adds the `Thanks @user` credit, and the number if you left it out. The release moves the fragments into `CHANGELOG.md` with `npm run release:prepare`; see [RELEASING.md](../RELEASING.md).

The old headings `### Changed and fixed` and `### Breaking changes and upgrade` are errors, and so is an entry of more than 600 characters (counted without its `- `, line breaks as single spaces). Any other text under a heading (a paragraph after the list, a line that is not indented by two spaces or more under its entry) is an error; an entry with no `#NNN` is a warning in `npm run validate` and an error at release, and an entry that cites only numbers that are not merged pull requests (an issue number) is a warning at release. In a pull request, that warning prints the exact line to write, with the pull request's number.
