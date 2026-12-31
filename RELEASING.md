# Releasing

How releases of this repository are made and what every release looks like. The same standard
applies to the maintainer's other public repositories, adapted here to a dataset: dataset releases pin snapshots of the data. The optional MCP package has a separate, gated
publication process (rule 4).

## Rules

1. **Versioning:** SemVer on the dataset. A change to the shape of a published file (the
   JSON Schema, the API under `/api/v1/`) that breaks a consumer is a major version; new fields,
   providers or pages are minor; re-verifications and corrections are patch.

   The public API, for this rule, is:
   - the paths, fields, types and meanings of the files under `/api/v1/`, as [`docs/api.md`](docs/api.md#what-apiv1-guarantees) guarantees them, and the JSON Schemas published with them;
   - `data/providers.json` at a tag, and its schema `data/schema.json`;
   - the columns of `providers.csv`;
   - the names and formats of the files attached to a dataset release.

   Not part of it: the values of the data, the order of providers, the text and layout of the website, and the scripts of this repository. `packages/mcp` has its own version and its own public API (rules 4 and 11).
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
   The first version, which npm trusted publishing could not publish because the package did not
   exist yet, was published once by a hand-run bootstrap workflow, since removed
   ([MCP release setup](docs/mcp-release.md#first-publication-bootstrap)).
   The package has its own SemVer, independent of the dataset's; `server.json` carries the same
   version. The package metadata permits public publication; CI publication remains
   disabled unless the owner enables NPM_PUBLISH_ENABLED=true, and still
   requires the release approval and protected-environment checks above.
5. **Notes:** the section of `CHANGELOG.md` for that version, as it is, followed by the `### Verify` section (see *What a release looks like*), in English. Every pull request merged between the previous tag and this one that changes something for users is cited there by number; related ones may share a line.
   A breaking change is an entry of `### Changed` that starts with `**BREAKING:** `. An entry for an outside contributor ends with
   `Thanks @user`; the contributor is the author of the merged pull request, not the committer
   (the merge queue's merge commits are authored by the regeneration App and committed by GitHub).
   `npm run release:pr` warns, without stopping, about each fragment entry that cites a pull request of an outside
   contributor in `data/contributors.json` and does not thank that author.
   In a fragment, text under a `### ` heading that is neither an entry (`- `) nor an indented continuation of one, and
   (at `npm run release:prepare`) an entry with no `#NNN`, are errors; an entry without `#NNN` in `npm run validate`,
   and one whose numbers are none of the pull requests merged in the first-parent history (likely an issue number) in
   `npm run release:prepare`, are warnings only.
6. **Attribution:** no AI attribution or AI co-author trailers in the title, the notes or the tags.
7. **Pre-releases:** none today. A release candidate would be `vX.Y.Z-rc.N`, marked as a
   pre-release on GitHub.
8. **Verification:** *Verify* below says how to check a snapshot; `snapshot.json` and `SHA256SUMS`, attached to each release, hold the values to check.
9. **Cadence:** changes accumulate; merging a pull request is not releasing. Each minor or major
   version has a [milestone](https://github.com/pacocartones/free-llm-api-hub/milestones) named
   `vX.Y.Z` with the pull requests and issues it ships; the [roadmap](docs/roadmap.md) links to them.
   The dataset `version` is bumped, and so tagged and released, only when one of these holds:
   (a) a correction users are relying on, or a security fix: a patch, released soon, the same day if
   needed, in a milestone of its own named after that patch;
   (b) the version's milestone is complete: every pull request in it merged and every issue in it
   closed or moved to a later milestone;
   (c) 30 days since the last release, with changes users would notice merged and not yet released:
   the version that rule 1 gives (a minor version if it adds providers or fields), in the milestone of
   that version (one named after it, if it is a patch); then a release goes out.
   Never two releases on the same day except under (a). The release pull request is in the milestone it
   releases and has a line `Release reason: (a)`, `(b)` or `(c)`; the *Release reason* check fails
   without both. The owner's OK names the same reason.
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

**Notes:** the text under the `## [X.Y.Z] — <date>` heading of `CHANGELOG.md` at the tag, without that heading and with no other change, followed by a `### Verify` section that the `draft` job of `Tag release` fills at the tag (*Release with the scripts*, step 3). That CHANGELOG text is a summary paragraph, then the groups of Keep a Changelog that apply. The summary says what changes for people who use the data and whether they need to do anything, and ends with "No breaking changes." when there are none; a thank-you that does not fit an entry goes in it. `npm run release:pr` appends the credits of the cycle to the summary from data/contributors.json and the entries' `Thanks @user` ("First-time contributors: @a (#1, #2). Returning contributors: @c (#4).", every outside author of a pull request merged since the previous release; first-time when all their pull requests are in it; someone `data/contributors.json` does not know is returning if an earlier section thanks them), then one optional star line ("Thank you all. If the project is useful to you, a ⭐ on the repository helps other people find it.") when anyone is credited. The credits go before "No breaking changes.", which ends the summary: it is moved there if the summary file has it elsewhere, and added when no entry is breaking.

An entry is at most 600 characters, with its pull request number and its `Thanks @user`; the rest belongs in the pull request. `npm run release:prepare` refuses a longer entry, and a section over 120,000 characters (GitHub accepts about 125,000 in a release): then related entries are joined or shortened.

## Release with the scripts

A dataset release takes one recorded OK from the owner and three runs; the checklist is written by the first
script with every mechanical check already run. Every rule above still applies, and the manual procedure below
(*Prepare the release pull request*, *Verify*, *Prepare snapshot assets without publishing*) stays valid as the
fallback, step for step.

**The OK.** The owner's OK (rule 4) names the version and the one reason of rule 9 that applies, written `(a)`,
`(b)` or `(c)`. Save it verbatim in a text file outside the clone (the clone must be clean), with the title
(`vX.Y.Z — <one line>`) and the summary paragraph in two more files.

| Step | Who and where | What happens |
|---|---|---|
| 1. `npm run release:pr -- X.Y.Z --reason <a\|b\|c> --ok-file <file> --title-file <file> --summary-file <file> [--date YYYY-MM-DD]` | the maintainer or an agent, in a full clone where npm may run (Node 24) | Preconditions, then the steps of [*Prepare the release pull request*](#prepare-the-release-pull-request) on `chore/release-x-y-z` from `refs/remotes/origin/main`; it pushes the branch and opens the pull request `chore(release): vX.Y.Z` (the subject of the release commit), ready for review, with the OK quoted, the checklist and the notes. `--dry-run` does the same locally and prints the body; `--dry-run --keep-going` also carries on past a STOP to show the whole body. It never merges, labels, enables auto-merge or comments. |
| 2. Merge | the maintainer, with the merge queue held until the tag exists | rule 3; CI on the pull request as for any release |
| 3. `Tag release` | CI, on the push to `main` | `tag` creates the tag (rule 2); in the same run, only for a new tag, `snapshot` checks out the tagged commit, runs `npm run check -- --strict`, the tests and `release-snapshot`, and `draft` creates a **draft** release on the tag (`--verify-tag`, not a pre-release) with the title and notes of the pull request, `### Verify` filled and the six assets. A draft is not public. |
| 4. `scripts/release-publish.sh vX.Y.Z check`, then `publish`, then `reread` | the maintainer: bash with `gh`, `git`, `sha256sum` and `curl`, no npm (Git Bash works) | `check` compares the draft with the pull request, the tag and its blobs and ends in `GO` or `NO-GO`, writing nothing; `publish` runs the same check and, on `GO`, makes one change: published, not a pre-release, latest. `reread` reads the published release, downloads its assets and lists the last *Mirror dataset* runs. Then close the milestone. |

**When script 1 stops.** Each precondition prints `OK` or `STOP`; the first `STOP` ends the run with nothing
pushed.

| STOP | Meaning and fix |
|---|---|
| full clone, clean checkout | a shallow clone (`git fetch --unshallow origin`) or local changes; move the OK, title and summary files out of the clone |
| version, tag, branch and release are new | not greater than the current version, or `vX.Y.Z`, `chore/release-x-y-z` or a release already exists: pick the next version, or finish the release in flight |
| release date (rule 9) | same day as the last release without (a), (c) before 30 days, or a date after today: wait, or ask the owner for the reason that applies |
| checks of the latest non-bot commit of main | a check of that commit failed or still runs (the regeneration bot's own commits are skipped): wait, or fix `main` first |
| merge queue idle | a `ci/merge-train-*` branch, or an open pull request with auto-merge enabled: hold the queue |
| changelog fragments | nothing under `changes/unreleased/` to release |
| owner's OK, release title, summary paragraph | the OK is empty or names another reason than `--reason`; the title is not `vX.Y.Z — <one line>`; the summary is not one paragraph |
| CHANGELOG section checks (after `release:prepare`) | an entry with no pull request number or only an issue number (rule 5), AI attribution (rule 6), a `vX.Y.Z`, `<…>` or `[RECOUNT]` placeholder, an HTML comment, or an `agent-assisted` the script cannot remove: fix the fragment in a normal pull request, then run again |
| a later step (build, release stamp, tests, drift gate, read-back) | the same failure the manual procedure would meet; the message says which |

After a STOP past the preconditions the branch exists only locally: `git switch -` and delete it.

**When script 2 says NO-GO.** It names the first failed check: gh not logged in or without write access; not
exactly one release for the tag, or not an unpublished draft; the tag not annotated, not on `main`, or not the merge
commit of exactly one merged `chore/release-x-y-z` pull request; the reason or OK missing in that pull request; the
draft's title or notes differ from it; `### Verify` wrong; an asset missing, of the wrong size or digest; the notes
break rule 6 or keep a placeholder; or the date breaks rule 9. Fix the cause and run `check` again. If `publish` gets
an unclear answer from GitHub, do not run it again: run `reread`.

### Rollback

Tags are never moved or deleted and `main` is never force-pushed: a mistake that reached `main` is fixed forward. Do
not revert the version bump there: `Tag release` would find the previous tag at another commit and fail.

| What went wrong | Do this |
|---|---|
| anything before the merge, another pull request merged meanwhile included | close the release pull request, delete its branch and run script 1 again |
| `tag` failed before it pushed the tag | fix the cause, then **Re-run failed jobs** on that `Tag release` run (the workflow has no manual trigger on purpose); never tag by hand |
| `tag` failed after it pushed the tag | the re-run finds the tag and builds no draft: prepare the assets and the release by hand with the manual procedure below |
| `snapshot` or `draft` failed | delete the partial draft if `draft` left one (it was never public), then **Re-run failed jobs** on the same run |
| wrong data or notes at the tag, release not published | do not publish; release the next patch under rule 9 (a) |
| wrong text in the published notes | edit the text of the GitHub release; the tag and the assets stay |
| wrong assets in the published release | delete them, build them again in a new directory (`npm run release-snapshot`), upload them and run *Mirror dataset* by hand with the tag |
| wrong data in the published release or a mirror | release the next patch the same day under rule 9 (a), and say in its notes what was wrong; mirrors get a new version, the old ones are not deleted |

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
`data/contributors.json`, which the website renders as `/contributors/`; `-- --gh` also asks `gh`, read only,
who opened each squash-merged pull request; maintainers and bots are left out and no email is listed), so
nobody waits more than one release to be credited. Commit both files in the release pull request.
Point the pinned-snapshot example in `README.md` (the `raw.githubusercontent.com/.../vX.Y.Z/` line
and its "was the latest on" date) at the new tag: `release:prepare` does not touch it, and the tag exists
as soon as the release pull request merges.
Then `npm run build` (the dataset and the repository docs),
`npm test`, delete `docs/releases/vX.Y.Z-draft.md` if there is one, commit, run `npm run check` (CI's drift gate) and open the pull request. When it merges, `Tag release` tags that commit
(rule 2) and creates the draft release (*Release with the scripts*). `npm run changelog:collect` moves the fragments under `## [Unreleased]` without a
release, for a preview.

## Verify

A release is a snapshot of `data/providers.json`. To check the one you downloaded:

```bash
git fetch --no-tags origin "refs/tags/vX.Y.Z:refs/remotes/origin/tags/vX.Y.Z"
git rev-parse 'refs/remotes/origin/tags/vX.Y.Z^{commit}'
git show refs/remotes/origin/tags/vX.Y.Z:data/providers.json | sha256sum
git switch --detach refs/remotes/origin/tags/vX.Y.Z
npm ci --ignore-scripts
npm run check -- --strict && npm test
```

Use a clean full clone; inspect `git status` before switching revisions. The checks above run against the tag as fetched from origin (`refs/remotes/origin/tags/vX.Y.Z`), never a local tag of the same name, and not against whichever branch happened to be checked out. `--strict` compares every derived file with the build in any regeneration mode (a release ships fully regenerated); it excludes the date-relative freshness badge. Run it before `npm test`: it builds the dataset into `dist/dataset/`, which is not committed.

Each release has `snapshot.json` (the data commit, the tooling commit and the Node version) and `SHA256SUMS` attached. With the files of a release in one directory:

```bash
sha256sum -c SHA256SUMS
git fetch --no-tags origin "refs/tags/vX.Y.Z:refs/remotes/origin/tags/vX.Y.Z"
git rev-parse 'refs/remotes/origin/tags/vX.Y.Z^{commit}' # must equal the commit in snapshot.json
git show refs/remotes/origin/tags/vX.Y.Z:data/providers.json | sha256sum # must equal the providers.canonical.json line
```

Keep the data commit and the tooling commit apart ([release preparation](docs/release-preparation.md)); neither checksums nor a tag replace CI and owner approval.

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
