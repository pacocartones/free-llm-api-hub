# Backlog

A living, maintainer-facing checklist of concrete follow-ups. Direction and principles live in the [roadmap](roadmap.md); this is the actionable to-do. Check items off as they ship and add new ones freely.

## Live testing (probe) — see [live-testing.md](live-testing.md)

- [ ] **Wire the self-hosted Infisical → run the first real probe.** User creates the `/free-llm-api-hub` folder + read-only Machine Identity on the VPS; then `infisical run -- node scripts/probe.mjs --write`. Harness is built and tested (generic OpenAI-compatible path); waiting only on secrets.
- [ ] **Provider-specific probe adapters** for the non-OpenAI APIs: Gemini native, Cohere, Deepgram/AssemblyAI (speech), ElevenLabs, Pinecone, etc. (Phase-1 covers the generic OpenAI `/models` + chat/embeddings path only.)
- [ ] **Decide the zero-Actions deploy** (VPS → gh-pages branch, VPS nginx, or keep light pages.yml). `scripts/probe-cron.sh` only probes and never publishes, so it needs nothing for either choice. The weekly maintenance is already fully local ([update-playbook.md](update-playbook.md)); only the deploy decision remains.
- [ ] Render `data/probe-report.json` on the site: a live-tested badge (N of the providers that declare an `env_key`, refreshed within 30d) + a **measured** "fastest free APIs" collection from tokens/sec.
- [ ] Auto-flag `tier-ended` probe results onto the re-verification worklist / "Notably NOT free".

## Data — model samples (`models_free`)

- [ ] **Backfill the key-gated providers.** Groq, Cerebras, SambaNova and Scaleway expose a standard OpenAI `/models` endpoint but need an API key. Set each key in the local environment or local secrets store (`GROQ_API_KEY`, `CEREBRAS_API_KEY`, `SAMBANOVA_API_KEY`, `SCALEWAY_API_KEY`) — the `fetch-models` script already reads them and will fill `models_free` automatically (locally via `npm run models`; key-gated providers are skipped unless their key is set in the local environment). Until then these keep a conservative hand-picked sample.
- [ ] **Custom fetchers for the non-OpenAI-shaped ones.** Google Gemini (`/v1beta/models?key=`), Z.ai, Cohere (`/v1/models`, needs key), Cloudflare Workers AI (account-scoped model search) each need a small dedicated extractor in `scripts/fetch-models.mjs`.
- [ ] **Improve NVIDIA NIM / ModelScope sample quality.** The publisher round-robin currently surfaces some obscure models (alphabetical-first per vendor). Consider weighting toward headline models, or a small per-provider curated preference list.
- ✅ **`models_url`** is an optional, validated catalogue URL in the schema and provider pages; see [comparison dimensions](comparison-dimensions.md).

## Site & SEO

- ✅ **Per-page OG images for `/models/` and `/guides/`.** `og.mjs` generalized (`tagSvg`) to render one per guide + one for the model index; wired via `ogImage` in build.mjs.
- ✅ **Mobile navigation.** Added an accessible hamburger toggle (in the shared `site.js`, so identical on the homepage and every generated page) that drops the nav down as a panel below 900px; closes on link-follow / Escape / outside-click. Also surfaced **Guides** in the primary nav (was footer/hero-only).
- ✅ **Guides ↔ collections cross-links** and ✅ **FAQ blocks** (with `FAQPage` JSON-LD) on the higher-traffic collections.
- ✅ **Two new modality guides** — image generation + OCR/document-AI (nine guides as of 2026-10-25), mapping onto the new providers.
- ✅ **Explorer table polish** — desktop zebra striping, sortable-column affordance, width cap on the widest column, and a **NEW** marker (via the `added` field, rendered by the shared row code in both SSR and client).
- ✅ **Per-provider OG images** — `og.mjs` renders one per provider (`site/og/p/<slug>.png`), wired via `ogImage` in build.mjs and verified by `check-og.mjs`.

## Dataset / schema

- [x] Speed as a defensible, sourced field: `published_speed` records provider-published figures with a quote (#606). It does not support a "fastest" collection: vendor figures are claims under different conditions, and none is stated for the free tier.
- ✅ **Stable release tag per dataset `version`** — tagging `vX.Y.Z` at each schema/dataset version so downstream consumers can pin a snapshot (e.g. `v2.5.0`). The `Tag release` workflow now creates the tag when `version` in `data/providers.json` advances; see [RELEASING.md](../RELEASING.md).
- ✅ **History / diffs** — a "Change history" section on each provider page and `/api/v1/history.json`, mined from the git history of `data/providers.json` by `scripts/lib/history.mjs` (also the `/changes/` feed).

## Provider leads — verify before adding

Researched 2026-07-31 but held out of the dataset because the free access could
not be cleanly cited to the provider's own page _today_, or is card/region-gated.
Re-check each against the [inclusion criteria](inclusion-criteria.md); promote
only what confirms.

- [ ] **MiniMax** (LLM) — OpenAI-compatible confirmed (`https://api.minimax.io/v1`,
  also an Anthropic-compatible path), internationally reachable email signup.
  Checked 2026-11-14 (UTC): the [official API pricing page](https://platform.minimax.io/subscribe/token-plan?tab=api-enterprise)
  lists pay-as-you-go usage deducted from a funded account balance, while the
  [Token Plan page](https://platform.minimax.io/subscribe/token-plan) lists paid
  subscriptions and purchasable credit packs. The
  [paid-services agreement](https://platform.minimax.io/protocol/paid-agreement)
  describes API access as balance/resource-package funded and distinguishes
  promotional credits; no generally available free API tier or trial
  credit is documented on the official pages checked. Recheck if MiniMax
  publishes explicit public grant terms. The [official Eigent tutorial](https://platform.minimax.io/docs/solutions/eigent#step-1-get-minimax-api-key)
  mentions a free quota for new pay-as-you-go users, but states no amount,
  expiry or eligibility conditions; this does not establish a generally available
  free API offer. Thanks @abhi478jeetur-rgb for identifying this qualification
  in #634. Also Anthropic-compatible worth noting.
- ✅ **Upstage** (Solar LLM + Document Parse/OCR) — now a provider in the dataset (re-verified 2026-10-08).
- ✅ **Veryfi** (OCR) — now a provider in the dataset (re-verified 2026-10-08).
- [ ] **Replicate** (image/video) — re-verified 2026-11-14 against its pricing
  page, billing docs and terms (§2.2(c)): "run select models for free… after a
  bit you'll be asked to set up billing", but no page states a concrete
  allowance (credits, runs or time), so it still cannot be cited. Add only if
  a concrete allowance can be cited.
- ✅ **Alibaba Cloud AI Catalyst Program** — now a program in the dataset
  (page read 2026-11-14: "Up to 2B free Model Studio tokens. Up to $120k cloud
  credits support. POC coupons."; validity and eligibility not stated on the page).
- [ ] **OCR / doc-AI tail** (each has a real free/trial tier per research, held to
  avoid tilting the dataset into an OCR directory): Datalab, Reducto, ABBYY Cloud
  OCR SDK, Parsio, Airparser, Extracta.ai, Pen-to-Print. Add selectively if a gap
  appears.
- ✅ **Speech tail:** Voicegain, Smallest.ai, Retell AI and Camb.ai are all providers in the dataset (re-verified 2026-10-08).
- [ ] **From `npm run discover` (2026-07-31):** `inclusionai` (InclusionAI /
  Ant Group — Ling/Bailing models appear free on OpenRouter) shows free models we
  don't cover. Checked 2026-11-14 (UTC): InclusionAI's
  [verified official GitHub organization](https://github.com/inclusionAI)
  describes its work as open-source models and research and links to its model
  hubs. The [official website](https://inclusion-ai.org/) could not be fetched
  during this check, so its contents remain unknown; maintainers should retry
  the website check. Do not infer whether it documents a hosted inference API,
  pricing, or a direct free-tier signup until the site can be reviewed.
  Aggregator availability alone does not meet the inclusion criteria, so keep
  this as an unconfirmed lead rather than adding a provider. Recheck if
  InclusionAI publishes direct API documentation. (`poolside` is now a provider
  in the dataset.)
- [ ] **Chinese labs (region-gated):** Baidu Qianfan / ERNIE (1M free tokens per
  model, big catalog), ByteDance Volcengine/Doubao, StepFun, SenseNova — real free
  tiers but mainland phone/ID gates make them poor fits for an international
  builder audience. Revisit if any drops the ID wall for overseas devs.

- [ ] **Rejected by maintainer decision (do not add):** GigaChat API (Sber /
  SaluteDevices), proposed in #903 and dropped on 2026-11-26. It is operated by
  Sber (SaluteDevices), a Russian bank under EU and US sanctions; its free
  Freemium mode bars commercial use and is effectively unusable for most users
  outside Russia. Its free offer was real when checked (365M yearly tokens,
  [individual tariffs](https://developers.sber.ru/docs/ru/gigachat/tariffs/individual-tariffs)),
  so the reason is the operator, not the offer. Revisit only if the sanctions
  situation changes.

- [ ] **Explicitly NOT free (do not add; leave in "Notably NOT free" thinking):**

  Moonshot/Kimi intl (needs a $1 minimum recharge; the $5 voucher needs $5 of
  cumulative recharge; checked 2026-11-20, see [sources](sources.md#checked-with-what-each-page-says)), DeepInfra (card or prepayment is
  required before any service use; checked 2026-11-14 against the
  [official pricing page](https://deepinfra.com/pricing)), Chutes, Together AI
  (official billing article requires a minimum $5 credit purchase; checked
  2026-11-14, see [source review](sources.md#checked-with-what-each-page-says)),
  Parasail, GMICloud, Inference.net, Lepton (folded into NVIDIA), Nomic (pivoted).

- [ ] **Hyperbolic — documented $1 credit; inclusion review pending.** The
  [inference overview](https://hyperbolic.ai/docs/inference/overview) read
  2026-11-14 states that personal Free Tier accounts can use inference after
  phone verification, which adds $1 credit; the balance must be above zero.
  This supersedes the earlier GPU-cloud-only check and the "credit no longer
  documented" classification. No recurring allowance or promotion is stated.
  Review remaining inclusion requirements and terms before adding a provider;
  see the [dated source review and scope](sources.md#checked-with-what-each-page-says).

## Discovery & research infrastructure

- ✅ **Automated the OpenRouter `:free` diff** — [`scripts/discover.mjs`](../scripts/discover.mjs)
  (`npm run discover`, `--write` to snapshot, `--json` for machine output). Reads
  OpenRouter's unauthenticated `/api/v1/models`, keeps `:free` variants, and
  reports what's NEW since the last snapshot plus **publishers with free models
  we don't list as a first-party provider** (leads). Never edits the dataset.
- [ ] Track the competitive/lead sources in [sources.md](sources.md) on the
  monthly scan; benchmark our freshness against mnfst/awesome-free-llm-apis.
- [ ] Consider a second discovery feed (models.dev or the Portkey pricing
  dataset) behind the same `discover.mjs` report, for cross-checking.

## Bigger bets (under consideration)

- ✅ **Small documented public JSON API over the dataset** — shipped as a *static* versioned API at [`/api/v1/`](https://freellmapihub.com/api/) (full + slices by category/constraint/modality) plus `llms.txt`/`llms-full.txt` for agents. No query params (static hosting); slices cover the common filters.
- ✅ Free AI **coding tools** shipped as a [separate section](https://freellmapihub.com/coding-tools/), backed by `data/coding-tools.json` and `data/coding-tools-own-key.json`; excluded from provider counts and ranking.

## Recently shipped

- ✅ `models_free` with an automated live refresh (`scripts/fetch-models.mjs`); the providers that publish a `/models` list carry it in `models_free` (OpenRouter, Pollinations, NVIDIA NIM, ModelScope, plus the key-gated Groq/Cerebras/SambaNova/Scaleway when keys are set). Ollama Cloud carried one too; it is now in [`data/not-free.json`](../data/not-free.json).
- ✅ Searchable [free model index](https://freellmapihub.com/models/) (`/models/`).
- ✅ Data-generated [SEO guides & collections](https://freellmapihub.com/guides-and-collections/) with editorial top picks + `FAQPage` structured data.
- ✅ Credit programs split into two standalone pages (startups / students & research).
- ✅ Provider pages: prominent free-models block, modality-aware quickstart with a real model, freshness read-out, cross-links to guides & collections.

---

_[← Docs index](README.md) · [Main README](../README.md)_
