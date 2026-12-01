# Project documentation

How **Free LLM API Hub** works — how entries are verified, what earns a spot, and how the whole thing stays current. The dataset ([`data/providers.json`](../data/providers.json)) is the single source of truth; the README's marked data sections, badge and provider pages are generated from it. Companion datasets and authored build inputs are mapped in [Architecture](architecture.md).

## Start here

| Doc | What it covers |
|---|---|
| [Tutorial: add your first provider](tutorial-first-provider.md) | Follow along end to end — check, add, validate, regenerate, merge a real entry |
| [Methodology](methodology.md) | How each entry is verified — what "verified" means, and where its limits are |
| [Inclusion criteria](inclusion-criteria.md) | What earns a spot, and what gets rejected |
| [Comparison dimensions](comparison-dimensions.md) | Every field and flag in the dataset, defined |

## The site, page by page

| Page | What it is | Built from |
|---|---|---|
| [Explorer](https://freellmapihub.com/) | Filter and compare providers by modality, category and verified constraints. | The [home template](../site/index.html), [shared row renderer](../scripts/lib/rows.mjs) and [build script](../scripts/build.mjs) use the [provider dataset](../data/providers.json). |
| [Find my free API](https://freellmapihub.com/find/) | Answer six questions for a ranked shortlist, with unconfirmed matches shown separately. | The [wizard page](../scripts/lib/find-page.mjs) and [matching rules](../scripts/lib/find.mjs) use the [provider dataset](../data/providers.json). |
| [Guides and collections](https://freellmapihub.com/guides-and-collections/) | Browse guides by need and collections such as no card, no phone and commercial use. | The [build script](../scripts/build.mjs) uses the [provider dataset](../data/providers.json). |
| [OpenAI alternatives](https://freellmapihub.com/guides/openai-api-alternatives), [production checklist](https://freellmapihub.com/guides/choose-free-llm-api-for-production), [no card and no phone](https://freellmapihub.com/guides/free-llm-api-no-credit-card-no-phone) | Choose a compatible replacement, verify a free tier before deploying, or filter by sign-up requirements. | The [long-form guide generator](../scripts/lib/long-guides.mjs) reads the [provider](../data/providers.json) and [not-free](../data/not-free.json) datasets. |
| [Embeddings](https://freellmapihub.com/guides/free-embeddings-apis), [speech to text](https://freellmapihub.com/guides/free-speech-to-text-apis), [OCR](https://freellmapihub.com/guides/free-ocr-document-ai-apis), [image generation](https://freellmapihub.com/guides/free-image-generation-apis) | Compare listed options for a specific modality. | The [long-form guide generator](../scripts/lib/long-guides.mjs) uses the [provider](../data/providers.json) and [not-free](../data/not-free.json) datasets. |
| [Coding](https://freellmapihub.com/guides/free-llm-api-for-coding), [RAG](https://freellmapihub.com/guides/free-api-for-rag), [agents](https://freellmapihub.com/guides/free-llm-api-for-ai-agents), [chatbots](https://freellmapihub.com/guides/free-chatbot-api), [students](https://freellmapihub.com/guides/free-ai-api-for-students) | Find options for a particular project or audience. | The [long-form guide generator](../scripts/lib/long-guides.mjs) uses the [provider dataset](../data/providers.json), plus [bring-your-own-key coding tools](../data/coding-tools-own-key.json) for coding and [credit programs](../data/programs.json) for students. |
| [Highest free limits](https://freellmapihub.com/guides/free-llm-api-highest-limits), [strongest models](https://freellmapihub.com/guides/strongest-free-llm-api), [open model families](https://freellmapihub.com/guides/free-open-source-llm-api) | Browse by published limits, model rankings or open model family. | The [long-form guide generator](../scripts/lib/long-guides.mjs) uses the [provider dataset](../data/providers.json) and [model-family rules](../scripts/lib/model-families.mjs). |
| [Use the data](https://freellmapihub.com/embed/) | Get embeddable widgets, badges, downloadable data and citations. | The [embed page](../scripts/lib/embed-page.mjs) uses the [provider dataset](../data/providers.json) and [citation metadata](../CITATION.cff). |
| [Notably not free](https://freellmapihub.com/not-free/) | Check products commonly mistaken for free APIs and find ongoing alternatives. | The [not-free page](../scripts/lib/not-free.mjs) uses the [not-free dataset](../data/not-free.json) and [provider dataset](../data/providers.json). |
| [Static JSON API](https://freellmapihub.com/api/) | Find the files and client configurations published under `/api/v1/`. | The [build script](../scripts/build.mjs) and [API exporter](../scripts/lib/api-v1.mjs) use the [provider dataset](../data/providers.json), [programs](../data/programs.json) and the mined history. |
| [Dataset quality](https://freellmapihub.com/quality/) | Inspect verification coverage and the fields still missing evidence. | The [quality report](../scripts/lib/quality.mjs) summarizes the [provider dataset](../data/providers.json). |
| [Changes](https://freellmapihub.com/changes/) | See which provider fields changed, grouped by week, and find monthly reports. | The [changes builder](../scripts/lib/changes.mjs) reads [history](../scripts/lib/history.mjs) mined from revisions of the [provider dataset](../data/providers.json). |
| [Provider page](https://freellmapihub.com/p/huggingface) | See one provider's limits, evidence, quickstart and change history. Replace `huggingface` with another provider slug. | The [build script](../scripts/build.mjs) reads the matching record from the [provider dataset](../data/providers.json) and includes its mined history. |

## Maintaining the dataset

| Doc | What it covers |
|---|---|
| [Update playbook](update-playbook.md) | The weekly routine that keeps the freshness badge green |
| [Freshness SLA](freshness-sla.md) | The 90-day re-verification system: buckets, badge, worklist, reverify batch, verified column |
| [Quoted passages](quotes.md) | Evidence register, quote updates and offline versus live checks |
| [Architecture](architecture.md) | The data-first pipeline: what each script does, the data model, the two-places rule |
| [Regeneration bot](regeneration-bot.md) | The post-merge rebuild of derived files (off, then shadow mode, then direct push) and its pull-request preview |
| [Merge manager](maintenance/merge-train.md) | Merge trains in GitHub Actions: approved pull requests are merged after the checks pass on main + all of them |
| [Provider schema reference](schema.md) | Generated field types, nullability and required keys of `data/schema.json` |
| [Static JSON API: stability and versioning](api.md) | What `/api/v1/` guarantees, how `version` relates to the path, and pinning a snapshot by tag |
| [Building on API v1: a guide for integrators](integrators.md) | For routers and gateways: the four files to use, what `null`, the flags and freshness mean, attribution (requested), stability, runnable examples |
| [Discovery sources & competitive map](sources.md) | Where new providers are found, which lists to trust, and how we differ from rivals |
| [Live testing](live-testing.md) | Probing each free tier with a real key — `last_probed`, and the Infisical setup |
| [Roadmap](roadmap.md) | Where the project is going next |
| [Backlog](backlog.md) | The living, actionable to-do checklist |
| [Preparing dataset releases](release-preparation.md) | Stable local preparation procedure for dataset tags, GitHub Releases and snapshot assets |
| [MCP product boundaries and release checklist](mcp-productization.md) | Product limits and pre-release checks for public distribution of the MCP server |
| [MCP release setup](mcp-release.md) | Maintainer procedure for external setup and release of the MCP package |
| [Screenshots](screenshots.md) | Regenerating the gallery and pull-request screenshots on demand, with live numbers |

## Adjacent references

| Doc | What it covers |
|---|---|
| [Self-hosting on free compute](self-hosting-on-free-compute.md) | Free GPU/compute for running your own model when no hosted API fits |
| [Credit programs (apply to get)](credit-programs.md) | Startup and student/research credit programs — the "free" you apply for |

## Research notes

| Doc | What it covers |
|---|---|
| [Router data contracts: evidence (2026-12)](research/router-contracts-2026-12.md) | Verbatim provider sentences for the proposed v2.17 fields `applies_per`, `reset`, `auth` and `key_sharing_forbidden` |
| [N1: `field_checks` for `data_policy` and `free_limits` (2026-12)](research/n1-field-checks-2026-12.md) | Design for v2.17: recording why a missing `data_policy` or `free_limits` is missing (shape, validator rules, backfill plan, public impact) |

## Project & community

[Release runbook](../RELEASING.md) · [Contributing](../CONTRIBUTING.md) · [Governance](../GOVERNANCE.md) · [Security](../SECURITY.md) · [Code of Conduct](../CODE_OF_CONDUCT.md) · [Changelog](../CHANGELOG.md)

---

Not sure where to start? [Find my free API](https://freellmapihub.com/find/) asks six questions and gives you a shortlist.

← [Back to the main README](../README.md) &nbsp;·&nbsp; [Interactive explorer ↗](https://freellmapihub.com/)
