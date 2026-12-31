# Security Policy

This repository contains JSON datasets, the scripts that build the published JSON API files, local maintenance scripts and an optional MCP stdio server in `packages/mcp/`. The website at freellmapihub.com is not built here; it has no application server or database. Local probes use API keys from the operator's environment; those credentials must never enter datasets, logs or generated output.

## Supported versions

Only `main` and the latest dataset release (the highest `vX.Y.Z` tag) receive security fixes. For the MCP server in `packages/mcp/`, only the latest version published on npm does.

## Reporting a vulnerability

If you find a security issue — for example, a way the build/validation scripts could be abused, unsafe content in the published JSON API files or the MCP server, or a supply-chain concern in the workflows — please report it privately:

- Use **[GitHub's private vulnerability reporting](https://github.com/pacocartones/free-llm-api-hub/security/advisories/new)** (Security → Report a vulnerability), **or**
- Email **admin@freellmapihub.com** (alternative to the private report above; please don't put exploit details in a public issue).

Please **don't** open a public issue for a genuine vulnerability until it's been addressed. You should get a first answer within 3 working days (best effort).

This is the security policy of this repository; the one shared by the maintainers' repositories is in [pacocartones/.github](https://github.com/pacocartones/.github/blob/main/SECURITY.md).

## Scope

In scope:
- The build/validation and maintenance scripts in `scripts/`, including credential handling in probes and model fetches.
- The MCP stdio server in `packages/mcp/`, its data loading and dependencies.
- The published JSON API files built by `scripts/dataset.mjs` (e.g. dataset content that would be unsafe for a consumer to render).
- The GitHub Actions workflows in `.github/workflows/`.

Out of scope:
- Vulnerabilities in the third-party **LLM providers** listed in the dataset — report those to the provider directly.
- The accuracy of a provider's free-tier terms — that's a data correction, not a security issue. Use the [inaccuracy form](../../issues/new?template=inaccuracy.yml).

## Automation and permissions

Two workflows write to `main`, both with a one-hour token of the regeneration GitHub App, not `GITHUB_TOKEN`: `regenerate.yml` commits the derived files (push mode) and `merge-train.yml` merges approved pull requests. The other workflows below do not write to `main`. Their checked-in triggers and permissions are defined in [`.github/workflows/`](.github/workflows/); live environment protections and repository settings must be checked separately:

| Workflow | Trigger | Token permissions |
|---|---|---|
| `verify.yml` | pull request, relevant `data/**` or `scripts/**` push to `main`, manual | workflow default `contents: read`; the report job (runs on `main` only, never on a pull request) has only `issues: write` — opens, updates or closes one issue when Verify fails on `main`; checks out nothing |
| `commit-policy.yml` | pull request (opened, edited, synchronize, reopened) | workflow default none; its one job, `commit-policy`, grants `contents: read` to the reusable workflow of `pacocartones/.github` — checks the new commits, the branch name and a maintainer pull request's title; cannot write anything |
| `pr-description.yml` | pull request (opened, edited, synchronize, reopened) | workflow default none; the calling job grants `pull-requests: read` to the reusable workflow of `pacocartones/.github` — fails while a maintainer pull request's description has an AI footer; reads the description through the API, checks out nothing, cannot write anything |
| `not-blocked.yml` | pull request (opened, synchronize, reopened, labeled, unlabeled) | workflow default none, and the calling job grants nothing to the reusable workflow of `pacocartones/.github` — fails while the pull request carries `blocked`; cannot write anything |
| `release-reason.yml` | pull request (opened, edited, synchronize, reopened, milestoned, demilestoned) | workflow default none; the calling job grants `contents: read`, `issues: read`, `pull-requests: read` to the reusable workflow of `pacocartones/.github` — checks a release pull request's milestone and Release reason line; cannot write anything |
| `mcp-ci.yml` | pull request and push to `main` when the MCP package, its workflows or its scripts change | `contents: read` — cannot write anything |
| `ai-trailer-alert.yml` | push to `main` | `contents: read` — reports only |
| `codeql.yml` | every pull request, weekly schedule, manual | job-scoped `contents: read`, `actions: read`, `security-events: write` — code scanning |
| `scorecard.yml` | weekly schedule, branch-protection change, manual | workflow default `read-all`; analysis job: `security-events: write`, `id-token: write` — publishes security results |
| `tag-release.yml` | push to `main` (data/providers.json, its script or the workflow) | workflow default none; the tag job has `contents: write` — pushes the annotated `vX.Y.Z` tag when the dataset version advances; for a new tag the snapshot job (`contents: read`) builds the snapshot assets and the draft job (`contents: write`) creates a draft release with them; never writes to `main` |
| `release-mcp.yml` | `mcp-v*` tag | job-scoped `contents: read`; the publish job, in the `release-mcp` environment, adds `id-token: write` — publishes to npm and the MCP registry after environment approval, only with `NPM_PUBLISH_ENABLED=true` |
| `welcome.yml` | issue opened, `pull_request_target` (opened) | job-scoped `issues: write`, `pull-requests: write` — greets a newcomer with a comment, without checking out pull-request code |
| `first-merge-thanks.yml` | `pull_request_target` (closed) | job-scoped `issues: read`, `pull-requests: write` — comments only after a first outside contribution is merged; does not check out pull-request code |
| `thank-past-contributors.yml` | manual on `main` | workflow default none; job-scoped `contents: read`, `issues: read`, `pull-requests: write` — in `on` mode, posts one thank-you comment per outside contributor on their latest merged pull request, up to 30 per run (`shadow`, the default, only lists them); checks out `main` only |
| `community-health.yml` | weekly schedule, manual on `main` | workflow default none; job-scoped `contents: read`, `issues: write`, `pull-requests: read` — creates or updates one tracker issue and comments there when free good first issues run low; checks out `main` only |
| `weekly-worklist.yml` | weekly schedule, manual on trusted `main` | job-scoped `contents: read`, `issues: write` — refreshes issue #4 metadata only |
| `issue-assign.yml` | issue comment | job-scoped `contents: read`, `issues: write` — handles `/take` and `/release`; checks out `main`'s code only, never pull-request code |
| `take-reminder.yml` | daily schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — only when `TAKE_REMINDER_MODE` is `on` (or `shadow`, which only lists); reminds an assignee once per assignment after 7 days without a pull request or comment; checks out `main` only; never unassigns, closes or labels |
| `regenerate.yml` | relevant push to `main` (`data/**`, `content/state/**`, `scripts/**`, the workflow), daily schedule, manual, `repository_dispatch` (its own, when `main` moved during the build) | workflow default none; job-scoped `contents: read` (the gate, build and publish jobs) and `issues: write` (the failure report); the publish job, in the `regenerate` environment, mints the App token (`contents: write`, `pull-requests: write`) that commits the derived files to `main` |
| `merge-train.yml` | manual (dispatched on `main`), schedule every 30 minutes | workflow default none; the plan job reads only (`contents`, `pull-requests`, `issues`, `checks`, `statuses`, `actions`); the act job has `contents: read`, `pull-requests: write`, `issues: write`, `actions: write` and, in the `regenerate` environment, mints the App token (`contents: write`, `pull-requests: write`) that pushes train branches and merges |
| `merge-train-kick.yml` | `pull_request_target` (auto-merge enabled or disabled; labeled `blocked` or `needs-coordinator` while auto-merge is enabled), `workflow_run` of Verify, Commit policy, CodeQL and Regenerate derived files | workflow default none; job-scoped `actions: write` to dispatch `merge-train.yml` on `main`; checks out nothing |
| `source-watch.yml` | weekly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — reports quote drift in one issue; never edits data |
| `monthly-checks.yml` | monthly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — reports link, URL and OpenCode schema checks in one issue; never edits data |
| `monthly-issues.yml` | monthly schedule, manual on `main` | job-scoped `contents: read`, `issues: write` — opens the two monthly contributor issues; never edits data |
| `mirror-dataset.yml` | release published, manual | job-scoped `contents: read` — copies the release snapshot to Hugging Face and Kaggle with their own secrets, when those are set |
| `web-deploy-trigger.yml` | `workflow_run` of Regenerate derived files on `main`, schedule every two hours and daily, manual | `contents: read` (workflow and both jobs); the trigger job, in the `web-deploy` environment (deployments only from `main`), posts the website's deploy hook when the live build is behind `main` — checks out nothing (anonymous tree-only fetch of `main`); writes nothing to the repository |
| `web-watch.yml` | schedule every 6 hours, manual (watch or parity) | workflow default `contents: read`; the watch and parity jobs (`contents: read`) check out the run's ref (on a manual run from another branch, that branch), never pull-request code; the report job has only `issues: write`, checks out nothing and runs only when the run's ref is `main` — opens or updates one issue when the watch fails; the watch may submit changed URLs to IndexNow |
| `ai-footer.yml` | pull request and issue opened or edited, issue comment and pull-request review comment created or edited, pull-request review submitted or edited | workflow default none; the calling job grants `issues: write`, `pull-requests: write` to the reusable workflow of `pacocartones/.github` — removes an AI footer line from the issues, pull-request descriptions, comments and reviews of the maintainer accounts (matched by numeric account id); checks out nothing |

No workflow that checks out or executes fork pull-request code has repository-content write permissions
or repository secrets. CodeQL requests `security-events: write` only for code-scanning results;
fork pull-request tokens remain subject to GitHub permission restrictions. The `pull_request_target` comment workflows run trusted base-branch logic
with narrowly scoped write tokens and never check out or execute the fork's code.

Derived files are not committed by contributors: in push mode the regeneration bot (a GitHub App)
commits them to `main` after a merge ([regeneration bot](docs/regeneration-bot.md)), and the merge
manager merges approved pull requests with the same App
([merge train](docs/maintenance/merge-train.md)); that App is the only bypass actor of the `main`
ruleset. Other write-capable automation is limited to package publication, the dataset mirrors, the website's deploy hook, security-result
upload, release tagging and draft releases, issue reports and metadata or pull-request comments/assignment, dispatching the merge manager, and removing AI footers from the maintainer accounts' issues, pull-request descriptions, comments and reviews. The comment and assignment workflows never check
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
- The `web-deploy` environment (read 2026-12-05) accepts deployments only
  from the branch `main`, with no required reviewer.

Workflow checks alone do not prevent a user or another token from moving tags;
these settings do, and live GitHub settings remain authoritative.

## Notes for users of the data

- The dataset contains **only links to public provider documentation**. It never contains API keys, secrets, or credentials — and it never should. Do not submit any.
- `scripts/dataset.mjs` and `scripts/repo-docs.mjs` use Node built-ins and repository modules. Validation uses locked Ajv development dependencies. The optional MCP server has runtime dependencies in its own lockfile. Install development tools with `npm ci --ignore-scripts` and review lockfile changes.
