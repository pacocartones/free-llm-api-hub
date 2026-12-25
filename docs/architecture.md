# Architecture — pipeline, data model, scripts

The map for anyone touching the code. **Edit canonical inputs and generators; regenerate their outputs.** Provider facts live in `data/providers.json`, but the pipeline also consumes companion datasets, editorial metadata and hand-written documentation.

The website at freellmapihub.com is not built in this repository: it is built from this repository's data (see [Around the website](#4-around-the-website)).

## 1. The data-first pipeline

```
data/providers.json   ─┐
data/programs.json    ─┤──►  scripts/dataset.mjs    ──►  dist/dataset/ (not committed): providers.json, providers.csv,
data/*.json            │     (npm run dataset)            scores.json, the badges, changes.xml, changes.atom,
data/*schema.json      │                                  api/v1/*, manifest.json; and derived-fingerprints.json
content/state/*.md     │                                  (committed), the sha256 of each of those files
git log of data/       │
                       └──►  scripts/repo-docs.mjs  ──►  README.md (generated regions), collections/*.md,
                             (npm run repo-docs)          docs/schema.md, docs/api.md (examples),
                                                          docs/comparison-dimensions.md (flag gaps),
                                                          docs/credit-programs.md (tables), CITATION.cff,
                                                          badge-verified.json
```

- **Canonical inputs:** `data/providers.json` and `data/programs.json`, plus the companion files listed below. Schema files describe contracts; they are not generated from provider records.
- **Other build inputs:** `data/not-free.json` (the one source of the README's "Notably NOT free" section), `data/best.json`, `data/editorial.json`, `data/provider-summaries.json`, `data/sponsorships.json`, `data/probe-report.json`, `data/gpu-compute.json`, `data/coding-tools.json` and `data/coding-tools-own-key.json`. Quotes and quote reports are validated evidence records; follow [quotes.md](quotes.md) when changing them.
- **Hand-written inputs with generated regions:** `README.md`, `CITATION.cff`, `docs/api.md`, `docs/credit-programs.md` and `docs/comparison-dimensions.md` retain authored text around generated sections or fields. Edit authored text at its source and run the build. Other docs and scripts remain hand-maintained.
- **`npm run build`** runs both targets, `scripts/dataset.mjs` and then `scripts/repo-docs.mjs`. Both are idempotent for the same inputs, Git history and reference day. Date-relative and history-derived exceptions are described below.
- **CI:** `verify.yml` installs the locked development tools with lifecycle scripts disabled, then runs `validate` + `check-links` + `check-history` (git-mined history) + the pipeline tests on every PR, plus a **blocking drift check** whose strictness follows `REGEN_MODE` ([regeneration-bot.md](regeneration-bot.md)). In push mode, the current one, the checks run on a freshly regenerated tree, a data pull request commits no derived files, and the gate blocks only derived files edited by hand, a release that is not regenerated, and drift outside the allowlist; `regenerate.yml` then commits the derived files to `main` through a dedicated GitHub App after the merge, writing only paths allowed by `scripts/generated-targets.mjs`. In any other mode (a rollback), the gate fails the PR until the author regenerates locally (`npm run build`) and commits the results in the same PR. On a pull request whose derived files differ from a fresh build, in either mode, `verify.yml` also uploads them as the `regen-preview-patch` artifact, so they can be applied without a local build, and its run summary lists the dataset diff (providers changed, files of `providers.json` and `/api/v1/*` that change, score moves). Provider re-verification, probes and the `models_free` backfill (`npm run models`) stay local and on-demand. **Corollary: nothing may be relative to the *current date*** in committed generated files — everything committed must be byte-stable for a given dataset (the "NEW" badge and the freshness colours are computed from the data's own newest date, `datasetAsOf`, so they are deterministic and safe in committed files).
- **Weekly issue metadata:** `weekly-worklist.yml` runs the dependency-free `refresh-worklist.mjs --write` against trusted main Mondays at 09:17 UTC and on manual main dispatch, serializing runs. It replaces only issue #4's generated body from the shared `stalenessWorklist` renderer, with a UTC date and immutable dataset commit link. Preview locally with `npm run worklist:refresh`; see [manual recovery](update-playbook.md#recover-a-stale-issue-worklist) for delayed or disabled schedules. It makes no provider requests, verifies no claims and edits no dataset or badge artifacts. Human review and the clean-worktree handoff remain required for provider changes.
- **Monthly source checks:** `monthly-checks.yml` runs `scripts/monthly-checks.mjs --publish` on the 1st of each month at 06:23 UTC and on manual dispatch, from trusted main with `contents: read` and `issues: write` only. It runs `check-links`, `check-sources`, `verify-quotes` (no `--write`) and `check-opencode-schema` (the generated `opencode.json` against OpenCode's published schema) and opens one `Monthly source check: YYYY-MM` issue when any fails, comments on the open one if it exists, and closes it after a clean run. The issue carries only our own URLs, ids and statuses, never page text; provider CDNs often answer runners with 403, so a failure there is a lead to re-check by hand, not a data change.
- **Monthly contributor issues:** `monthly-issues.yml` runs `scripts/monthly-issues.mjs --publish` on the 1st of each month at 06:37 UTC and on manual dispatch, from trusted main with full git history, `contents: read` and `issues: write` only. It opens `Free tier changes — <Month YYYY>` (type Data, labels `help wanted` and `tracker`) for the month that ended, with providers added and removed (month-end snapshots) and field changes (`lib/history.mjs`, `lib/changes.mjs`, the same history as `/changes/` and `/state/`), and `New provider candidates — <Month YYYY>` (type Data, labels `help wanted` and `tracker`) for the current month, with the non-text share against the 35% guardrail. An issue with the same title, open or closed, is never opened twice; a shallow clone fails the history plausibility check instead of reporting an empty month. It never edits data.
- **Weekly source watch:** `source-watch.yml` runs `scripts/source-watch.mjs --publish` Mondays at 06:41 UTC and on manual dispatch, from trusted main with `contents: read` and `issues: write` only and no secret. It re-reads every page cited in `data/quotes.json` as `quotes:add` does and keeps one "Source watch: quotes to re-check" issue (missing quotes per provider; fetch errors only after two runs in a row), closed when a run is clean. Its run-to-run state is a hidden comment in that issue and the full report a run artifact; nothing is written to the repository. See [the playbook](update-playbook.md#source-watch).

  *E2E-verified 2026-08-13 (PR #127), before push mode, with the strict gate: a bare data change without regenerated files fails the drift step (verify run `31746567051`, exit 1, with the remediation instructions in the step summary); pushing the same change with the regenerated files committed passes (run `31746721656`).*

  **The freshness badge is not committed.** It has to be date-relative — a freshness badge that only moves when the data moves is not measuring freshness — so the dataset writes it to `dist/dataset/badge-freshness.json` (not committed) and every build of the website, including the daily one, publishes it; the README badge reads it from the website. Nothing may assert that a badge built on one day equals one built on another.

  **Release-only lines.** `version` and `generated` in `data/providers.json` are the dataset release: there `generated` is the release date and moves only with `version` (`npm run release:prepare`; `scripts/check-release-stamp.mjs` fails a pull request that moves it otherwise). Only `date-released` in `CITATION.cff` prints that stamp. Every public date keeps its documented meaning, "the date of the last dataset change" ([api.md](api.md)): the build derives it as `datasetAsOf`, the newest of the stamp and every date recorded on a provider (`last_verified`, `added`, `last_probed`, `data_policy`/`free_limits`/`no_expiry`/`anonymous_access` `checked`; `scripts/lib/release-stamp.mjs`), from the committed data only, and uses it for the API envelopes, the CSV `dataset_generated` column, the published `providers.json`, "Data of …" lines and the score. Changelog entries are fragments, `changes/unreleased/*.md`, moved into `CHANGELOG.md` by the release. So a data pull request no longer edits a canonical line that every other data pull request edits; the derived date still moves when a pull request records a newer date, which rewrites date lines in aggregate outputs (the CSV column and the fingerprints). Those are regenerated, never hand-merged: two pull requests from the same day write identical lines, and otherwise `npm run sync-main` rebuilds them.

**The dataset is pinned.** `derived-fingerprints.json` (a sha256 of every file of `dist/dataset/`) is itself a drift-gate target: a change to any file of the dataset - `providers.json`, `api/v1/*`, the CSV, ... - is visible in review and fails CI until the author commits the regenerated fingerprints. `dist/` is not committed, so the pins are the only committed trace of it. The deliberate exclusions are the date-relative freshness badge (`badge-freshness.json`) and the git-log-derived files — `api/v1/history.json`, `api/v1/changes.json`, `api/v1/status.json` (whose `last_change` comes from that history), `changes.xml` and `changes.atom` — whose content embeds dates of the git history, so it shifts across a squash merge and cannot be deterministically pinned.

## 2. Data model

### `data/providers.json`
Top level: `{ $schema, version (semver, the dataset release), generated (YYYY-MM-DD), source, note, providers: [...] }`.
Schema in `data/schema.json`; validated by `scripts/validate.mjs`. Canonical byte-format enforced by `scripts/_serialize.mjs` (the `ORDER` array). **Field order in the file MUST match `ORDER`** or the serializer self-test fails.

Per-provider fields (grouped for reference; the authoritative serialization order is `ORDER` in `scripts/_serialize.mjs`):

| field | type | notes |
|---|---|---|
| `slug` | kebab-case, unique, never reused | stable ID; drives `/p/<slug>.html`, `env_key`, OG path |
| `name` | string, unique | display name |
| `category` | `ongoing` \| `trial` | splits README tables + site |
| `free_type` | `perpetual` \| `renewing-quota` \| `recurring-credit` \| `trial-credit` | finer shape |
| `free_tier` | string | what you actually get, concrete |
| `rate_limits` | string | |
| `notes` | string | "the catch" — the fine print that bites |
| `best_for` | string \| null | editorial one-liner (subtitle in table + card) |
| `modalities` | array of `text,vision,image,audio,embeddings,rerank,ocr` | |
| `models_free` | array of strings \| null | SAMPLED model IDs (attribute, not core claim). Refreshed by `fetch-models.mjs`. |
| `models_url` | url (optional) | the provider's own model catalogue page; may include paid models |
| `expires` | string \| null | e.g. "30 days" |
| `docs_url` | url | **primary source** — provider's own page. Required when `verified:true`. Also drives the "Visit website" button. |
| `phone_required` | true/false/null | null = not stated (pages and the README show "not stated") |
| `card_required` | true/false/null | |
| `commercial_ok` | true/false/null, or `"conditional"` in the canonical dataset | `"conditional"` requires `commercial_ok_condition`; API v1 projects it to null and scoring/coverage treat it as unconfirmed |
| `commercial_ok_condition` | string \| null | concise provider condition; required only for `commercial_ok: "conditional"`, retained when API v1 projects the flag to null |
| `openai_compatible` | true/false/null | |
| `openai_base_url` | url \| null | only when `openai_compatible !== false` |
| `is_text_llm` | boolean (required) | free offering gives text/chat LLM API access; eligibility for the top 10 |
| `model_tier` / `model_tier_source` | 0-4 / object, or both null | derived from a cited LMArena rating (thresholds in `lib/model-tier.mjs`); validated against the rating |
| `free_limits` | object \| null | published numeric limits with `source` and `checked`; never estimated |
| `no_expiry` | object \| null | trial credits only: the provider's own statement that the credit does not expire, with `source`, `checked` and a short `quote`; validated, never combined with a non-null `expires` |
| `anonymous_access` | object \| null | the provider's own statement that the API works with no account, with `source`, `checked`, a short `quote` and an optional `note`; validated; drives the `anonymous-access` collection |
| `published_speed` | array (optional) | speed figures the provider publishes for models of its `models_free`, each with `source`, `checked` and a `quote`; provider claims, never measurements; validated (`lib/published-speed.mjs`) |
| `field_checks` | object (optional) | per tri-state flag, why it holds its value: `status` (`stated`, `source_silent`, `needs_account`, `sources_disagree`), `checked`, `sources`, optional `quote` and `note`; validated (`lib/field-checks.mjs`) |
| `data_policy` | object \| null | what the provider says about prompts: `trains_on_prompts`, `retention`, with `source` and `checked`, optional `quote`, `note` and `plan_named`; never estimated, shown on the provider page only when set |
| `playground_url` | https url (optional) | provider-owned no-code playground; requires a non-empty `docs_url`; adds a "Try it" button |
| `keys_url` / `keys_url_source` | https url (optional, together) | the provider's own page where a signed-up user creates an API key, exactly as its docs link it, and the docs page that links it; never guessed; requires a non-empty `docs_url`; adds a "Get a free key" button between the free limits and the quickstart |
| `external_ids` | object (optional) | `models_dev` / `litellm`: the provider's id in those router catalogs, only when it is the same provider; every value must be in the newest snapshot of its catalog in `data/external-catalogs/` (refreshed by hand with `scripts/external-catalogs.mjs`, never in CI; a catalog whose robots.txt the strict gate cannot read, such as models.dev's, is downloaded in a browser by a person and passed with `--from <file>`); not a CSV column |
| `env_key` | UPPER_SNAKE | secret NAME for probe/fetch-models. **STRIPPED from all public output** (the published providers.json and /api) except the client configs (`api/v1/openai-clients.json`, `api/v1/litellm.yaml`, `api/v1/opencode.json`), whose purpose is to tell users which variable to put their own key in. Never the value. |
| `verified` | boolean | true = independently confirmed against own docs on `last_verified` |
| `last_verified` | YYYY-MM-DD \| null | must be null when `verified:false` |
| `added` | YYYY-MM-DD (optional) | provenance: when it entered the dataset. Drives the NEW badge (≤45d) of the website. Set once; never changes. |
| `last_probed` | YYYY-MM-DD \| null | live-probe date (probe.mjs) |
| `probe_status` | `live`/`auth-ok`/`auth-failed`/`tier-ended`/`rate-limited`/`error`/null | `live` → "live-tested" badge; `auth-ok` → credentials checked, no inference |

The serializer **skips absent keys**, so new optional fields only appear on providers that have them, and existing rows are untouched.

### `data/programs.json`
`{ generated, note, startups: [...], research: [...] }`. Each entry:
- startups: `{ name, url, what, funds, who }`
- research: `{ name, url, audience, what, funds, who }` (audience required)
- `funds`: `yes` = first-party LLM-API credits · `partial` = cloud/compute usable for managed LLM APIs · `no` = training/perks/adjacent infra.


## 3. Scripts (`scripts/`, npm scripts in `package.json`)

- **`dataset.mjs`** (`npm run dataset`) — writes the dataset to `dist/dataset/` (not committed), at the paths the website serves it: `providers.json`, `providers.csv`, `scores.json`, the two badges, `changes.xml`, `changes.atom` and every file of `api/v1/`, plus `manifest.json` (sha256 and size of each file, the commit, whether the history was complete), and rewrites `derived-fingerprints.json`. It computes the shared values once with `datasetInputs()` (`lib/dataset-inputs.mjs`: the data, its date, the scores, the git-mined history, the monthly reports of the change feeds, the client configs behind the ADVISORY-007 host guard) and writes the files with one call, `writeDatasetFiles()` (`lib/dataset-outputs.mjs`, one function per file). Uses git for the per-provider change history: it needs a **full clone** (`fetch-depth: 0` in CI) and fails on a shallow clone unless `--allow-shallow`. See [api.md](api.md#the-dataset-as-files-npm-run-dataset).
- **`repo-docs.mjs`** (`npm run repo-docs`) — writes the committed public files generated from the data: the README regions (with the `figureErrors` check), `docs/schema.md`, the examples of `docs/api.md`, the flag gaps of `docs/comparison-dimensions.md`, `CITATION.cff`, the root `badge-verified.json`, `collections/*.md` with `collections/README.md`, and the tables of `docs/credit-programs.md`. Reads `data/` only (no git, no clock); the code is in `lib/repo-docs-outputs.mjs`.
- **Module graphs.** `validate.mjs`, `dataset.mjs`, `repo-docs.mjs` and the MCP parity test reach no module that renders a page: `scripts/validate-graph.test.mjs` walks their imports.
- **`validate.mjs`** (`npm run validate`, part of `npm test`) — first validates `data/providers.json` against `data/schema.json` with the locked JSON Schema tooling (Draft 2020-12 + standard formats), then applies repository-specific integrity rules: unique slug/name, verified→(last_verified+docs_url), `added` freshness, programs.json shape and probe-report consistency. Exit 1 on any issue.
- **`_serialize.mjs`** — the ONE canonical serializer (`ORDER`, `serialize`, `roundTripError`). Shared by fetch-models, probe, add-provider and release-prepare (and their tests) so they never drift. `roundTripError` asserts byte-exact.
- **`fetch-models.mjs`** (`npm run models`, `--write`, `--self-test`) — refreshes `models_free` from each provider's own `/models` endpoint. PUBLIC (no key): openrouter (`:free`), pollinations (regular, non-paid-only models of `gen.pollinations.ai/v1/models`), nvidia-nim, modelscope, typhoon (ollama-cloud was dropped: its public catalogue does not identify the free subset). KEY-gated (only if env var set): groq, cerebras, sambanova, scaleway, wandb-inference. Real IDs only; a fetch failure leaves the field untouched. Deterministic publisher-diverse sample (largest publisher catalogues first), cap 8; keyed requests refuse redirects and every body is read with a byte cap.
- **`discover.mjs`** (`npm run discover`, `--write`, `--json`) — diffs OpenRouter's `:free` catalog vs a stored snapshot (`data/discover-snapshot.json`) and reports NEW free models + publishers not listed as first-party (leads). Never edits the dataset.
- **`probe.mjs`** (`npm run probe`) — live-tests each free tier with a real key from `process.env[env_key]`; writes `last_probed`/`probe_status`. Generic OpenAI-compatible path only so far. Run on demand, locally: `node scripts/probe.mjs --write --auth-only`; see [live-testing.md](live-testing.md).
- **`staleness.mjs`** (`npm run worklist`) — re-verification worklist, printed locally, report-only: 🔴 overdue (>90d), 🟡 due soon (61–90d), ⚠️ never verified, plus this week's batch and the cliff watch (many entries sharing one verification date). Same buckets as the badge, imported from `rules.mjs`; see [freshness-sla.md](freshness-sla.md). The weekly pass follows it ([update-playbook.md](update-playbook.md)).
- **`refresh-worklist.mjs`** (`npm run worklist:refresh`, explicit `--write`) — previews the same worklist with UTC date and checked-out HEAD provenance; only `--write` publishes issue #4's body through JSON stdin to `gh`. Skips identical bodies; closed/missing issues and failed writes fail visibly. The weekly workflow uses it without installing dependencies. Entire-body replacement resets checkboxes; discussion belongs in comments, and publication is not provider verification.
- **`reverify.mjs`** (`npm run reverify`, `--batch N`, `--fetch-for-human-review`) — prints the local re-verification worklist without network access by default. A human-only opt-in fetches provider prose through the bounded public-URL transport and writes warning-labelled dossiers under the operating system's temporary directory, outside the checkout. Agents may handle only the later human-authored edit in a fresh worktree that never contained current or legacy dossiers.
- **`check-history.mjs`** (CI) — cheaply validates the git-mined per-provider history (two git processes, no build) before the full test suite.
- **`check-links.mjs`** (`npm run links`, part of `npm test`) — validates local Markdown file paths across tracked and non-ignored new Markdown files, including nested docs, release instructions, templates and package READMEs. Absolute paths and paths escaping the repository are rejected, including Windows forms on Linux. A `#anchor` must match a heading of the local Markdown file it points to; external destinations are not validated. Never touches the network. The external `docs_url` sweep is a local on-demand pass in the [update playbook](update-playbook.md); genuine failures (not 401/403/405/429 bot-blocks) are reported for human follow-up; the checker does not open issues.
- **`probe-cron.sh`** — the VPS weekly cron helper (Infisical → probe → models → build → reviewed diff). It never stages or pushes generated output; a human opens the pull request.

npm scripts: `build (dataset, then repo-docs), dataset (the dataset files to dist/dataset/), repo-docs (the committed repository docs), validate, links, worklist, worklist:refresh, reverify, models, discover, probe, test (validate + release stamp + links + test suites), check (validate + build + diff-gate), check-live (the live sitemaps are there, well formed and complete enough), smoke-live (every URL of the live sitemap answers 200)`.

## 4. Around the website

The website at freellmapihub.com is built from the inputs of this repository that the `web-deploy-trigger.yml` bullet below names (the workflow's `WATCHED` list). This repository holds only the tooling that keeps it in step and checks it from outside; every part of it is inert until the owner sets the variables below.

| Setting | Where | Effect |
| --- | --- | --- |
| `WEB_WATCH_ORIGIN` | repository variable | The origin the website is served from. Unset: `web-deploy-trigger.yml` and `web-watch.yml` only print a notice. |
| `WEB_DEPLOY_HOOK` | secret of the `web-deploy` environment | The deploy hook URL of the website build. Empty: the trigger job prints a notice and posts nothing. Never printed or logged. |
| `WEB_HOST` = `cloudflare` | repository variable | `web-watch.yml` submits changed URLs to IndexNow (on production only). |

- **The build stamp.** The website publishes `/build.json` with at least `public_sha`, the commit of this repository it built. Both workflows read it.
- **`web-deploy-trigger.yml`** (every 2 h, at 05:17 UTC, after each run of *Regenerate derived files* on `main`, and *Run workflow* with an optional `force`): triggers a website build when `/build.json` is missing, when `force` is set, at the 05:17 run (the daily refresh), or when `main` differs from `public_sha` in an input the website build reads from this repository (`data/`, `content/state/`, `CONTRIBUTING.md`, `CHANGELOG.md`, `CITATION.cff`, `docs/methodology.md`, `derived-fingerprints.json`; a script change that changes the dataset shows up in `derived-fingerprints.json`, which the regeneration bot rewrites first). It compares with anonymous git on a tree-only clone and checks nothing out. The `trigger` job runs in the `web-deploy` environment (so the owner can add reviewers or branch rules there) and sends `curl -fsS -X POST "$WEB_DEPLOY_HOOK"`; its token is `contents: read`.
- **`web-watch.yml`, mode `watch`** (every 6 h): `/build.json` must answer; the live `sitemap.xml` and `sitemap-state.xml` must answer 200, be well-formed XML, list at least 200 URLs together (`MIN_SITEMAP_URLS`) and carry only `https://freellmapihub.com/` URLs, and `sitemap-state.xml` must list its monthly reports, each answering 200, and be advertised by `robots.txt` (`check-sitemap-live.mjs`, which reads nothing from the working tree); every URL of the origin's sitemap must answer 200 on that origin (`smoke-live.mjs --origin`); `/api/v1/providers.json` must send `access-control-allow-origin: *`; on `https://freellmapihub.com` the home page must send HSTS and a CSP; a retired provider's OG image (`/og/p/<slug>.png` for each `/p/<slug>` source of `data/redirects.json`) that still answers 200 is a warning (`check-og-retired-live.mjs`, an error with `--error` once those images are removed). With `WEB_HOST` = `cloudflare` on production, the URLs whose `<lastmod>` changed since the previous watch (whose sitemaps it keeps in `actions/cache`) go to IndexNow; the first run only stores the sitemaps. A failed watch on `main`, or a scheduled one that times out or is cancelled, opens or updates one issue, *web-watch failing*, of type Bug with the label `area:site`. A watch right after a merge can fail once if the website built before the regeneration bot's commit; the next trigger run rebuilds.
- **`web-watch.yml`, mode `parity`** (*Run workflow*, inputs `a` and `b`, defaulting to `https://freellmapihub.com` and `WEB_WATCH_ORIGIN`): `node scripts/parity-crawl.mjs --a <a> --b <b> --host-map --allow scripts/parity-allow.json --out <dir>`. It requests every sitemap URL, every `data/redirects.json` source, a fixed list of extension, trailing-slash and non-page paths (`/og/manifest.json` among them) and the OG image of one provider chosen from `data/providers.json` from both origins, follows redirects by hand, and compares status, redirect chain, final URL, canonical, meta robots, `x-robots-tag`, content type, CORS, HSTS, CSP, `cache-control`, the GA measurement ID and a body hash without build stamps; it also compares both sitemaps in full. `--host-map` counts B's host as `freellmapihub.com`. It fails when A sends `noindex`, when a B that is not production does not, when the random path is not a 404, when `/googlee1498fc573a3811d.html` is not a direct 200, when a URL does not answer, or on a difference that `scripts/parity-allow.json` does not list with a `reason`. At most 4 requests per second. The report (`report.json`, `report.md`) is uploaded as an artifact and written to the run summary.

### IndexNow

[IndexNow](https://www.indexnow.org) (`api.indexnow.org`, which shares URLs with Bing, Yandex and the other participating engines) lets new and changed URLs skip the wait for a crawl. Google does not take part; it reads the sitemaps.

- **Key.** `INDEXNOW_KEY` in `scripts/lib/indexnow.mjs`. The website serves it at `/<key>.txt`; the key is public by design: serving it proves the site owns the host, and it authorises nothing but these pings.
- **Which URLs.** `changedUrls()` in `scripts/lib/indexnow.mjs`: the URLs of the live sitemaps that are new, or whose `lastmod` changed, since the previous watch, newest first and capped at 100 (`URL_CAP`). Removed URLs are not sent; the engines see the 404.
- **Submit.** `node scripts/indexnow.mjs --submit` first checks that the key file answers on the live site, then POSTs `{host, key, keyLocation, urlList}`, and logs the status (200 submitted, 202 key validation pending, 403/422 key or host problem, 429 throttled).
- **Never fails the watch.** The steps are `continue-on-error`, have a `timeout-minutes`, use a 15 s timeout per request, and the script exits 0 on every path. They use no secret and receive the URL list through the environment, never interpolated into the script.

---

_[← Docs index](README.md) · [Main README](../README.md)_
