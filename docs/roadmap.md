# Roadmap

Direction, not dated promises. The north star: stay the **most trustworthy, current and builder-useful reference for free LLM APIs** — without drifting into a generic "AI tools" directory.

## Principles that won't change

- **Builder-first.** Every field earns its place by helping someone choose an API to build on.
- **Trust over coverage.** A smaller, verified, honestly-flagged list beats an exhaustive stale one.
- **Data is the product.** Docs and site stay generated from `data/providers.json`.
- **Narrow scope.** Free *developer* model APIs and directly adjacent ones — not consumer chatbots, not every SaaS with a free plan.

## Now

- Keep the 90-day freshness bar green; re-verify entries as their dates age.
- Backfill `openai_base_url` for the remaining OpenAI-compatible entries (most done).
- `published_speed` records the speed a provider publishes, with its words (#606). Vendor figures are not comparable, so there is no "fastest" collection.

## Done recently

- ✅ Removed three entries whose free API access could not be confirmed (see the changelog). Verification status is tracked per provider in `data/providers.json` and can change as entries are re-checked.
- ✅ Backfilled `openai_compatible`, `modalities`, and `openai_base_url`. To check the current base-URL count, count entries with `openai_base_url` in `data/providers.json`.
- ✅ Shipped editorial [collections](../collections/README.md) generated from the data: no-card, no-phone, commercial-use, OpenAI-compatible, permanently-free, multimodal.
- ✅ Per-provider OpenAI base URLs + a runnable quickstart (curl + OpenAI SDK) on the OpenAI-compatible page.
- ✅ **A static, versioned JSON API** at [/api/v1/](https://freellmapihub.com/api/) — full dataset plus slices by category/constraint/modality, plus `llms.txt`/`llms-full.txt` for agents. No server, no query params.
- ✅ **Stable release tags per dataset version** — `vX.Y.Z` tagged at each schema/dataset version, so downstream consumers can pin a snapshot. To identify the latest tag, run `git tag --list 'v*' --sort=-v:refname` rather than relying on a hard-coded version.
- ✅ **`models_free`** sampled model IDs with an automated live refresh from providers' own `/models` endpoints, a searchable [model index](https://freellmapihub.com/models/), and intent-matched [SEO guides](https://freellmapihub.com/guides-and-collections/).

## Next

The work planned for each version, and what is left of it, is in the [milestones](https://github.com/pacocartones/free-llm-api-hub/milestones). This page keeps the direction.

- **Complete the `models_free` backfill** for the key-gated providers — see the [backlog](backlog.md) for the concrete checklist.

## Additional shipped companions

- ✅ **History / diffs:** provider histories and `/api/v1/history.json`, plus the [weekly changes feed](https://freellmapihub.com/changes/), are generated from Git history.
- ✅ **Sibling scope, kept separate:** [free AI coding tools](https://freellmapihub.com/coding-tools/) are a separate section and API, outside provider counts and ranking. (The [self-hosting on free compute](self-hosting-on-free-compute.md) and [credit programs](credit-programs.md) companion references already follow this pattern: apply-to-get and compute offers are documented adjacent to, but outside, the verified self-serve dataset.)

## Explicitly out of scope

- Becoming a generic directory of consumer "AI tools."
- Affiliate/referral monetization that would compromise neutrality.
- Listing anything we can't cite to a provider's own docs.

Have an idea? Open a [discussion](https://github.com/pacocartones/free-llm-api-hub/discussions) or see [CONTRIBUTING.md](../CONTRIBUTING.md).

---

_[← Docs index](README.md) · [Main README](../README.md)_
