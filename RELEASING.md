# Releasing

How releases of this repository are made and what every release looks like. The same standard
applies to the maintainer's other public repositories, adapted here to a dataset: dataset releases pin snapshots of the data. The optional MCP package has a separate, gated
publication process (rule 4).

## Rules

1. **Versioning:** SemVer on the dataset. A change to the shape of a published file (the
   JSON Schema, the API under `/api/v1/`) that breaks a consumer is a major version; new fields,
   providers or pages are minor; re-verifications and corrections are patch.
2. **Tags:** `vX.Y.Z`, never moved. The tag is created by the `Tag release` workflow, from the
   bump of `version` in `data/providers.json`; nobody tags by hand. A release in GitHub is
   written on an existing tag. The same bump sets the private root `package.json` and
   `package-lock.json` version to the dataset version; `packages/mcp` keeps its own version. It also
   sets `generated`, the release date (`date-released` in `CITATION.cff` is built from it), and moves the
   changelog fragments into `CHANGELOG.md`: see *Prepare the release pull request* below. Those lines
   change only in a release pull request; a data pull request that moves `generated` fails the
   *Dataset integrity* check (`scripts/check-release-stamp.mjs`).
3. **Source:** only from `main`, with every check green, from the exact commit the tag points to.
4. **Approval:** publishing a GitHub release is done by the maintainer, after the owner's OK.
   Nothing is published to a package registry, with one scoped exception: `packages/mcp` (the
   MCP server) may be published to npm and listed in the MCP registry, only after the owner's explicit
   OK for that release, from CI with provenance (`.github/workflows/release-mcp.yml`: tag
   `mcp-vX.Y.Z`, environment `release-mcp` with a required reviewer, npm trusted publishing, no token).
   The first version only, because npm trusted publishing needs a package that already exists, goes
   out from `.github/workflows/publish-mcp.yml`: run by hand from `main`, same environment and
   provenance, with a short-lived `NPM_TOKEN` secret that is revoked once trusted publishing is set up
   ([MCP release setup](docs/mcp-release.md#first-publication-bootstrap)).
   The package has its own SemVer, independent of the dataset's; `server.json` carries the same
   version. The package metadata permits public publication; CI publication remains
   disabled unless the owner enables NPM_PUBLISH_ENABLED=true, and still
   requires the release approval and protected-environment checks above.
5. **Notes:** written from the pull requests merged between the previous tag and this one, in
   English. Every pull request that changes something for users is cited by number; related ones
   may share a line. An entry for an outside contributor ends with
   `Thanks @user`; the contributor is the author of the merged pull request, not the committer
   (the merge queue's merge commits are authored by the regeneration App and committed by GitHub).
   In a fragment, text under a `### ` heading that is neither an entry (`- `) nor an indented continuation of one, and
   (at `npm run release:prepare`) an entry with no `#NNN`, are errors; an entry without `#NNN` in `npm run validate`,
   and one whose numbers are none of the pull requests merged in the first-parent history (likely an issue number) in
   `npm run release:prepare`, are warnings only.
6. **Attribution:** no AI attribution or AI co-author trailers in the title, the notes or the tags.
7. **Pre-releases:** none today. A release candidate would be `vX.Y.Z-rc.N`, marked as a
   pre-release on GitHub.
8. **Verification:** the notes say how to check the snapshot (see *Verify* below).
9. **Cadence:** changes accumulate; merging a pull request is not releasing. The dataset `version`
   is bumped, and so tagged and released, only when one of these holds:
   (a) a correction users are relying on, or a security fix: release soon, the same day if needed;
   (b) a milestone of the roadmap is reached;
   (c) at least 14 days since the last release, with at least one minor change users would notice.
   At most one minor release a week, and never two releases on the same day except under (a). The
   owner's OK for a release names which of (a), (b) or (c) applies.
   **Not a reason to release:** documentation, tests, CI, refactors with no visible effect, metadata,
   or crediting a contributor. Those merge without a version bump; the thanks go in the notes of the
   next real release.
10. **Language:** the notes are always in English.
11. **0.x, 1.0 and 2.0** (for `packages/mcp`; the dataset is already 2.x): **0.x** may change its
    tools or output in a minor version, said in the notes. **1.0** needs the public interface fully
    documented and tested, a deprecation policy (what will be removed warns for at least one minor
    release first), at least one real outside user, and the owner's approval as a milestone. **A
    major version** needs the breaking change justified in writing, a migration guide in the notes,
    at least one release candidate first (tag `mcp-vX.Y.Z-rc.N`, marked as a pre-release), and
    breaking changes grouped rather than spent one at a time.

## What a release looks like

**Title:** `vX.Y.Z — <one-line summary>`

**Notes**, in this order (sections with nothing to say are left out):

- A one-paragraph summary: what changes for people who use the data and whether they need to do anything.
- `### Breaking changes and upgrade` (major versions only; otherwise the notes say "No breaking changes.").
- `### Added` and `### Changed and fixed`.
- `### Contributors`, when an entry thanks someone.
- `### Verify`: how to check the snapshot.

The skeleton is in [`.github/release-template.md`](.github/release-template.md).

## Prepare the release pull request

After the owner's OK for the release (rule 9), from an up-to-date `main` on a branch such as
`chore/release-x-y-z`:

```bash
npm run release:prepare -- X.Y.Z   # dated today in UTC; --date YYYY-MM-DD for an earlier day
```

It refuses a version that is not greater than the current one and a date after today in UTC,
before the previous release date or before the newest `last_verified`/`added`. Then it, and only it:

- sets `version` and `generated` (the release date) in `data/providers.json`, and the version in the
  root `package.json` and `package-lock.json`;
- moves every `changes/unreleased/*.md` fragment, together with anything already under
  `## [Unreleased]`, under a new `## [X.Y.Z] — <date>` heading of `CHANGELOG.md`, sections in release
  order, and deletes the fragments it moved.

Write the summary paragraph under the new heading and check the entries against the merged pull
requests (rule 5, `npm run changelog-draft`). Refresh the contributor list with `npm run contributors`
(it reads the git history of `main`, which needs a full clone, and rewrites `CONTRIBUTORS.md` and
`data/contributors.json`, which the build renders as `/contributors/`; `-- --gh` also asks `gh`, read only,
who opened each squash-merged pull request; maintainers and bots are left out and no email is listed), so
nobody waits more than one release to be credited. Commit both files in the release pull request.
Point the pinned-snapshot example in `README.md` (the `raw.githubusercontent.com/.../vX.Y.Z/` line
and its "was the latest on" date) at the new tag: `release:prepare` does not touch it, and the tag exists
as soon as the release pull request merges.
Then `npm run build` (`npm run og` if the OG check asks),
`npm test`, commit and open the pull request. When it merges, `Tag release` tags that commit
(rule 2). `npm run changelog:collect` moves the fragments under `## [Unreleased]` without a
release, for a preview.

## Verify

A release is a snapshot of `data/providers.json`. To check the one you downloaded:

```bash
git rev-parse vX.Y.Z^{commit}
git show vX.Y.Z:data/providers.json | sha256sum
git switch --detach vX.Y.Z
npm ci --ignore-scripts
npm run check -- --strict && npm test
```

Use a clean full clone; inspect `git status` before switching revisions. The checks above run against the selected tag, not whichever branch happened to be checked out. `--strict` compares every derived file with the build in any regeneration mode (a release ships fully regenerated); it excludes the date-relative freshness badge. Run it before `npm test`: it builds the site, and since the regeneration bot's push mode the generated pages under `site/p/` are not committed, so the tests that read them fail on a clean checkout that has not been built.

The notes of each release give the commit and the sha256 of `data/providers.json` at the tag.

## Prepare snapshot assets without publishing

Use `npm run release-snapshot -- vX.Y.Z /new/output/directory` from a full
clone after fetching origin main and tags with the explicit refspec in the
procedure below. Use a committed, clean tooling checkout; its commit and Node
version are recorded in the snapshot manifest. It creates tagged canonical JSON,
public JSON, scalar CSV, the tagged schema, a commit manifest and SHA-256
checksums locally. It never creates a tag or GitHub Release. Follow the
[preparation and approval procedure](docs/release-preparation.md) for validation
at the exact tag, notes and contributor credits before owner approval.

## Mirrors

When a release is published, [`mirror-dataset.yml`](.github/workflows/mirror-dataset.yml) downloads its
snapshot assets, checks them against `SHA256SUMS` and copies them to a Hugging Face dataset repository and
to Kaggle (a new dataset version per release), for discovery only: this repository stays the source of
truth. The Hugging Face card (`README.md`) and Kaggle `dataset-metadata.json` are generated from the
snapshot and `CITATION.cff` by `scripts/dataset-mirrors.mjs`. Each destination is skipped with a notice
until its credentials exist: secret `HF_TOKEN` plus variable `HF_DATASET_REPO`; secrets `KAGGLE_USERNAME`
and `KAGGLE_KEY` (or `KAGGLE_API_TOKEN`), with the optional variable `KAGGLE_DATASET` (default
`pacocartones/free-llm-api-hub`). To mirror an existing release, run the workflow by hand with its tag.
