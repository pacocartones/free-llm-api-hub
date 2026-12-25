# Free LLM API list: 99 providers, checked 25 Dec 2026

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <img src="assets/banner-light.png" alt="Free LLM API Hub: a field of coloured circles, one per provider, drawn from its own data" width="840">
</picture>

<!-- AUTOGEN:tagline:start -->
**We read the docs. You ship the code.**
<!-- AUTOGEN:tagline:end -->

A continuously-verified dataset of free LLM & AI-model APIs.

Free LLM APIs plus adjacent model APIs — image, speech, embeddings, rerank and OCR: free tiers, trial credits and no-cost quotas.
Every entry is dated and sourced to the provider's own docs, and what we could not confirm is marked. Just what's actually free, and the fine print that bites.

<img src="assets/demo.svg" alt="Terminal demo: curl freellmapihub.com/api/v1/no-card.json returns Google Gemini, Cloudflare Workers AI, Cohere, OVHcloud AI Endpoints and Fireworks AI" width="740">

[![Verify](https://github.com/pacocartones/free-llm-api-hub/actions/workflows/verify.yml/badge.svg)](https://github.com/pacocartones/free-llm-api-hub/actions/workflows/verify.yml)
[![Freshness](https://img.shields.io/endpoint?url=https://freellmapihub.com/badge-freshness.json)](#how-verification-works)
[![Verified providers](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/pacocartones/free-llm-api-hub/main/badge-verified.json)](docs/methodology.md)
[![Website](https://img.shields.io/badge/explorer-freellmapihub.com-9C4A00.svg)](https://freellmapihub.com/)
[![License: MIT](https://img.shields.io/badge/license-MIT-6A5048.svg)](LICENSE)

**[🔎 Interactive explorer](https://freellmapihub.com/)** &nbsp;·&nbsp; **[📊 Dataset](data/providers.json)** &nbsp;·&nbsp; **[🧪 How we verify](docs/methodology.md)** &nbsp;·&nbsp; **[➕ Add a provider](docs/tutorial-first-provider.md)**

Not sure where to start? [Find my free API](https://freellmapihub.com/find/) asks six questions and gives you a shortlist.

⭐ **Useful? [Star the repo](https://github.com/pacocartones/free-llm-api-hub)** so other builders find it. &nbsp;·&nbsp; 🛠 **Want to help?** Start with a [good first issue](https://github.com/pacocartones/free-llm-api-hub/contribute) or the [first-contribution steps](CONTRIBUTING.md#your-first-contribution-step-by-step).

</div>

---

## TL;DR — pick by what you actually need

Each pick links to its full verified profile on the live site.

| I want… | Start with | Why |
|---|---|---|
| **The smartest model, free** | [Google Gemini](https://freellmapihub.com/p/google-gemini) | Frontier-class models, not just open weights, on a free tier that renews |
| **Published speed figures** | [Cerebras](https://freellmapihub.com/p/cerebras) or [SambaNova Cloud](https://freellmapihub.com/p/sambanova) | Each provider's own figure for gpt-oss-120b: ~3,000 tok/s (Cerebras), ≥700 tok/s (SambaNova Cloud). Provider claims, not our measurement; neither says it applies to the free tier |
| **The most free volume/day** | [Cloudflare Workers AI](https://freellmapihub.com/p/cloudflare-workers-ai) (10k Neurons) or [OpenRouter](https://freellmapihub.com/p/openrouter) (50 req/day, 1,000 once you have bought $10 of credit) | Highest ceilings for a side project with real traffic |
| **No card *and* no phone** | [OVHcloud AI Endpoints](https://freellmapihub.com/p/ovhcloud-ai-endpoints) | SiliconFlow gates signup behind phone verification |
| **No card; phone not stated** | [Google Gemini](https://freellmapihub.com/p/google-gemini) | Google does not say whether signup needs a phone; its API key page mentions only project verification |
| **Open weights** (Llama, DeepSeek, Qwen, GLM) | [OpenRouter](https://freellmapihub.com/p/openrouter) or [Cloudflare Workers AI](https://freellmapihub.com/p/cloudflare-workers-ai) | Widest open-model selection on an ongoing free tier |
| **Permanently free, no trial clock** | [Z.ai (GLM)](https://freellmapihub.com/p/zai-glm), or [SiliconFlow](https://freellmapihub.com/p/siliconflow) if you can pass China real-name verification | Several models priced at $0 indefinitely, not just for a trial window |
| **An OpenAI-compatible endpoint** | [Groq](https://freellmapihub.com/p/groq), [OpenRouter](https://freellmapihub.com/p/openrouter), [Cloudflare Workers AI](https://freellmapihub.com/p/cloudflare-workers-ai) | Point the OpenAI SDK at a new `base_url` and you're done |
| **EU / data-sovereignty hosting** | [OVHcloud](https://freellmapihub.com/p/ovhcloud-ai-endpoints) or [Scaleway](https://freellmapihub.com/p/scaleway) | French/EU providers; OVHcloud even has an anonymous, no-account tier |
| **Free embeddings & rerank** | [Jina AI](https://freellmapihub.com/p/jina-ai) or [Cohere](https://freellmapihub.com/p/cohere) | 10M free tokens (Jina, OpenAI-compatible) or 1,000 calls/mo (Cohere) |
| **Free speech-to-text / TTS** | [Deepgram](https://freellmapihub.com/p/deepgram) or [AssemblyAI](https://freellmapihub.com/p/assemblyai) | $200 (STT and TTS) / $50 (STT) in no-card signup credit |
| **A bigger one-time credit** | [Deepgram](https://freellmapihub.com/p/deepgram) ($200, speech) or [Amazon Bedrock](https://freellmapihub.com/p/amazon-bedrock) ($100 in AWS-wide credit at sign-up and up to $100 more for activities, 6 months, LLMs) | Large one-time credits. Deepgram needs no card; AWS asks most new customers for none, but may want one to verify identity |
| **Something safe to ship commercially** | [Infomaniak AI Services](https://freellmapihub.com/p/infomaniak) or [Sarvam AI](https://freellmapihub.com/p/sarvam-ai) | Don't restrict the free tier to personal/eval use, the way Cohere and NVIDIA do |

Starting points, not guarantees — read the full profile before you build on it.

> [!WARNING]
> Independent, community-maintained dataset — **not affiliated with, endorsed by, or sponsored by any provider below.** Free-tier terms change without notice. Always confirm against the provider's own docs (linked in every row) before you rely on anything here. Entries marked ⚠️ are sourced from community tracking and not yet independently re-confirmed — treat them as indicative.

## Contents

- [The best free LLM APIs](#the-best-free-llm-apis) — the top picks by score
- [Browse by need](#browse-by-need) — collections and guides by constraint
- [What's covered](#whats-covered) — the categories, by the numbers
- [Notably NOT free](#notably-not-free) — so this dataset doesn't waste your time
- [How verification works](#how-verification-works) — why you can trust a row, and its limits
- [How this project is maintained](#how-this-project-is-maintained) — agents under the direction of the maintainers
- [Use the data](#use-the-data) — dataset, JSON API, badge, widget
- [Contributing](#contributing) · [Project docs](#project-docs) · [Where things live](#where-things-live)

---

## The best free LLM APIs

Our top 10 by score — computed from the [<!-- FIG:verified -->95<!-- /FIG --> verified providers](data/providers.json) by `npm run repo-docs` each time the data on `main` changes, never hand-ordered and never padded to ten. The three best form the podium. Money adds nothing to the score. Every row links to its full verified profile: free tier, rate limits and the catch are checked against the provider's own docs. The podium and the method are on the [**/best page ↗**](https://freellmapihub.com/best/) and in [how the score works ↗](https://freellmapihub.com/best/methodology/).

<sub>💳 no card · 📵 no phone · 📱 phone required · 🏢 commercial OK · 🔬 eval only · 🔌 OpenAI-compatible</sub>

<!-- AUTOGEN:best:start -->
| # | Provider | Score | What's free | The catch | Verified |
|---|---|---|---|---|---|
| 1 | **[Google Gemini API (AI Studio)](https://ai.google.dev/gemini-api/docs/rate-limits)**<br><sub>💳 no card · 🏢 commercial OK (conditional) · 🔌 OpenAI-compat</sub> | 73.9<br><sub>4 of 6 inputs</sub> | Free of charge on the Free Tier: Gemini 4 Hydrogen, Gemini Helium, 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite, 3.1 Flash-Lite, 3 Flash Preview, 2.5 Flash-Lite, Live 1, Transcribe 1, embeddings, Flash TTS models and Gemma 4; 2.5 Pro and 2.5 Flash are deprecated and API access to the 2.5 models is limited to existing users | Free-tier prompts/outputs may be used by Google to improve its products outside the UK/CH/EEA/EU. Since the 2026-03-23 terms, only Paid Services may serve API clients to end users in the EEA/CH/UK. [More ↗](https://freellmapihub.com/p/google-gemini) | ✅ 25 Nov 2026 |
| 2 | **[ModelScope (API-Inference)](https://www.modelscope.cn/docs/model-service/API-Inference/intro)**<br><sub>📱 phone · 🔬 eval only · 🔌 OpenAI-compat</sub> | 44.9<br><sub>4 of 6 inputs</sub> | Free API-Inference calls paid with daily 'Magicubes': 200/day for signing in + 50/day after linking an Alibaba Cloud account (do not roll over); calls cost ~0.5 / 1 / 2 Magicubes for lightweight / standard / flagship models | Alibaba's model hub — a different product from Alibaba Model Studio. Requires a ModelScope account bound to an Alibaba Cloud account with real-name (ID) verification — a practical barrier for non-China users. [More ↗](https://freellmapihub.com/p/modelscope) | ✅ 24 Dec 2026 |
| 3 | **[SambaNova Cloud](https://cloud.sambanova.ai/plans)**<br><sub>🔬 eval only · 🔌 OpenAI-compat</sub> | 44.3<br><sub>4 of 6 inputs</sub> | Rate-limited free tier (applies when no payment method is linked) across the models listed in the Free Tier table | Free Tier applies when no payment method is linked to the account. [More ↗](https://freellmapihub.com/p/sambanova) | ✅ 24 Dec 2026 |
| 4 | **[Cohere](https://docs.cohere.com/docs/rate-limits)**<br><sub>💳 no card · 🔬 eval only · 🔌 OpenAI-compat</sub> | 43.5<br><sub>5 of 6 inputs</sub> | Trial API keys covering chat (text and image input), embed, rerank, audio transcription and document parsing (Parse) | Free trial key; the pricing page says trial keys "are not permitted to be used for production or commercial purposes", and production use requires upgrading to a production key. [More ↗](https://freellmapihub.com/p/cohere) | ✅ 23 Dec 2026 |
| 5 | **[Experiential Labs](https://www.experientiallabs.ai/pricing)**<br><sub>💳 card required · 🏢 commercial OK · 🔌 OpenAI-compat</sub> | 42.6<br><sub>4 of 6 inputs</sub> | Free plan: 1M input plus output tokens a day shared across GPT-6 Luna, DeepSeek V4.1 Flash and the Clef decision endpoint, at no per-token charge, after a $1 card verification that is refunded | US gateway (Experiential Labs, Y Combinator-backed) with one OpenAI-compatible key for about 1,000 models; models outside the free core set bill per token from credits, and the Free plan includes no credits. [More ↗](https://freellmapihub.com/p/experiential-labs) | ✅ 1 Dec 2026 |
| 6 | **[IBM watsonx.ai (Lite plan)](https://www.ibm.com/docs/en/watsonx/saas?topic=cloud-watsonxai-runtime-plans)**<br><sub>💳 card required · 🔌 OpenAI-compat</sub> | 37.1<br><sub>4 of 6 inputs</sub> | Lite plan: 300,000 tokens/month for foundation model inference, 20 CUH/month for ML tooling, 100 pages/month of document text extraction | Lite plan does not support custom foundation models, and its deployments go idle after 1 day. [More ↗](https://freellmapihub.com/p/ibm-watsonx) | ✅ 1 Dec 2026 |
| 7 | **[Aion Labs](https://www.aionlabs.ai/docs/rate-limits/)**<br><sub>💳 card required · 🏢 commercial OK · 🔌 OpenAI-compat</sub> | 32.4<br><sub>4 of 6 inputs</sub> | Free tier with a daily allowance usable on the API: 20,000 tokens a day; API keys activate after verifying a payment card that is never charged | EU provider (Deep Forge sp. z o.o., Warsaw). Free-tier API keys return 403 until a payment card is verified through Stripe on the Billing page; the card is never charged and one card can activate one free account. [More ↗](https://freellmapihub.com/p/aion-labs) | ✅ 24 Dec 2026 |
<!-- AUTOGEN:best:end -->

That's the shortlist. The full dataset — all <!-- FIG:providers -->99<!-- /FIG --> providers, every ongoing tier and one-time credit, filterable and machine-readable — lives in [**data/providers.json**](data/providers.json) and the [interactive explorer ↗](https://freellmapihub.com/).

## Browse by need

Focused, always-current collections — each is generated from the dataset and has a live web page too.

<!-- AUTOGEN:collections:start -->
- **[Free LLM APIs with no credit card](collections/no-credit-card.md)** (41) — start without a payment method · [live page ↗](https://freellmapihub.com/collections/no-credit-card)
- **[Free LLM APIs with no phone verification](collections/no-phone.md)** (5) — no SMS/phone verification · [live page ↗](https://freellmapihub.com/collections/no-phone)
- **[Free AI APIs with no account needed](collections/anonymous-access.md)** (8) — call the API with no account at all · [live page ↗](https://freellmapihub.com/collections/anonymous-access)
- **[Free LLM APIs for commercial use](collections/commercial-use.md)** (15) — safe to ship, not eval-only · [live page ↗](https://freellmapihub.com/collections/commercial-use)
- **[OpenAI-compatible free LLM APIs](collections/openai-compatible.md)** (58) — drop-in OpenAI SDK swap · [live page ↗](https://freellmapihub.com/collections/openai-compatible)
- **[Permanently free LLM APIs](collections/always-free.md)** (8) — $0 models, no trial clock · [live page ↗](https://freellmapihub.com/collections/always-free)
- **[Free multimodal LLM APIs](collections/multimodal.md)** (69) — vision, audio, embeddings · [live page ↗](https://freellmapihub.com/collections/multimodal)
- **[Free LLM APIs that say they do not train on your prompts](collections/no-training.md)** (42) — says it does not train on your prompts (some only without opt-in) · [live page ↗](https://freellmapihub.com/collections/no-training)
- **[Free LLM APIs whose free tier renews](collections/renewing-free-tier.md)** (42) — free quotas or credits that reset · [live page ↗](https://freellmapihub.com/collections/renewing-free-tier)
- **[Free LLM APIs with a free signup credit](collections/free-signup-credit.md)** (45) — one-time signup credits, not renewing allowances · [live page ↗](https://freellmapihub.com/collections/free-signup-credit)
<!-- AUTOGEN:collections:end -->

**Guides:** [OpenAI alternatives](https://freellmapihub.com/guides/openai-api-alternatives) · [production checklist](https://freellmapihub.com/guides/choose-free-llm-api-for-production) · [no card, no phone](https://freellmapihub.com/guides/free-llm-api-no-credit-card-no-phone) · [no signup?](https://freellmapihub.com/guides/free-llm-api-no-signup) (no phone and no card does **not** mean no account) · [embeddings / RAG](https://freellmapihub.com/guides/free-embeddings-apis) · [OCR and documents](https://freellmapihub.com/guides/free-ocr-document-ai-apis) · [speech](https://freellmapihub.com/guides/free-speech-to-text-apis) · [image generation](https://freellmapihub.com/guides/free-image-generation-apis) · [all guides and collections ↗](https://freellmapihub.com/guides-and-collections/). Video generation is not a tracked modality; image or vision support does not mean video-generation access.

Every provider also has its own page with the full details and a copy-ready quickstart — e.g. [Groq](https://freellmapihub.com/p/groq), [Deepgram](https://freellmapihub.com/p/deepgram), [Jina AI](https://freellmapihub.com/p/jina-ai).

## What's covered

Primarily **free LLM (text) APIs** — plus the adjacent model APIs a builder reaches for next: **image generation, speech (STT/TTS), embeddings, rerank and OCR**. Every category is held to the same verification bar. Breakdown is generated from the data:

<!-- AUTOGEN:coverage:start -->
| Category | Providers | Examples |
|---|---|---|
| **Text / LLM** | 68 | Google Gemini API, Groq, OpenRouter |
| **Speech (STT / TTS)** | 36 | Google Gemini API, Groq, Cloudflare Workers AI |
| **Embeddings** | 21 | Google Gemini API, Cloudflare Workers AI, Cohere |
| **Vision** | 18 | Google Gemini API, OpenRouter, Cohere |
| **Image generation** | 16 | Cloudflare Workers AI, HuggingFace, OVHcloud AI Endpoints |
| **OCR / documents** | 13 | Cohere, OCR.space, LlamaParse |
| **Rerank** | 9 | Cohere, Jina AI, Mixedbread |
<!-- AUTOGEN:coverage:end -->

Filter any category live in the [interactive explorer](https://freellmapihub.com/).

## Notably NOT free

<!-- AUTOGEN:not-free:start -->
Worth saying plainly: these are the APIs people most often expect to be free. Each line says what the provider's own page says and the day it was read (UTC). The [Not free page](https://freellmapihub.com/not-free/) adds the provider's own words and the closest free alternatives in the dataset; the quotes are also in [docs/sources.md](docs/sources.md#checked-with-what-each-page-says).

**No ongoing free API tier.** API use is paid in advance with credits and stops when they run out. Their "Free" or "Tier 0" rows are rate-limit tiers, not free usage, and any recurring API credits are promotional or come with paid plans.

- **OpenAI** — prepaid billing; the "Free" row is a rate-limit tier (checked 20 Nov 2026 · [Prepaid API billing](https://help.openai.com/en/articles/8264644-what-is-prepaid-billing) · [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits))
- **Anthropic** — credits are bought before use; the Free plan is chat, not API (checked 20 Nov 2026 · [How to pay for Claude API usage](https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-claude-api-usage))
- **xAI** — "Tier 0 / $0" is a rate-limit tier; prepaid credits only (checked 20 Nov 2026 · [Billing](https://docs.x.ai/console/billing) · [Consumption and rate limits](https://docs.x.ai/docs/key-information/consumption-and-rate-limits))

**A card or prepayment before any API use.** Providers people *assume* are free, but which currently require a card or prepayment before any API use, per their own docs. Some have handed out small one-time trial credits at various points, but that has changed repeatedly; check each provider's billing page before assuming anything.

- **Together AI** — no free trials; a minimum $5 credit purchase (checked 14 Nov 2026 · [Official free-trial and billing article](https://support.together.ai/articles/1862638756-changes-to-free-tier-and-billing-july-2025))
- **DeepInfra** — a card or prepayment before use (checked 14 Nov 2026 · [Official pricing page](https://deepinfra.com/pricing))
- **Perplexity's API** — a card or prepayment before any API use, apart from a sign-up credit some new accounts get (checked 8 Dec 2026 · [Projects & Billing](https://docs.perplexity.ai/docs/getting-started/projects))
- **Replicate** — a card or prepayment before any API use (checked 25 Nov 2026 · [Prepaid credit](https://replicate.com/docs/topics/billing/prepaid-credit))
- **Featherless AI** — a card or prepayment before any API use (checked 26 Nov 2026 · [Billing & Payment Methods](https://featherless.ai/docs/billing))
- **MartLLM** — pay-as-you-go from $5 of credit; no sign-up or first-key credit (checked 25 Dec 2026 · [Pricing page](https://martllm.com/llm-api-pricing))

**Retired or removed after re-verification.** Listed here before, removed (or moved) when a re-check of the provider's own pages no longer supported free access.

- **Mistral** — Free mode no longer includes API access; API keys require billing activation and pay-as-you-go (checked 5 Dec 2026 · [Usage limits](https://docs.mistral.ai/admin/billing-usage/usage-limits))
- **Novita AI** — no published free credit or free tier for the Model API; every LLM is priced above $0 (checked 29 Nov 2026 · [Sandbox pricing](https://docs.novita.ai/guides/sandbox-pricing) · [Pricing](https://novita.ai/pricing))
- **GitHub Models** — fully retired by GitHub on 2026-07-30 — playground, catalog and inference API shut down for all customers (checked 26 Nov 2026 · [GitHub Models is now retired](https://github.blog/changelog/2026-07-30-github-models-is-now-retired/))
- **Cerebras** — now listed as a trial credit: the ongoing free tier became a payment-method-gated $5/30-day trial (checked 24 Nov 2026 · [Rate limits](https://inference-docs.cerebras.ai/support/rate-limits))
- **Arli AI** — paid plans only (checked 2026-11-19/20)
- **Nebius** — no published trial credit (checked 2026-11-19/20)
- **Hume** — no published pricing (checked 2026-11-19/20)
- **Clarifai** — its documentation domain no longer resolves; removed 2026-11-20 after being unverified (checked 20 Nov 2026)
- **Ollama Cloud** — no official page states the free terms; its public model catalogue does not mark a free subset; removed 2026-11-20 after being unverified (checked 20 Nov 2026)
- **Inference.net** — the free tier is gateway/observability only, not free model tokens (date not stated)
- **Hyperbolic** — not included pending a complete inclusion review; the current public-access check supersedes the earlier deposit finding (checked 14 Nov 2026 · [Inference overview — Who can use inference](https://hyperbolic.ai/docs/inference/overview))

For genuinely free access to strong models, your best bets here are **Gemini** (frontier-class) and the free open-weight models on **Groq, OpenRouter, Cloudflare and Z.ai** (SiliconFlow's free models are on its China platform and need real-name verification).
<!-- AUTOGEN:not-free:end -->

## How verification works

Most "free LLM API" lists are a snapshot someone took once and never touched again. Rate limits get cut, docs URLs move, "free forever" quietly becomes "free for 30 days" — and the list keeps recommending it for another year. This one is a maintained open dataset, built to surface drift instead of hiding it. Full details in **[docs/methodology.md](docs/methodology.md)**; the short version:

1. **Every verified entry carries a `last_verified` date** and a link to the provider's *own* docs. No date + primary source → it ships as ⚠️ unverified, not as fact.
2. **A local re-verification pass** ([docs/update-playbook.md](docs/update-playbook.md)) re-checks each provider's own docs on a rolling basis — a dead or changed source is an early warning that a provider changed something.
3. **The freshness badge is computed from the data,** not written by hand: it is graded on the **oldest** verification in the list, straight from [`providers.json`](data/providers.json). Green while every verified entry is at most 60 days old and at least 70% of rows are verified (see the [freshness rules](docs/freshness-sla.md)), amber once any entry is due for re-verification, red once any entry breaches the 90-day SLA. One forgotten row is enough to move it on rebuild. The badge reads `badge-freshness.json` from the site, which every deploy rebuilds (at least daily); it is not committed, so it never waits for a pull request.
4. **The dataset is schema-validated in CI.** A verified entry that's missing its date or source link fails the build — the honesty rule is enforced by machine, not by good intentions. The marked README sections, the badge and the site are generated from the data and checked for drift ([input map](docs/architecture.md)).
5. **Reporting a stale entry takes under a minute** via a [structured form](../../issues/new?template=inaccuracy.yml) that asks for the provider, what changed and a source link.

What "verified" covers and where its limits are: [docs/methodology.md](docs/methodology.md) · what earns a spot in the dataset: [docs/inclusion-criteria.md](docs/inclusion-criteria.md).

## How this project is maintained

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/pacocartones/free-llm-api-hub/badge)](https://scorecard.dev/viewer/?uri=github.com/pacocartones/free-llm-api-hub)
[![Dataset: JSON](https://img.shields.io/badge/dataset-JSON%20%2B%20schema-7A2E8C.svg)](data/providers.json)

The maintainers are listed in [MAINTAINERS.md](MAINTAINERS.md). AI agents assist, under the direction of the maintainers, with repository checks, human-authored data updates and code. Re-verification is done by a maintainer or, at the owner's request, with AI assistance: official pages are read by isolated read-only fetchers that return verbatim quotes, and the pull request has to say which method was used ([playbook](docs/update-playbook.md)). Changes still go through pull requests, checked and reviewed as [AI_POLICY.md](AI_POLICY.md) says, and every data change carries a link to the provider's own page and the date it was checked. Maintainer commits carry no AI signature or trailer; this section is where we say it. Contributors may add an `Assisted-by:` line, see [AI_POLICY.md](AI_POLICY.md#say-when-you-used-ai).

## Use the data

This is meant to be consumed by machines as much as by humans.

- **[`data/providers.json`](data/providers.json)** — canonical dataset, validated against [`data/schema.json`](data/schema.json). Every field explained in [docs/comparison-dimensions.md](docs/comparison-dimensions.md).
- **Static JSON API** — [the public JSON dataset](https://freellmapihub.com/providers.json) and the versioned [JSON API](https://freellmapihub.com/api/) are generated from the canonical dataset for programmatic use.

```bash
# Every ongoing free tier that needs neither a card nor a phone number:
curl -s https://raw.githubusercontent.com/pacocartones/free-llm-api-hub/main/data/providers.json \
  | jq -r '.providers[]
      | select(.category=="ongoing" and .card_required==false and .phone_required==false)
      | .name'
```

**Pin a snapshot for reproducible builds.** `main` moves; depend on an immutable tag instead:

```bash
curl -s https://raw.githubusercontent.com/pacocartones/free-llm-api-hub/v2.17.0/data/providers.json   # v2.17.0 was the latest on 2026-12-22; see Releases
```

Tags track the dataset `version` in [`data/providers.json`](data/providers.json) (see [CHANGELOG.md](CHANGELOG.md)) — pin `vX.Y.Z` and bump deliberately; the [latest release](https://github.com/pacocartones/free-llm-api-hub/releases/latest) names the newest dataset tag. The [live JSON API](https://freellmapihub.com/api/v1/providers.json) always serves the latest `main`.

**Vouch for the data from your own README** — embed the live freshness badge:

```markdown
[![Free LLM API Hub](https://img.shields.io/endpoint?url=https://freellmapihub.com/badge-freshness.json)](https://github.com/pacocartones/free-llm-api-hub)
```

It renders the age of the oldest verified entry as of the site's last deploy (every deploy rebuilds `badge-freshness.json`, at least daily; it is not committed). It does not recompute with each view; use the live explorer for freshness calculated in the browser.

Prefer a generator? [Use the data](https://freellmapihub.com/embed/) builds a badge for any provider — including the "verified" badge — and the citation for you.

**Embed a live widget** on any site — a compact, always-current list of the top verified free APIs:

```html
<div id="flh-widget" data-count="6" data-modality="text"></div>
<script src="https://freellmapihub.com/widget.js" async></script>
```

Self-contained (inline styles, no CSS conflicts). All attributes are optional: `data-count` (1-20, default 6), `data-modality` (`text`, `audio`, `embeddings`, `image`, `vision`, `ocr`, `rerank`), `data-category` (`ongoing` or `trial`; default both), `data-sort` (an explorer sort key - `recommended` (default), `name`, `category`, `free_tier`, `notes`, `verified`).

Prefer a generator? [Use the data](https://freellmapihub.com/embed/) builds this widget snippet for you.

**Follow changes** — [updates page](https://freellmapihub.com/updates) or the [RSS feed](https://freellmapihub.com/feed.xml).

## Contributing

[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-2F6B1F.svg)](CONTRIBUTING.md)
[![Good first issues](https://img.shields.io/badge/contribute-good%20first%20issues-9C4A00.svg)](https://github.com/pacocartones/free-llm-api-hub/contribute)

Found an outdated limit, a dead link, or a provider that belongs here? You'll keep this useful for everyone.

- **Your first PR:** [choose a task, coordinate and run its checks](CONTRIBUTING.md#your-first-contribution-step-by-step).
- **Fastest report:** the [structured issue form](../../issues/new?template=inaccuracy.yml) — provider, what changed, a source link.
- **Social Winter of Code 2027:** read the [participant guide](docs/swoc-2027.md).
- **For a provider-data correction:** edit [`data/providers.json`](data/providers.json), run `npm run build && npm test`, and commit only your source changes (the data and its changelog fragment): the regeneration bot commits the generated files after the merge ([details](CONTRIBUTING.md#for-provider-data-edit-the-source)). Never hand-edit the tables — they're generated.

Full guidelines, including what counts as an acceptable source: **[CONTRIBUTING.md](CONTRIBUTING.md)**.

### Contributors

Everyone whose work was merged here is credited on the **[contributors page](https://freellmapihub.com/contributors/)** (also [CONTRIBUTORS.md](CONTRIBUTORS.md)), generated from the git history: GitHub handle, merged contributions, first contribution and the kinds of work. First-time contributors of the current release cycle are listed first. Your first merged pull request puts you there too.

### AI-assisted contributions are welcome

Use AI tools if they help you — we do too. We ask for good judgement: understand and test what you send, and check every fact at its source. See [AI_POLICY.md](AI_POLICY.md).

### Where to start

1. Pick a [*good first issue*](https://github.com/pacocartones/free-llm-api-hub/contribute). Each one names the files and the check. A `good first issue` of type Data is not claimed; for other issues, comment `/take` before starting (`/release` frees it).
2. Confirm a provider fact from the umbrella issue [**`commercial_ok`**](https://github.com/pacocartones/free-llm-api-hub/issues/8) (read the provider's terms).

For a provider fact, cite the provider's own page and the day you read it (UTC); if you cannot confirm it, leave the data unchanged and tell us what you read. Ready for more? Follow the [path from good first issue to help wanted](CONTRIBUTING.md#from-good-first-issue-to-help-wanted).

## Project docs

| Doc | What it covers |
|---|---|
| [Tutorial: add your first provider](docs/tutorial-first-provider.md) | Follow along end to end — check, add, validate, regenerate, merge a real entry |
| [Methodology](docs/methodology.md) | How each entry is verified; what "verified" does and doesn't mean |
| [Update playbook](docs/update-playbook.md) | The weekly routine that keeps the badge green |
| [Freshness SLA](docs/freshness-sla.md) | The 90-day re-verification promise behind the badge |
| [Inclusion criteria](docs/inclusion-criteria.md) | What earns a spot — and what gets rejected |
| [Comparison dimensions](docs/comparison-dimensions.md) | Every field and flag in the dataset, defined |
| [Provider schema reference](docs/schema.md) | Every field, generated from the JSON Schema |
| [Static JSON API](docs/api.md) | Stability and versioning guarantees for `/api/v1/` |
| [Self-hosting on free compute](docs/self-hosting-on-free-compute.md) | Adjacent: free GPU/compute when no hosted API fits |
| [Credit programs (apply to get)](docs/credit-programs.md) | Adjacent: startup & student/research credit programs |
| [Roadmap](docs/roadmap.md) | Where this is going next |
| [AI policy](AI_POLICY.md) | AI-assisted contributions are welcome; what we ask in return |
| [Changelog](CHANGELOG.md) | What changed, when |
| [Governance](GOVERNANCE.md) | How decisions get made |
| [Security](SECURITY.md) · [Code of Conduct](https://github.com/pacocartones/.github/blob/main/CODE_OF_CONDUCT.md) | Reporting & community norms |
| [Trademarks](TRADEMARKS.md) | The project's name and logo, and what you can do with them |

## Where things live

| What | Where | Open? |
|---|---|---|
| Dataset (`data/providers.json`, schema, history) | This repository | Yes, MIT |
| JSON API files (`/api/v1/*.json`, CSV, feeds, badges) | Built from this repository, served at [freellmapihub.com/api/](https://freellmapihub.com/api/) | Yes, MIT; same URLs as before |
| MCP server ([`free-llm-api-hub-mcp`](packages/mcp/README.md)) | This repository (`packages/mcp/`), published to npm | Yes, MIT |
| Methodology, sources, contributing | This repository (`docs/`, `CONTRIBUTING.md`) | Yes |
| The website (pages, design, search) | [freellmapihub.com](https://freellmapihub.com/), built from this repository's data in a separate private repository | No |

Corrections and new providers still come here: open an issue or a pull request against `data/`. The website picks up every merged change on its next build.

## License

[MIT](LICENSE): the dataset, the JSON API files, the MCP server and the tooling in this
repository are free to reuse, fork and adapt, including for commercial use. A link back is
appreciated but not required. The freellmapihub.com website is built from this data in a
separate, private repository; its design, name and logo are not covered by this license
(see [TRADEMARKS.md](TRADEMARKS.md)).

**Third-party data.** The `model_tier_source` fields (the LMArena rating, interval, votes and snapshot behind each `model_tier`) come from the LMArena [Arena Leaderboard Dataset](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). If you redistribute those fields, keep the attribution: *Model quality data: LMArena Arena Leaderboard Dataset (CC BY 4.0)*. This project maps Arena rows to providers' free models and derives the 0–4 tiers from the ratings ([methodology](docs/methodology.md#model-tier)).

