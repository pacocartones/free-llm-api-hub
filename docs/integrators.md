# Building on API v1: a guide for integrators

For people who build routers, gateways, key managers or other tools on top of the dataset's static API. It covers the four files a router usually needs, what their values mean, how to use and credit the data, and what stays stable. Field-by-field detail lives in [Static JSON API: stability and versioning](api.md); this page links there rather than repeating it.

## The four files

All four are static files under `https://freellmapihub.com/api/v1/`. There is no server behind them, no authentication and no query parameters. Every file is regenerated from the committed data by `scripts/dataset.mjs` and redeployed on every dataset change, so a file changes only when the dataset does. For a given dataset each file is byte-stable. `generated` in each JSON file is the date of the last dataset change, not the build time.

| File | What it is for | Schema |
|---|---|---|
| [`providers.json`](https://freellmapihub.com/api/v1/providers.json) | The full record of every provider, verified or not: free tier, limits, flags, evidence. The source for any detail you show or filter on. | [`schema.json`](https://freellmapihub.com/api/v1/schema.json), generated from [`data/schema.json`](../data/schema.json) and kept in the v1 shape ([api.md](api.md#version-in-the-data-and-the-api-path)) |
| [`status.json`](https://freellmapihub.com/api/v1/status.json) | The small file to poll: per slug, `last_verified`, `freshness`, `free_now`, `oldest_field_check` and `last_change`. | [`status.schema.json`](https://freellmapihub.com/api/v1/status.schema.json), from [`data/status.schema.json`](../data/status.schema.json) ([api.md](api.md#provider-status-apiv1statusjson)) |
| [`openai-clients.json`](https://freellmapihub.com/api/v1/openai-clients.json) | Base URL, the **name** of the API-key environment variable (`env_key`) and sampled free models, for every verified OpenAI-compatible provider. Never a key value. | [`openai-clients.schema.json`](https://freellmapihub.com/api/v1/openai-clients.schema.json), from [`data/openai-clients.schema.json`](../data/openai-clients.schema.json) ([api.md](api.md#generated-client-configs)) |
| [`litellm.yaml`](https://freellmapihub.com/api/v1/litellm.yaml) | A ready LiteLLM proxy config for the text-LLM providers among them, with `os.environ/<env_key>` references. | No schema; a YAML config file ([api.md](api.md#generated-client-configs)) |

For OpenCode users, [`opencode.json`](https://freellmapihub.com/api/v1/opencode.json) is a ready config fragment (a `providers` block, IDs `fllmh-<slug>`, keys as `{env:<env_key>}`) for the same providers as `litellm.yaml`, and [`opencode.meta.json`](https://freellmapihub.com/api/v1/opencode.meta.json) carries the dataset version and each provider's `docs_url`, which OpenCode's schema does not accept ([api.md](api.md#generated-client-configs)). Free-tier terms change without notice: check each provider's docs before you rely on it.

Tools built on the `data.json` of mnfst/awesome-free-llm-apis can read [`compat/awesome-free-llm-apis.json`](https://freellmapihub.com/api/v1/compat/awesome-free-llm-apis.json) instead: the same shape, filled with the text LLM providers of these client configs, a lossy projection of the dataset ([api.md](api.md#compatibility-export-apiv1compatawesome-free-llm-apisjson)).

A provider enters or leaves the client configs when it becomes, or stops being, verified and OpenAI-compatible with a known base URL and key variable; `litellm.yaml` and `opencode.json` also need `is_text_llm: true`. The full list of v1 files is in [`index.json`](https://freellmapihub.com/api/v1/index.json) under `endpoints`.

## Fetching: cache, send a User-Agent

The files are free to fetch. Two requests:

- **Cache, and poll the small file.** Poll `status.json`; fetch `providers.json` again only when something you care about changed. Keep the response's `ETag` and send it back as `If-None-Match`: a `304 Not Modified` means your copy is current. Both [examples](#runnable-examples) do this.
- **Send an identifiable `User-Agent`** from servers and CLIs: your project's name, a version and a URL or contact, for example `example-router/1.0 (+https://example.com/contact)`. It lets the project tell clients apart and reach you if something goes wrong.

In a browser, send no custom headers: the files allow any origin (`access-control-allow-origin: *`), but a custom header triggers a CORS preflight, which the host refuses. The browser's own cache revalidates with the ETag for you.

## What the values mean

### `null` means "not stated", never "no"

A `null`, absent or empty value means the provider's pages do not say it, or nobody has recorded it yet. It never means `false`, "no" or `0` ([`scripts/lib/not-stated.mjs`](../scripts/lib/not-stated.mjs)). Show it as **not stated**, and test with `=== false` / `is False`, never with a falsy check.

For the four tri-state flags, `field_checks` records why a value is what it is ([`scripts/lib/field-checks.mjs`](../scripts/lib/field-checks.mjs)):

| `field_checks.<flag>.status` | Meaning | Suggested wording for a `null` flag |
|---|---|---|
| `stated` | an official page says it; the flag holds a value (or is `null` with a condition, see below) | – |
| `source_silent` | the provider's pages that should say it were read and do not | not stated in the provider's docs |
| `needs_account` | only an account would tell | not stated: needs an account to check |
| `sources_disagree` | two official pages contradict each other (`note` says how) | not stated: the provider's pages disagree |
| no entry (`not_checked`) | nobody has recorded a check; derived, never written in the data | not stated |

Entry shape and dates: [api.md, `field_checks`](api.md#fields-added-within-v1).

### The tri-state flags

`phone_required`, `card_required`, `commercial_ok` and `openai_compatible` are `true`, `false` or `null`. A flag that holds a value has a `stated` entry in `field_checks` with the official page and, in almost every case, the provider's sentence as `quote` ([the receipts rule](quotes.md#what-ci-checks-and-what-it-does-not)). A few official pages cannot be read by the tooling; their `stated` entry has `quote: null` and a `note`.

### `commercial_ok: "conditional"`

The canonical data allows `commercial_ok: "conditional"`. API v1 keeps `commercial_ok` as `boolean | null`, so it serves a conditional answer as `commercial_ok: null` **with** `commercial_ok_condition`, the provider's condition in plain text ([api.md](api.md#fields-added-within-v1)). Read it as:

| `commercial_ok` | `commercial_ok_condition` | Means |
|---|---|---|
| `true` / `false` | – | stated by the provider |
| `null` | present | commercial use is allowed **under a condition**: show the condition |
| `null` | absent | not stated |

A conditional answer also has `field_checks.commercial_ok.status: "stated"`. Do not turn a condition into `true` in your product: a condition is usually exactly what a router must respect (for example a provider's free quota not being allowed for API clients that serve users in some regions).

### `verified` and `last_verified`

`verified: true` means the entry's core facts (the free access exists, its headline numbers, its key catch, a live `docs_url`) were checked against the provider's own documentation on `last_verified`. The validator rejects a verified entry without that date or docs URL. It is not a real-time guarantee and not an endorsement; the softer fields (`openai_compatible`, `openai_base_url`, `modalities`, `best_for`) are not part of the verified claim. An unverified entry has `last_verified: null` and its `notes` say what could not be confirmed. See [What "verified" means](methodology.md#what-verified-means).

### `freshness` and `free_now` (in `status.json`)

Computed by [`scripts/lib/status.mjs`](../scripts/lib/status.mjs), graded at `generated_at` (the dataset's own date, never the build clock):

- **`freshness`**: `fresh` (verified at most `sla.due_after_days`, 60, days before `generated_at`), `due` (up to `sla.stale_after_days`, 90), `stale` (older: the SLA is breached) or `unverified`. To grade against your own today, regrade `last_verified` with the thresholds in `sla`.
- **`free_now`**: `true` for a verified entry whose last probe did not report the free tier gone; `false` when the last probe reported `tier-ended`; `null` when the entry is not verified (not stated). It is **not** a live check of the provider: a router still has to handle the provider's own errors and limits.

`providers.json` does not carry `free_now`; derive it with the same rule (`verified === true && probe_status !== "tier-ended"`, else `false` for `tier-ended` and `null` otherwise) or read it from `status.json`.

### Quotes

Several objects carry the provider's own sentence as `quote`: `field_checks.<flag>`, `data_policy`, `no_expiry`, `anonymous_access` and each `published_speed` entry. Each sits next to its source page and the day it was read (`sources`/`source` and `checked`). When you show one:

- show it verbatim, in quotation marks, as the provider's words, not as your own statement or the project's;
- show or link its source page and the day it was read;
- do not edit, shorten into a different meaning, or translate it without saying so.

CI checks the quotes of the register of quoted passages offline (field checks, data policies, published speeds); nothing checks that the page still says it today ([quotes.md](quotes.md#what-ci-checks-and-what-it-does-not)). Treat a quote as "the page said this on `checked`".

## Do not route around a provider's terms

A router chooses which provider serves a request. It must not be a way around the terms of the free tiers it routes to. The dataset records those terms where it finds them: in `notes`, `commercial_ok_condition`, the `field_checks` quotes and the provider's `docs_url`. In particular:

- **One account per person where the provider says so.** Some providers allow one free account per person or organization, or one free account per payment card; `notes` records such rules when the provider states them. Do not create, buy or pool several free accounts or keys to multiply a free quota, and do not spread one user's traffic across other people's accounts.
- **Limits are limits.** Do not rotate keys, accounts or IP addresses to get past a rate limit or quota. Treat `429` and quota errors as the answer.
- **Conditions apply to your users too.** A region, end-user, evaluation-only (`commercial_ok: false`) or "no production use" condition applies to the traffic you send on your users' behalf.
- **The provider's terms decide.** The dataset summarises and quotes; it is not legal advice and can be out of date. Link the provider's `docs_url` and let your users read the terms that bind them.

The dataset itself excludes resellers and unofficial proxies that re-expose another provider's models without authorization ([inclusion criteria](inclusion-criteria.md#what-gets-rejected)), and providers operated by sanctioned entities are not added (the decision on record is in the [backlog](backlog.md), under "Rejected by maintainer decision").

## Use and attribution

The data is under the MIT License ([`LICENSE`](../LICENSE)), and every JSON file of the API says `"license": "MIT"`:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, […] subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

That notice condition is the licence's only requirement. Beyond it, **crediting the project in your product is a request, not a requirement**. If you can, show a line such as:

> Free-tier data: [Free LLM API Hub](https://freellmapihub.com/) (MIT)

and link a provider's page, `https://freellmapihub.com/p/<slug>`, where you show its details. It tells your users where the data comes from and how fresh it is, and it sends corrections back to one place.

## Stability of v1

What [api.md](api.md#what-apiv1-guarantees) guarantees, in short:

- **Only additive changes within v1.** "A field present in a v1 response is never renamed, removed, or given a different type or meaning while v1 is served. New fields can appear at any time, so parse leniently: ignore keys you do not know." Paths listed in `index.json` keep their path for as long as v1 is served. The [release rules](../RELEASING.md) say the same from the other side: a change to a published file "that breaks a consumer is a major version; new fields, providers or pages are minor".
- **Values change; shapes do not.** Limits, flags and model samples change with every re-verification. A provider can leave the dataset when its free tier ends; its `slug` is never reused.
- **Breaking changes go to `/api/v2/`.** `/api/v1/` keeps being generated from the same data for a deprecation period announced in the changelog and on the API page. **The project commits to a deprecation notice of at least six months** before anything in v1 is removed or stops being served.
- One schema-only withdrawal (two property names no response ever carried) is on record in [api.md](api.md#what-apiv1-guarantees).

If you validate with the published schemas, fetch them fresh: copies from before dataset 2.15.0 reject fields added since ([api.md](api.md#version-in-the-data-and-the-api-path)). To pin one snapshot, use a release tag ([Pinning a snapshot](api.md#pinning-a-snapshot)).

## Runnable examples

Two small programs, kept next to this guide and run by [`scripts/integrator-examples.test.mjs`](../scripts/integrator-examples.test.mjs) against a local snapshot served by an HTTP server in the test (no network). Both send an identifiable `User-Agent`, make a conditional GET with `If-None-Match` and reuse their cached copy on `304`, and print `slug`, `last_verified` and `card_required` for the providers that are free now, with `null` printed as "not stated". Replace the `User-Agent` with your own.

- [`free_now.py`](examples/integrators/free_now.py): Python 3, standard library only (`urllib.request`, `json`), on `providers.json`, deriving `free_now` with the rule above. Run `python3 free_now.py`.
- [`free-now.ts`](examples/integrators/free-now.ts): TypeScript with `fetch` and no dependencies, on `status.json` with a lookup in `providers.json`. Node 24 runs it as it is, with no build step: `node free-now.ts`.

Both read `FLAH_API_BASE` (default `https://freellmapihub.com/api/v1`) and `FLAH_CACHE_DIR` (default `~/.cache/flah-example`).

---

_[← Docs index](README.md) · [Static JSON API](api.md) · [Methodology](methodology.md)_
