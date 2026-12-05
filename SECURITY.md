# Security Policy

This repository contains JSON datasets, a static site, local maintenance scripts and an optional MCP stdio server in `packages/mcp/`. The published website has no application server or database. Local probes use API keys from the operator's environment; those credentials must never enter datasets, logs or generated output.

## Reporting a vulnerability

If you find a security issue — for example, a way the build/validation scripts could be abused, an XSS vector in the interactive site, or a supply-chain concern in the workflows — please report it privately:

- Use **[GitHub's private vulnerability reporting](https://github.com/pacocartones/free-llm-api-hub/security/advisories/new)** (Security → Report a vulnerability), **or**
- Email **admin@freellmapihub.com** (alternative to the private report above; please don't put exploit details in a public issue).

Please **don't** open a public issue for a genuine vulnerability until it's been addressed. You should get a first answer within 3 working days (best effort).

## Scope

In scope:
- The build/validation and maintenance scripts in `scripts/`, including credential handling in probes and model fetches.
- The MCP stdio server in `packages/mcp/`, its data loading and dependencies.
- The static site in `site/` (e.g. DOM-injection via dataset content).
- The GitHub Actions workflows in `.github/workflows/`.

Out of scope:
- Vulnerabilities in the third-party **LLM providers** listed in the dataset — report those to the provider directly.
- The accuracy of a provider's free-tier terms — that's a data correction, not a security issue. Use the [inaccuracy form](../../issues/new?template=inaccuracy.yml).

## Automation and permissions

Two workflows write to `main`, both with a one-hour token of the regeneration GitHub App, not `GITHUB_TOKEN`: `regenerate.yml` commits the derived files (push mode) and `merge-train.yml` merges approved pull requests. The other workflows below do not write to `main`. Their checked-in triggers and permissions are defined in [`.github/workflows/`](.github/workflows/); live environment protections and repository settings must be checked separately:

| Workflow | Trigger | Token permissions |
|---|---|---|
| `verify.yml` | pull request, relevant `data/**` or `scripts/**` push to `main`, manual | `contents: read` — cannot write anything |
| `commit-policy.yml` | pull request | `contents: read` — cannot write anything |
| `lighthouse.yml` | pull request (accessibility and SEO), push to `main`, nightly schedule and manual (performance) | `contents: read` for the measuring jobs; the report job, on `main` only and without checking out code, has job-scoped `issues: write` to open, update or close one performance issue |
| `mcp-ci.yml` | pull request and push to `main` when the MCP package or its workflow changes | `contents: read` — cannot write anything |
| `ai-trailer-alert.yml` | push to `main` | `contents: read` — reports only |
| `pages.yml` | relevant push to `main`, daily schedule, manual | `contents: read`, `pages: write`, `id-token: write` — publishes the site |
| `codeql.yml` | every pull request, weekly schedule, manual | job-scoped `contents: read`, `actions: read`, `security-events: write` — code scanning |
| `scorecard.yml` | weekly schedule, branch-protection change, manual | workflow default `read-all`; analysis job: `security-events: write`, `id-token: write` — publishes security results |
| `tag-release.yml` | push to `main` (data/providers.json) | `contents: write` — pushes the annotated `vX.Y.Z` tag when the dataset version advances; never writes to `main` |
| `release-mcp.yml` | `mcp-v*` tag | job-scoped `contents: read` and `id-token: write` — publishes to npm and the MCP registry after environment approval |
| `welcome.yml` | first issue or pull request opened | job-scoped `issues: write`, `pull-requests: write` — posts a comment without checking out pull-request code |
| `first-merge-thanks.yml` | pull request closed | job-scoped `pull-requests: write` — comments only after a first outside contribution is merged; does not check out pull-request code |
| `weekly-worklist.yml` | weekly schedule, manual on trusted `main` | job-scoped `contents: read`, `issues: write` — refreshes issue #4 metadata only |
| `issue-assign.yml` | issue comment | job-scoped `contents: read`, `issues: write` — handles `/take` and `/release`; checks out `main`'s code only, never pull-request code |
| `take-reminder.yml` | daily schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — reminds an assignee once per assignment after 7 days without a pull request; checks out `main` only; never unassigns, closes or labels |
| `regenerate.yml` | relevant push to `main` (`data/**`, `scripts/**`, `CONTRIBUTING.md`, `docs/methodology.md`, the workflow), daily schedule, manual | workflow default none; job-scoped `contents: read` (the gate, build and publish jobs) and `issues: write` (the failure report); the publish job, in the `regenerate` environment, mints the App token (`contents: write`, `pull-requests: write`) that commits the derived files to `main` |
| `merge-train.yml` | manual (dispatched on `main`), schedule every 30 minutes | workflow default none; the plan job reads only (`contents`, `pull-requests`, `issues`, `checks`, `statuses`, `actions`); the act job has `pull-requests: write`, `issues: write`, `actions: write` and, in the `regenerate` environment, mints the App token (`contents: write`, `pull-requests: write`) that pushes train branches and merges |
| `merge-train-kick.yml` | `pull_request_target` (auto-merge enabled or disabled; labeled `blocked` or `needs-coordinator` while auto-merge is enabled), `workflow_run` of Verify, Commit policy, Lighthouse and CodeQL | workflow default none; job-scoped `actions: write` to dispatch `merge-train.yml` on `main`; checks out nothing |
| `source-watch.yml` | weekly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — reports quote drift in one issue; never edits data |
| `monthly-checks.yml` | monthly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — reports link, URL and quote checks in one issue; never edits data |
| `monthly-issues.yml` | monthly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — opens the two monthly contributor issues; never edits data |
| `mirror-dataset.yml` | release published, manual | job-scoped `contents: read` — copies the release snapshot to Hugging Face and Kaggle with their own secrets, when those are set |
| `ai-footer-strip.yml` | issue opened or edited, issue comment and pull-request review comment created or edited | job-scoped `issues: write`, `pull-requests: write` — removes an AI footer from the maintainer account's issues and comments; checks out nothing |
| `publish-mcp.yml` | manual, only from `main` with `NPM_PUBLISH_ENABLED=true` | job-scoped `contents: read`; the publish job, in the `release-mcp` environment, adds `id-token: write` — the one-time first npm publication of the MCP package |

No workflow that checks out or executes fork pull-request code has repository-content write permissions
or repository secrets. CodeQL requests `security-events: write` only for code-scanning results;
fork pull-request tokens remain subject to GitHub permission restrictions. The `pull_request_target` comment workflows run trusted base-branch logic
with narrowly scoped write tokens and never check out or execute the fork's code.

Derived files are not committed by contributors: in push mode the regeneration bot (a GitHub App)
commits them to `main` after a merge ([regeneration bot](docs/regeneration-bot.md)), and the merge
manager merges approved pull requests with the same App
([merge train](docs/maintenance/merge-train.md)); that App is the only bypass actor of the `main`
ruleset. Other write-capable automation is limited to site and package publication, security-result
upload, release tagging, issue metadata or pull-request comments/assignment, dispatching the merge manager, and removing AI footers from the maintainer account's issues and comments. The comment and assignment workflows never check
out or execute pull-request code.
All checkouts disable persisted credentials. Release tagging supplies the token only to
its explicit tag push; no credential is stored in the workspace Git configuration.
CodeQL runs one JavaScript/TypeScript analysis with no build or dependency installation;
it does not analyze Actions workflow YAML. There is no push trigger, so merging a PR
does not duplicate its scan. Superseded runs for
the same PR/ref and event are cancelled. Weekly and manual scans remain available.
See [required checks](CONTRIBUTING.md#required-checks) for the documented check contract
and the distinction between workflow definitions and live branch protection.
The model-sample backfill (`npm run models`) runs locally and on-demand, never in Actions.
A change to `scripts/` is reviewed as code, not as data.

## Release tag integrity and follow-up settings

For a dataset release, the checked-out commit must equal `GITHUB_SHA` and be
reachable from the refreshed `origin/main`. An existing `vX.Y.Z` tag is accepted
only if the remote object is annotated and resolves to exactly that commit;
a lightweight tag, a different commit or unavailable remote state fails the job.
Tags are never moved to make a mismatch pass. Changing provider data without
advancing its version will therefore fail if that version's tag already points
to an earlier commit; resolve the version/release deliberately rather than
rewriting a published snapshot.

Repository rulesets (read 2026-11-29):

- `main merge gate` requires a pull request and the five
  [required checks](CONTRIBUTING.md#required-checks) on `main`; its one bypass
  actor is a GitHub App.
- `main integrity` blocks deleting and force-pushing `main`, with no bypass actor.
- `Immutable release tags` blocks updating and deleting `v*` tags.
- Their creation is not restricted by a ruleset: the `Tag release` workflow
  creates them with the workflow token, and GitHub does not accept the Actions
  app as a bypass actor on a personal repository.
- `MCP release tags` blocks creating, updating and deleting `mcp-v*` tags for
  everyone except repository admins.
- The `release-mcp` environment accepts deployments only from `mcp-v*` tags,
  and requires a reviewer other than the person who triggered it.

Workflow checks alone do not prevent a user or another token from moving tags;
these settings do, and live GitHub settings remain authoritative.

## Notes for users of the data

- The dataset contains **only links to public provider documentation**. It never contains API keys, secrets, or credentials — and it never should. Do not submit any.
- The interactive site is fully static. The explorer reads its inlined data without a request, with same-origin `providers.json` and raw GitHub fallbacks when needed. The compare view fetches same-origin `scores.json` and `providers.json`; the embeddable widget fetches the public dataset. The verified-providers badge is an SVG generated at build and served from this site (no request to `img.shields.io`), and the GitHub star count is written into the pages when the site is built (the deploy reads it from the GitHub API), so the browser makes no GitHub API call for it.
- `scripts/build.mjs` uses Node built-ins and repository modules. Validation uses locked Ajv development dependencies; social-image generation uses `@resvg/resvg-js`. The optional MCP server has runtime dependencies in its own lockfile. Install development tools with `npm ci --ignore-scripts` and review lockfile changes.
