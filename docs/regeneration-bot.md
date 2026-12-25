# Regeneration bot

`.github/workflows/regenerate.yml` rebuilds the derived files (README tables, `collections/`, the generated docs, `CITATION.cff`, `badge-verified.json`, `derived-fingerprints.json`) after every push to `main` that changes a canonical input, using the code already on `main`. The goal is that a data pull request only has to change `data/` plus a changelog fragment, so open data pull requests stop conflicting on generated files.

It has three steps, picked by the repository variable `REGEN_MODE` and, for pull requests from forks, the committed file [`.github/regen-mode`](../.github/regen-mode). **It runs in step 2, `push`.**

**The mode lives in two places, and they must agree.** GitHub does not pass repository variables to workflows run for pull requests from forks, so there `vars.REGEN_MODE` is empty. When it is, the *Regeneration mode* step of `verify.yml` reads `.github/regen-mode` from the pull request's **base branch** (fetched from `origin`, never from the pull request's own tree, so a pull request cannot relax its own gate). When the variable has a value, it wins. Changing the mode therefore means setting the variable **and** merging a one-line change to `.github/regen-mode`; `scripts/regen-mode-file.test.mjs` fails if the file holds anything but `off`, `shadow` or `push`.

| Step | `REGEN_MODE` | What happens | Risk to `main` |
|---|---|---|---|
| 0 | unset (default) or anything else | The workflow starts and skips everything after the gate. | None |
| 1. Shadow | `shadow` | Rebuilds after each merge (and nightly). With the GitHub App configured it opens or updates a **draft** pull request from `chore/regenerate-derived`; without it, it only reports the diff in the run summary and as the `regen-patch` artifact. The pull-request drift gate in `verify.yml` stays blocking. | None: nothing is pushed to `main` |
| 2. Push | `push` | Commits the regenerated files straight to `main` as the App. The drift gate in `verify.yml` blocks only hand-edited derived files, release pull requests that are not regenerated and drift outside the allowlist (see [What push mode changes](#what-push-mode-changes)). | Needs the ruleset bypass below |

**In push mode, data pull requests no longer regenerate or commit derived files:** they change `data/` plus a changelog fragment, and the bot commits the derived files to `main` after the merge. In any other mode (after a rollback), contributors regenerate locally as [CONTRIBUTING.md](../CONTRIBUTING.md#for-provider-data-edit-the-source) says. In shadow mode `main` is already in sync when a pull request merges, so every shadow pull request is a determinism bug in the bot's environment (Node, git history): close it, note the cause and fix it.

## How it is built

- **Jobs.** `gate` (mode + loop guard) → `build` (read-only token, no secrets: `npm ci --ignore-scripts`, validate, `dataset.mjs` then `repo-docs.mjs`, allowlist, second build must change nothing, `npm test`) → `publish` (Environment `regenerate`, installs nothing, re-checks the allowlist, then mints a one-hour App token and commits) → `report` (opens or comments on one "Regeneration bot failed" issue).
- **Allowlist.** Every changed, added or deleted path must be a generated target: `isGeneratedOutput()` from [scripts/generated-targets.mjs](../scripts/generated-targets.mjs). Otherwise the run fails before any token exists and nothing is written. Logic in [scripts/lib/regenerate.mjs](../scripts/lib/regenerate.mjs), tested in `scripts/regenerate.test.mjs`.
- **Loop prevention.** (1) The `paths` filter holds no generated target (`!data/probe-report.json`). (2) The gate skips a push made by the App, by `GITHUB_TOKEN`, or whose tip commit starts with `chore(generated):` (the subject of every bot commit). (3) The build is idempotent, so a repeated run finds nothing to commit.
- **Concurrency.** One run at a time (`group: regenerate`, never cancelled); each run builds the current tip of `main`, so the pending run covers every merge in between. In push mode a rejected push is never forced: if `main` moved, the run asks for a new one on the new tip (`repository_dispatch`, with the App token: its Contents permission covers it), since the newer merge starts none when it changed no input; if `main` did not move, the run fails and points here.
- **Why a GitHub App and not `GITHUB_TOKEN`.** This repository does not allow Actions to create pull requests (`can_approve_pull_request_reviews: false`), a pull request opened with `GITHUB_TOKEN` does not run the required checks, and `GITHUB_TOKEN` can never be a ruleset bypass actor for step 2. The App's pull requests run every check, its commits are signed by `<slug>[bot]` (not a maintainer identity, so `commit policy` applies only the branch rule, and `chore/regenerate-derived` passes it), and its key only exists inside the `publish` job.
- **Not recommended:** turning on *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests*. It would also let any workflow approve pull requests, its pull requests would still run no checks, and it does not help step 2. The workflow does not use it.

## The derived files of a pull request, as a patch (no App needed)

*Dataset integrity* (`verify.yml`) already rebuilds every pull request. When the derived files differ from that build, in any mode and whether or not the gate blocks, it lists them in the run summary and uploads them as the `regen-preview-patch` artifact (7 days), so a contributor without Node, or the maintainer, can `git apply --binary regen-preview.patch` on the pull request branch (it is cut against the merge commit, so it applies cleanly while the branch is up to date with `main`). In push mode the summary also gives the gate's verdict: `in-sync`, `bot-would-regenerate` (only derived files the pull request did not touch are stale; it passes), `would-block-hand-edit` (the pull request edits derived files that do not match the build) or `would-block-release` (a release pull request must ship fully regenerated); the logic is `driftGate()` in [scripts/lib/regenerate.mjs](../scripts/lib/regenerate.mjs). `npm run check` runs the same gate locally. It uses only the `pull_request` event with a read-only token: no secret, no App, nothing pushed or commented, so it is safe for pull requests from forks.

## Settings it relies on

- **GitHub App** `free-llm-api-hub-regen` (its slug, and the login `free-llm-api-hub-regen[bot]`), installed on this repository only, with no webhook. Permissions: **Contents** and **Pull requests**, read and write; nothing else.
- **Environment `regenerate`:** deployments from `main` only; its secret `REGEN_APP_PRIVATE_KEY` is the whole `.pem` file. Keep no other copy outside a password manager.
- **Repository variables:** `REGEN_MODE`, `REGEN_APP_CLIENT_ID` (the App's Client ID) and `REGEN_APP_SLUG`.
- **Rulesets on `main`**, not classic branch protection, which offers no bypass for an App on a personal repository:
  - *main integrity*: no deletions, no force pushes, and an **empty bypass list**;
  - *main merge gate*: a pull request with its conversations resolved, up to date with `main` and with the required checks green. The App is its only bypass actor (**Always allow**); without that, the push to `main` is refused.

## What push mode changes

Everything here is keyed on `REGEN_MODE` = `push` (on fork pull requests, `.github/regen-mode` on the base branch); with `shadow`, `off` or no value the workflows behave as before the cut-over.

- **Contributors.** A data pull request changes `data/` (and a changelog fragment) and nothing generated. It does not run `npm run build` to commit its output. A release pull request (`npm run release:prepare`) still ships every derived file regenerated, because `tag-release.yml` tags its merge.
- **`verify.yml`** (required checks *Dataset integrity* and *Windows tests*, names unchanged). Both jobs regenerate the derived files before running the checks, so the suite sees what `main` will hold after the bot. The last step of *Dataset integrity* rebuilds and calls `regenerate-guard.mjs drift-gate` (`driftGate()` in [scripts/lib/regenerate.mjs](../scripts/lib/regenerate.mjs), tested in `scripts/regenerate-cutover.test.mjs`). It blocks only:
  - `would-block-hand-edit`: the pull request changes a derived file and that file does not match the build. The bot would overwrite the edit silently. Fix: `git checkout origin/main -- <file>` (and let the bot regenerate it), or regenerate on a branch that is up to date with `main`;
  - `would-block-release`: a release pull request with stale derived files;
  - drift outside the bot's allowlist (the bot would refuse to write it: a bug in the generator or the allowlist).

  Stale derived files the pull request did not touch (`bot-would-regenerate`) pass. The same rule applies to the push run on `main`, so a merge followed by the bot's commit does not open a "Verify failed on main" issue. In any other mode the old step, "Generated files must be in sync with the data", runs unchanged and every drift blocks.

## The website after the bot

`web-deploy-trigger.yml` runs after each run of *Regenerate derived files* on `main`, and every two hours: it compares the `public_sha` in the live `/build.json` with `main` and triggers a website build when an input the website reads changed, the bot's `chore(generated):` commits included. A website build that started between a merge and the bot's commit can lag one commit behind; `web-watch.yml` can report that once, and the next trigger run rebuilds from the regenerated `main`. With `WEB_WATCH_ORIGIN` unset these workflows do nothing; see [Architecture, Around the website](architecture.md#4-around-the-website).

## Rollback

At any step: set `REGEN_MODE` to `off` **and** merge `.github/regen-mode` = `off`. Both are needed: the variable alone leaves pull requests from forks on the file's mode, and deleting the variable instead of setting it makes every pull request read the file. Nothing else needs reverting: outside push mode the cut-over's workflows behave as before, so the strict drift gate is back on the next run and contributors regenerate locally again. Pull requests opened during push mode without derived files then need `npm run build` (or the `regen-preview-patch` artifact) before they can merge.

**If the App key leaks:** App page → *Private keys* → delete it, generate a new one, update `REGEN_APP_PRIVATE_KEY`, and review the `[bot]` commits. The App is never in the "main integrity" bypass list, so it cannot force-push or delete `main`.
