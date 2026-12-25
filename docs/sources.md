# Discovery sources & competitive map

Where new providers are found, and how the field around us looks. Discovery is
part of the routine, not a one-off — this catalog turns "find new free APIs"
into a repeatable pass. Every lead surfaced here is still run through the
[inclusion criteria](inclusion-criteria.md) and cited to the **provider's own
docs** before it enters [`data/providers.json`](../data/providers.json). Lists
never become the source; they only point at one.

_Last mapped: 2026-07-31._

## The one rule for mining lists

Most "free LLM API" lists are contaminated with **unofficial proxies and
resellers** (re-exposing someone else's models without authorization). We never
list those, and we never treat a list as evidence. A source is only a _lead_;
the citation must be the provider's own pricing/rate-limit page. Rate each
source for trust before leaning on it.

## Regular-mining shortlist (top 5)

Run these on the monthly "what's new" scan (see the
[update playbook](update-playbook.md)):

1. **OpenRouter `/api/v1/models`** — unauthenticated JSON with `:free` variants
   that rotate ~weekly. The single best _automatable_ discovery diff.
   **`npm run discover`** ([`scripts/discover.mjs`](../scripts/discover.mjs))
   reports what's new since the last snapshot and which publishers with free
   models we don't yet list as a first-party provider.
2. **`cheahjs/free-llm-api-resources`** — unavailable: GitHub returned HTTP
   404 on 2026-10-16, and no replacement repository was found on the owner's
   GitHub profile. It is no longer a usable discovery source.
3. **freellm.net + its repo (open-free-llm-api/awesome-freellm-apis)** — our
   closest architectural twin (live-probed directory + daily repo). Watch for
   new providers and competitive moves. Note: it is also a backlink funnel for
   a commercial product, so cross-check its claims.
4. **[wotai.co/blog/best-free-llm-apis](https://wotai.co/blog/best-free-llm-apis)**
   — honest, live-probed editorial list. Good
   cross-check on what is _genuinely_ free right now.
5. **Portkey's open-sourced LLM pricing dataset** — a verifiable model/pricing
   catalog to reconcile provider and model coverage against.

Runner-ups worth a slower pass: **mnfst/awesome-free-llm-apis** (permanent-free
only) and the **Generative AI** section of **ripienaar/free-for-dev**.

## Trust classification

- **Trustworthy leads (cite official docs — safe to mine):** OpenRouter
  `/models` JSON, mnfst/awesome-free-llm-apis, freellm.net, wotai.co,
  free-llm.com, Analytics Vidhya's "Free LLM APIs"
  roundup, provider-comparison posts from Portkey / Helicone / Eden AI,
  ripienaar/free-for-dev, and — for the [credit-programs](credit-programs.md)
  companion — cloudcredits.io and the GitHub Student Developer Pack.
- **Unavailable:** `cheahjs/free-llm-api-resources` — GitHub returned HTTP 404
  on 2026-10-16, and no replacement repository was found on the owner's GitHub
  profile.
- **Proxy-heavy — never list their methods as offerings:**
  zukixa/cool-ai-stuff, xtekky/gpt4free, LiLittleCat/awesome-free-chatgpt,
  TokenMix. Useful only to see _which_ models people wish were free.
- **Drop / correct:** r/FreeLLM (does not exist — "FreeLLM" is only a brand),
  freeaihub.com (dead/spam redirect), Unify (pivoted away from routing),
  awesome-huge-models (archived).

## Competitive landscape (for SEO awareness)

The primary keyword is **"free LLM API"**. Direct competitors on that head term:

| Competitor | Type | Angle | Trust |
|---|---|---|---|
| cheahjs/free-llm-api-resources | GitHub repo (unavailable) | Former incumbent; repository returned HTTP 404 on 2026-10-16 | — |
| freellm.net | Website + repo | Live-probed directory; sells a router/key-vault product | Mixed (has an agenda) |
| freellmapi.co | Website | A self-hosted OpenAI-compatible router ($19/yr), not a hand-verified catalog | Mixed |
| wotai.co | Blog | Live-probed editorial, tiers by real usability | High |
| mnfst/awesome-free-llm-apis | GitHub repo | Permanent-free only, exact-keyword name | High |
| OpenRouter (blog + `/models`) | Aggregator | Ranks for the term; sells routed inference | Mixed (agenda) |

**Our two differentiators — lean on both:**

1. **Evidence.** Every verified entry has a date and a link to the provider's own
   page, and every flag that holds a value carries the provider's own sentence
   ([quotes.md](quotes.md)).
   Live probing is not one yet: the [probe](live-testing.md) exists, but no
   entry has a recorded result. freellm.net, wotai.co and TokenMix claim it.
2. **Neutrality.** No proxy, no affiliate, no router of our own to sell. Every
   other high-traffic source on the term has a commercial routing/reselling
   agenda that shapes what it lists. We cite the provider and stop there.

## Adjacent spaces (kept separate, not head-term rivals)

- **Apply-to-get credits** (startup/student/research) → our
  [credit-programs](credit-programs.md) companion. Leads: cloudcredits.io,
  aicredits.dev, aistudentdiscount.com, studentoffers.co (AI/ML category).
- **Free GPU / self-hosting compute** → the
  [self-hosting](self-hosting-on-free-compute.md) companion. Lead:
  ripienaar/free-for-dev.

## Checked, with what each page says

Well-known providers checked for free API access or trial credit, with the quoted statement from each provider's own public documentation, the source URL, and the UTC date read.

| Provider | What the page says | Quoted sentence from provider docs | Source URL | Checked (UTC) |
|---|---|---|---|---|
| Together AI | Corrects the 2026-10-17 rate-limits-only check: the official billing article explicitly says there are no free trials and platform access requires a minimum $5 credit purchase. Rate limits do not establish whether access is free. | "Together AI does not currently offer free trials." "Access to the Together platform requires a minimum $5 credit purchase." | [Official free-trial and billing article](https://support.together.ai/articles/1862638756-changes-to-free-tier-and-billing-july-2025) | 2026-11-14 |
| MartLLM | Not free to start: the pricing page sells pay-as-you-go credit from $5, and the site's public offer endpoint answers 0 for both the sign-up and the first-key credit. A free API key is not free usage. | "Free account and API key, pay-as-you-go from $5 of credit. No monthly fee." | [Pricing page](https://martllm.com/llm-api-pricing) | 2026-12-25 |
| Hyperbolic | Updates the 2026-10-17 check of GPU cloud docs: personal Free Tier accounts can use inference after phone verification, which adds $1 credit; requests require a balance above zero. The page does not state a recurring allowance or label this credit a promotion. | "Personal accounts on the Free Tier can use inference after you verify a phone number. Verifying also adds a $1 credit." "Your balance must be above zero." | [Inference overview — Who can use inference](https://hyperbolic.ai/docs/inference/overview) | 2026-11-14 |
| Featherless AI | Paid before use: Chat is a flat monthly subscription, and the Pay-As-You-Go plan draws on a prepaid credit balance topped up from $5; at zero, API calls are blocked. The page states no free tier or trial credit. | "Chat is a flat $25/month subscription." "Pay-As-You-Go Plan is a prepaid credit balance: the plan itself is $0 per month, and you top up from $5 whenever you need more credits." "At zero or below, API calls are blocked until more credits are available." | [Billing & Payment Methods](https://featherless.ai/docs/billing) | 2026-11-26 |
| DeepSeek | Differs from the 2026-10-17 finding that harness search/fetch calls were free: the current page charges $0.75 per 1,000 searches and $0.75 per 1,000 web fetches, for direct API calls and model tools alike. Model usage is billed per token; fees are deducted from topped-up or granted balance. This comparison records a changed finding, not the date the pricing changed. | "Search (text, image) and web fetch are billed per use, whether you call the Search and Fetch APIs directly or the model uses them through tools such as the web tools." Pricing table: "Search (text, image)" / "Per 1,000 searches" / "$0.75"; "Web fetch" / "Per 1,000 fetches" / "$0.75". "The corresponding fees will be directly deducted from your topped-up balance or granted balance, with a preference for using the granted balance first when both balances are available." | [Models & Pricing — Web Search & Fetch Pricing; Deduction Rules](https://api-docs.deepseek.com/quick_start/pricing) | 2026-11-14 |
| DeepInfra | A card or prepayment is required before service use. A separate free tier or trial credit is not established by this page. | "You have to add a card or pre-pay or you won't be able to use our services." | [Official pricing page](https://deepinfra.com/pricing) | 2026-11-14 |
| GitHub Models | Fully retired by GitHub on 2026-07-30, for every customer: the playground, the model catalog, the inference API and BYOK. There is no free tier left to list. | "As of July 30, 2026, GitHub Models is now retired." "The playground, model catalog, inference API, and bring your own key (BYOK) are no longer available to any customer, including existing customers with active usage." | [GitHub Models is now retired (GitHub Changelog)](https://github.blog/changelog/2026-07-30-github-models-is-now-retired/) | 2026-11-26 |
| OpenAI | No ongoing free API tier is established. New API accounts pay in advance; requests fail once credits run out. The rate-limits guide's "Free" row is a usage tier (allowed geography, $100/month limit), not a statement that usage is free. Promotional credits exist, including for eligible ChatGPT subscriptions, but no recurring free allowance is published. | "New API accounts use prepaid billing." "Prepaid billing lets you purchase credits before using the API." "When a prepaid account runs out of credits, API requests begin returning a billing error." | [Prepaid API billing](https://help.openai.com/en/articles/8264644-what-is-prepaid-billing) · [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits) | 2026-11-20 |
| Anthropic | No ongoing free API tier. Credits are bought before use; recurring monthly API credits come only with the paid Max, Ultra and Team plans. The consumer Free plan is chat, not API. | "Buy credits before you use the API, and they're applied to your usage according to our current pricing." "If you run out of credits, you can no longer call the API or use the playground until you add more." | [How to pay for Claude API usage](https://support.claude.com/en/articles/8977456-how-do-i-pay-for-my-claude-api-usage) | 2026-11-20 |
| xAI | No ongoing free API tier. "Tier 0 / $0" is a rate-limit tier based on cumulative spend, not a usage allowance; by default only prepaid credits are used. | "Your API requests will be automatically rejected once your prepaid credits are depleted." | [Billing](https://docs.x.ai/console/billing) · [Consumption and rate limits](https://docs.x.ai/docs/key-information/consumption-and-rate-limits) | 2026-11-20 |
| Kimi (Moonshot AI) | Not free to start: the API needs a $1 minimum recharge. The $5 voucher is conditional on paying: it arrives only once cumulative recharges reach $5, and vouchers do not count towards that total. | "To prevent abuse, a minimum recharge of $1 is required to start using the API; when your cumulative recharge reaches $5, you receive a $5 voucher." "Vouchers do not count towards the cumulative recharge total." | [Recharge and rate limiting](https://platform.kimi.ai/docs/pricing/limits) | 2026-11-20 |
| Replicate | Credit is bought before use: usage is deducted from a prepaid balance, and buying credit needs a payment method. The billing page also says select models can be run for free for a while before billing has to be set up; that is not a stated allowance. | "To use Replicate, you must first purchase credit upfront." | [Prepaid credit](https://replicate.com/docs/topics/billing/prepaid-credit) | 2026-11-25 |
| Mistral | Free mode includes a monthly allowance for trying Vibe and Studio, but no API usage. API keys can be created in Free mode, but model requests made with them, such as chat completions, fail with HTTP status 402 until pay-as-you-go with prepaid credits is enabled or the workspace moves to a plan that includes API usage (Pro, Education, or Team). | "Free mode includes a monthly allowance for trying Vibe and Studio, but no API usage." | [Usage limits](https://docs.mistral.ai/admin/billing-usage/usage-limits) | 2026-12-05 |
| Perplexity API | API usage is credit-based: credits are purchased in advance. The page also states that some new accounts receive a one-time sign-up credit, but ongoing API access requires credits. | "Credits are purchased in advance and used for API calls" | [Projects & Billing](https://docs.perplexity.ai/docs/getting-started/projects) | 2026-12-08 |

**Review scope:** Read the four public official pages linked above on 2026-11-14 (UTC), covering documented access requirements, credit and billing only. Provider legal terms, commercial-use permissions, prompt retention/training, credit expiry and account/region eligibility beyond the stated phone requirement were not reviewed. No account was created and no API was tested. This is a documentation check, not a complete provider inclusion review; it does not establish a recurring free allowance or change the provider dataset.

**2026-11-20 additions (OpenAI, Anthropic, xAI, Kimi):** read on 2026-11-20 (UTC) for the README's "Notably NOT free" sentence (#461) and the Kimi recharge question (#547), covering access requirements, credits and billing only. The pages were read by isolated read-only fetchers that return verbatim quotes, or in a browser where a fetcher was refused, as described in the [update playbook](update-playbook.md). OpenAI's pricing page did not load for the fetcher and its business pricing page has no free-tier wording; the quoted help-center article is the source. No account was created and no API was tested.

---

_[← Docs index](README.md) · [Main README](../README.md)_
