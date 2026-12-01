# Router data contracts: evidence from official provider pages

Research note for four additive fields proposed for dataset v2.17: `applies_per`, `reset`, `auth` and `key_sharing_forbidden`. It records
what each provider's own pages say, sentence by sentence, and nothing else. It changes no data, schema or code, and it is not a changelog
entry (research notes, [RELEASING.md](../../RELEASING.md) rule 9).

All pages were read on **2026-11-29 (UTC)**, with the reading method of [`scripts/lib/page-text.mjs`](../../scripts/lib/page-text.mjs)
(`html-text-v1`: page requested in English, scripts and styles removed, tags removed, character references decoded, white space collapsed).
Quotes between « » are copied byte for byte from that text; each one was checked against the stored page text before this file was written.
The quote rules are those of [docs/quotes.md](../quotes.md). Only the provider's own pages were read: no third-party lists, caches,
search snippets or AI summaries. No account was created and no API was called. A page that answered only with a JavaScript shell, or an
address that answered HTTP 404, is reported as "not read" with the reason; no workaround was tried.

A value is "stated" only when a sentence on the page says it. A value was never inferred from silence or from a general clause.

Inside « », the characters `<` and `>` of a quote are written as `&lt;` and `&gt;` so that Markdown shows them instead of reading them as HTML tags; the rendered text is the page text.

## Summary

| Provider | `applies_per` | `reset` | `auth` (header) | `key_sharing_forbidden` |
|---|---|---|---|---|
| Google Gemini API (AI Studio) (`google-gemini`) | not read | not read | not read | not read |
| Groq (`groq`) | stated: organization | not stated | stated: Authorization: Bearer | stated (true) |
| OpenRouter (`openrouter`) | stated: account | stated: utc_day | stated: Authorization: Bearer (also x-api-key for Anthropic-SDK clients) | stated (true) |
| Cloudflare Workers AI (`cloudflare-workers-ai`) | not stated | stated: utc_day | stated: Authorization: Bearer | stated (true) |
| Cohere (`cohere`) | not stated | stated: monthly | stated: Authorization: Bearer | not stated |
| IBM watsonx.ai (Lite plan) (`ibm-watsonx`) | stated: other: plan ID | stated: monthly | not stated | not read |
| OVHcloud AI Endpoints (`ovhcloud-ai-endpoints`) | stated: ip (anonymous); project (with a key) | not stated | not stated | not read |
| SambaNova Cloud (`sambanova`) | stated: other: user | not stated | stated: Authorization: Bearer | stated (true) |
| AI Horde (`ai-horde`) | stated: ip | not stated | not read | not read |
| Moondream Cloud (`moondream`) | not stated | stated: monthly | stated: Authorization: Bearer (OpenAI-compatible); X-Moondream-Auth (native API) | stated (true) |
| Typhoon (SCB 10X) (`typhoon`) | not stated | not stated | stated: Authorization: Bearer | stated (true) |
| Aion Labs (`aion-labs`) | stated: account | not stated | stated: Authorization: Bearer (or Authorization: Api-Key) | stated (true) |
| MegaNova AI (`meganova`) | stated: account | stated: utc_day | stated: Authorization: Bearer | not stated |
| SEA-LION API (AI Singapore) (`sea-lion`) | stated: other: user | not stated | stated: Authorization: Bearer | stated (true) |
| Bytez (`bytez`) | not stated | stated: other: every 4 weeks | stated: `Authorization: <key>` (no Bearer prefix) | not read |
| PLaMo API (Preferred Networks) (`plamo`) | stated: key | not stated | stated: Authorization: Bearer | stated (true) |
| Requesty (`requesty`) | stated: organization | stated: unknown (daily, time zone not stated) | stated: Authorization: Bearer | stated (true) |
| Experiential Labs (`experiential-labs`) | not stated | stated: utc_day | stated: Authorization: Bearer | stated (true) |
| Gonka Broker (`gonka-broker`) | stated: account | stated: monthly (calendar month, time zone not stated) | stated: Authorization: Bearer | not read |
| Moark (Gitee AI) (`moark`) | stated: account | stated: unknown (daily, time zone not stated) | stated: Authorization: Bearer | not read |
| Synap by Linkrra (`synap`) | stated: account and ip (whichever is reached first); per-minute figure per key | stated: utc_day | stated: Authorization: Bearer | stated (true) |

Values outside the proposed enums are written `other: …` (for example `other: user`), as the page words them.

### Coverage per contract (21 providers)

| Contract | Stated | Not stated | Not read | Coverage |
|---|---|---|---|---|
| `applies_per` | 14 | 6 | 1 | 67% |
| `reset` | 12 | 8 | 1 | 57% |
| `auth` | 17 | 2 | 2 | 81% |
| `key_sharing_forbidden` | 12 | 2 | 7 | 57% |
| `auth`: environment variable named by the provider's own docs | 7 | 12 | 2 | 33% |

### Recommendation

- **`applies_per`: ship in v2.17 as a nullable field.** 14 of 21 providers state it. 11 of them fit the proposed values;
  SambaNova and SEA-LION say "user" and IBM watsonx.ai says "plan ID", which the enum does not have (add `user`, or keep those `null` until it does).
  Two providers state two units at once (OVHcloud: per IP without a key, per project with one; Synap: per account and per network address),
  so a single value needs a rule for the condition it describes.
- **`reset`: ship in v2.17 as a nullable field.** 12 of 21 state it, but only five fit `utc_day` exactly. Four are monthly quotas or credits,
  and only Gonka Broker says when the month starts (the 1st of a calendar month, no time zone). Requesty and Moark say "daily" with no time
  zone, which is `unknown` under the proposal. Bytez refreshes every 4 weeks, which no proposed value covers.
- **`auth`: ship in v2.17 as a nullable field.** The header is stated by 17 of 21. The environment-variable name is stated by only 7, so it should be
  a nullable sub-field; it does not replace the internal `env_key`.
- **`key_sharing_forbidden`: not yet.** 12 of 21 terms forbid something (none allow it), but 7 were not read and the stated clauses are of
  two kinds: sharing an account, its credentials or its keys (Typhoon, Aion Labs, SEA-LION, PLaMo, Experiential Labs, Synap) and
  reselling, leasing or sublicensing access (Groq, OpenRouter, Cloudflare, SambaNova, Moondream, Requesty). One boolean would merge them.

### `auth` environment variable versus `env_key`

`env_key` is an internal field (used for `litellm.yaml`; `git grep -n env_key scripts/`). This note does not change it.

| Provider | `env_key` in `data/providers.json` | Name in the provider's own docs | Result |
|---|---|---|---|
| `google-gemini` | `GEMINI_API_KEY` | not read | not read |
| `groq` | `GROQ_API_KEY` | `GROQ_API_KEY` | match |
| `openrouter` | `OPENROUTER_API_KEY` | `OPENROUTER_API_KEY` | match |
| `cloudflare-workers-ai` | `CLOUDFLARE_API_TOKEN` | not stated | no name in the docs to compare |
| `cohere` | `COHERE_API_KEY` | not stated | no name in the docs to compare |
| `ibm-watsonx` | `WATSONX_API_KEY` | not stated | no name in the docs to compare |
| `ovhcloud-ai-endpoints` | `OVHCLOUD_API_KEY` | `OVH_AI_ENDPOINTS_ACCESS_TOKEN` | **mismatch** |
| `sambanova` | `SAMBANOVA_API_KEY` | `API_KEY` | **mismatch** |
| `ai-horde` | not set | not read | not read |
| `moondream` | `MOONDREAM_API_KEY` | not stated | no name in the docs to compare |
| `typhoon` | `TYPHOON_API_KEY` | not stated | no name in the docs to compare |
| `aion-labs` | not set | not stated | — |
| `meganova` | not set | not stated | — |
| `sea-lion` | not set | not stated | — |
| `bytez` | not set | not stated | — |
| `plamo` | not set | `PLAMO_API_KEY` | no `env_key` (docs name one) |
| `requesty` | not set | `REQUESTY_API_KEY` | no `env_key` (docs name one) |
| `experiential-labs` | not set | not stated | — |
| `gonka-broker` | not set | not stated | — |
| `moark` | not set | not stated | — |
| `synap` | not set | `LINKRRA_API_KEY` | no `env_key` (docs name one) |

Mismatches: **OVHcloud AI Endpoints** (`OVHCLOUD_API_KEY` in the data, `OVH_AI_ENDPOINTS_ACCESS_TOKEN` in the getting-started guide) and
**SambaNova** (`SAMBANOVA_API_KEY` in the data, the generic `API_KEY` in the quickstart). Groq and OpenRouter match. For the other providers
with an `env_key`, the docs use a placeholder (`{API_TOKEN}`, `YOUR_API_KEY`, `<YOUR_API_KEY>`) or were not read, so there is nothing to compare.

## Scope

Every verified provider with `openai_compatible: true` and a non-null `free_limits`, listed with:

```bash
node -e 'const p=require("./data/providers.json").providers.filter(p=>p.verified===true&&p.openai_compatible===true&&p.free_limits!=null);console.log(p.length);console.log(p.map(p=>p.slug).join("\n"))'
```

On 2026-11-29 it prints **21** (not more than 30, so no provider was left out): `google-gemini`, `groq`, `openrouter`, `cloudflare-workers-ai`, `cohere`, `ibm-watsonx`, `ovhcloud-ai-endpoints`, `sambanova`, `ai-horde`, `moondream`, `typhoon`, `aion-labs`, `meganova`, `sea-lion`, `bytez`, `plamo`, `requesty`, `experiential-labs`, `gonka-broker`, `moark`, `synap`.

## Evidence by provider

### Google Gemini API (AI Studio) (`google-gemini`)

- **`applies_per`**: not read.
  - Note: not read: https://ai.google.dev/gemini-api/docs/rate-limits redirects to https://aistudio.google.com/docs/rate-limits, which returns only a page title without JavaScript (43 characters of text).
- **`reset`**: not read.
  - Note: not read: same reason (the pricing and billing pages also redirect to aistudio.google.com/docs/* and render only with JavaScript).
- **`auth`**: not read.
  - Note: not read: https://ai.google.dev/gemini-api/docs/api-key, /openai and /quickstart redirect to aistudio.google.com/docs/* and render only with JavaScript.
- **`key_sharing_forbidden`**: not read.
  - Note: not read: https://ai.google.dev/gemini-api/terms redirects to https://aistudio.google.com/docs/terms, which renders only with JavaScript. The Generative AI Prohibited Use Policy (https://policies.google.com/terms/generative-ai/use-policy) was read and has no sentence on sharing or reselling accounts or keys.

### Groq (`groq`)

- **`applies_per`**: stated, `organization`.
  - https://console.groq.com/docs/rate-limits, read 2026-11-29: «Rate limits apply at the organization level, not individual users.»
- **`reset`**: not stated.
  - https://console.groq.com/docs/rate-limits, read 2026-11-29: no sentence found.
  - Note: the page defines per-minute and per-day units and shows illustrative x-ratelimit-reset-* header values, but no sentence says when a daily limit refills.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: `GROQ_API_KEY`.
  - https://console.groq.com/docs/api-reference, read 2026-11-29: «-H "Authorization: Bearer $GROQ_API_KEY "»
  - https://console.groq.com/docs/quickstart, read 2026-11-29: «export GROQ_API_KEY = &lt; your-api-key-here &gt;»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://console.groq.com/docs/legal/services-agreement, read 2026-11-29: «Customer may not resell or lease access to its Account.»

### OpenRouter (`openrouter`)

- **`applies_per`**: stated, `account`.
  - https://openrouter.ai/docs/api_reference/limits, read 2026-11-29: «The free_model_daily_requests field in the GET /api/v1/key response above reports the daily counter and ceiling that gate your free-model requests when these limits apply to your account.»
  - https://openrouter.ai/docs/api_reference/limits, read 2026-11-29: «Making additional accounts or API keys will not affect your rate limits, as we govern capacity globally.»
  - Note: the second sentence, on the same page, says that neither extra keys nor extra accounts raise the limits.
- **`reset`**: stated, `utc_day`.
  - https://openrouter.ai/docs/api_reference/limits, read 2026-11-29: «limit : number ; // Free-model requests allowed per UTC day (see the free usage limits below)»
  - Note: a comment in the documented response type of GET /api/v1/key.
- **`auth`**: stated, `Authorization: Bearer (also x-api-key for Anthropic-SDK clients)`; environment variable: `OPENROUTER_API_KEY`.
  - https://openrouter.ai/docs/api_reference/authentication, read 2026-11-29: «Send one credential per request in the Authorization header as Bearer &lt;credential&gt; .»
  - https://openrouter.ai/docs/quickstart, read 2026-11-29: «os . Getenv ( "OPENROUTER_API_KEY" )»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://openrouter.ai/terms, read 2026-11-29: «access the Site or Service for purposes of reselling API access to Models or otherwise developing a competing service;»

### Cloudflare Workers AI (`cloudflare-workers-ai`)

- **`applies_per`**: not stated.
  - https://developers.cloudflare.com/workers-ai/platform/limits/, read 2026-11-29: «The following limits apply per account, per model to any model that requires the Workers Paid plan»
  - Note: this per-account sentence covers only models that require the Workers Paid plan; no sentence gives the unit for the free allocation or the free-model rate limits.
- **`reset`**: stated, `utc_day`.
  - https://developers.cloudflare.com/workers-ai/platform/pricing/, read 2026-11-29: «All limits reset daily at 00:00 UTC.»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://developers.cloudflare.com/workers-ai/get-started/rest-api/, read 2026-11-29: «-H 'Authorization: Bearer {API_TOKEN}'»
  - Note: the quickstart uses the placeholders {ACCOUNT_ID} and {API_TOKEN}, not an environment variable.
- **`key_sharing_forbidden`**: stated, `true`.
  - https://www.cloudflare.com/terms/, read 2026-11-29: «(a) rent, lease, loan, export, or sell access to the Services to any third party, or sign up for the Services on behalf of a third party;»

### Cohere (`cohere`)

- **`applies_per`**: not stated.
  - https://docs.cohere.com/docs/rate-limits, read 2026-11-29: «Trial keys (and prod keys on newer Chat model variants) are limited to 1,000 API calls a month.»
  - Note: the sentence ties the limit to the kind of key (trial or production), not to each key; it does not say whether several trial keys of one account share the 1,000 calls. Re-read on 2026-11-29: no other sentence on the page names the unit.
- **`reset`**: stated, `monthly`.
  - https://docs.cohere.com/docs/rate-limits, read 2026-11-29: «Trial keys (and prod keys on newer Chat model variants) are limited to 1,000 API calls a month.»
  - Note: a monthly quota; the page does not say when the month starts.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://docs.cohere.com/reference/about, read 2026-11-29: «The content of Authorization should be in the shape of BEARER [API_KEY] .»
  - Note: the OpenAI compatibility page passes the literal string " COHERE_API_KEY " as api_key (a placeholder value, not an environment variable read); no quickstart sentence names an environment variable.
- **`key_sharing_forbidden`**: not stated.
  - https://cohere.com/terms-of-use, read 2026-11-29: «If you select a User ID, you will keep your User ID secure and will not grant access to or otherwise share your User ID with any other person.»
  - Note: this rule is about the User ID, which the same page defines as the account's username and password login credentials. It says nothing about API keys or about reselling access, so it does not settle this contract.

### IBM watsonx.ai (Lite plan) (`ibm-watsonx`)

- **`applies_per`**: stated, `other: plan ID`.
  - https://www.ibm.com/docs/en/watsonx/saas?topic=cloud-watsonxai-runtime-plans, read 2026-11-29: «Rate limit per plan ID 2 inference requests per second»
  - Note: a table row (Lite column first). "Plan ID" is none of the proposed values.
- **`reset`**: stated, `monthly`.
  - https://www.ibm.com/docs/en/watsonx/saas?topic=cloud-watsonxai-runtime-plans, read 2026-11-29: «Foundation model inferencing (1000 tokens = 1 RU) 300,000 tokens per month»
  - Note: a table row (Lite column first); the page does not say when the month starts.
- **`auth`**: not stated; environment variable: not stated.
  - https://cloud.ibm.com/docs/apis/watsonx-ai, read 2026-11-29: no sentence found.
  - Note: the API reference read has no authentication sentence for watsonx.ai SaaS; its only Authorization: Bearer example targets a {cpd_cluster} host. No quickstart page with an environment variable was found at the addresses tried.
- **`key_sharing_forbidden`**: not read.
  - Note: not read: https://www.ibm.com/support/customer/csol/terms/?id=Z126-6304&amp;lc=en returns only a navigation shell without JavaScript (80 characters of text).

### OVHcloud AI Endpoints (`ovhcloud-ai-endpoints`)

- **`applies_per`**: stated, `ip (anonymous); project (with a key)`.
  - https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started, read 2026-11-29: «Anonymous : 2 requests per minute, per IP and per model.»
  - https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started, read 2026-11-29: «Authenticated with an API access key : 400 requests per minute, per PCI project and per model.»
- **`reset`**: not stated.
  - Note: no sentence on the getting-started, capabilities, catalog or product pages says when a limit refills.
- **`auth`**: not stated; environment variable: `OVH_AI_ENDPOINTS_ACCESS_TOKEN`.
  - https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started, read 2026-11-29: «replace the placeholder value (os.getenv('OVH_AI_ENDPOINTS_ACCESS_TOKEN')) with your own API key and set it as an environment variable.»
  - Note: header not stated: the pages read show no Authorization or other header for the key. The environment variable is stated (quoted).
- **`key_sharing_forbidden`**: not read.
  - Note: not read: https://www.ovhcloud.com/en/terms-and-conditions/contracts/ is an index of product PDFs; its static HTML links no general terms or AI Endpoints conditions.

### SambaNova Cloud (`sambanova`)

- **`applies_per`**: stated, `other: user`.
  - https://docs.sambanova.ai/docs/en/models/rate-limits, read 2026-11-29: «They limit how many times each user can call the SambaNova API within a given interval.»
  - Note: "user" is none of the proposed values.
- **`reset`**: not stated.
  - https://docs.sambanova.ai/docs/en/models/rate-limits, read 2026-11-29: no sentence found.
  - Note: the page lists per-day units and an x-ratelimit-reset-requests header ("Time until reset") but no refill time.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: `API_KEY`.
  - https://docs.sambanova.ai/docs/en/get-started/quickstart, read 2026-11-29: «export API_KEY = "your-api-key-here" export URL = "your-url-here" curl -H "Authorization: Bearer $API_KEY "»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://sambanova.ai/cloud-end-user-license-agreement, read 2026-11-29: «(c) sell, resell, rent, sublicense, transfer or otherwise make available any Service to a third party (other than permitting a User to use the Service) or in a service bureau or outsourced offering;»

### AI Horde (`ai-horde`)

- **`applies_per`**: stated, `ip`.
  - https://raw.githubusercontent.com/Haidra-Org/AI-Horde/main/docs/reference/service_limits.md, read 2026-11-29: «2/second and 90/minute per address on routes using these limiters»
  - Note: the provider's own reference document in its own repository (the dataset's free_limits source).
- **`reset`**: not stated.
  - https://raw.githubusercontent.com/Haidra-Org/AI-Horde/main/docs/reference/service_limits.md, read 2026-11-29: no sentence found.
- **`auth`**: not read.
  - Note: not read: https://aihorde.net/api/ renders only with JavaScript (8 characters of text); the FAQ and home page read give no header.
- **`key_sharing_forbidden`**: not read.
  - Note: not read: https://aihorde.net/terms/ renders only with JavaScript (navigation text only).

### Moondream Cloud (`moondream`)

- **`applies_per`**: not stated.
  - https://docs.moondream.ai/rate-limits/, read 2026-11-29: no sentence found.
  - Note: the table says "Default for all API keys" for the 2 req/sec tier, which names the default, not the unit counted.
- **`reset`**: stated, `monthly`.
  - https://moondream.ai/pricing, read 2026-11-29: «Every workspace includes $5/month usage credits .»
  - Note: this is the monthly credit, not the per-second rate limit; the page does not say when the month starts.
- **`auth`**: stated, `Authorization: Bearer (OpenAI-compatible); X-Moondream-Auth (native API)`; environment variable: not stated.
  - https://docs.moondream.ai/openai/, read 2026-11-29: «-H 'Authorization: Bearer YOUR_API_KEY'»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://moondream.ai/terms, read 2026-11-29: «License, sell, rent, lease, transfer, assign, reproduce, distribute, host or otherwise commercially exploit the Service or any portion of the Service.»

### Typhoon (SCB 10X) (`typhoon`)

- **`applies_per`**: not stated.
  - https://docs.opentyphoon.ai/en/rate-limits/, read 2026-11-29: «Each API request is counted against your rate limits.»
- **`reset`**: not stated.
  - https://docs.opentyphoon.ai/en/rate-limits/, read 2026-11-29: no sentence found.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://docs.opentyphoon.ai/en/quickstart/, read 2026-11-29: «--header ' Authorization: Bearer &lt;YOUR_API_KEY&gt; '»
  - Note: the quickstart uses the placeholder `<YOUR_API_KEY>`; the only environment variable named, TYPHOON_OCR_API_KEY, belongs to the OCR package.
- **`key_sharing_forbidden`**: stated, `true`.
  - https://opentyphoon.ai/tac, read 2026-11-29: «allowing any third party to use the Services under the Applicant's account or in any other method without written permission from the Company.»

### Aion Labs (`aion-labs`)

- **`applies_per`**: stated, `account`.
  - https://www.aionlabs.ai/terms/, read 2026-11-29: «Each Account has rate limits that depend on its tier, as described on the Rate Limits page ;»
- **`reset`**: not stated.
  - https://www.aionlabs.ai/docs/rate-limits/, read 2026-11-29: no sentence found.
  - Note: the table has a "Daily Token Limit" column but no refill time.
- **`auth`**: stated, `Authorization: Bearer (or Authorization: Api-Key)`; environment variable: not stated.
  - https://www.aionlabs.ai/docs/, read 2026-11-29: «Chat completion requests require an API key in the Authorization header: Authorization: Bearer YOUR_API_KEY Authorization: Api-Key YOUR_API_KEY»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://www.aionlabs.ai/terms/, read 2026-11-29: «You may not share, sell or lend your API keys themselves, or let anyone else call our API directly with your credentials.»

### MegaNova AI (`meganova`)

- **`applies_per`**: stated, `account`.
  - https://docs.meganova.ai/free-model-quota, read 2026-11-29: «Free quota is granted per account, not per request»
- **`reset`**: stated, `utc_day`.
  - https://docs.meganova.ai/free-model-quota, read 2026-11-29: «Quota is reset on a fixed cycle (daily reset at 00:00 UTC)»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://docs.meganova.ai/faq/api-technical-specifications, read 2026-11-29: «API keys (Bearer tokens) for chat/completions endpoints»
  - Note: the page names Bearer tokens but no header name.
- **`key_sharing_forbidden`**: not stated.
  - https://docs.meganova.ai/legal-docs/terms-of-service, read 2026-11-29: «You must keep credentials confidential and are responsible for all activity under your account.»
  - Note: a confidentiality duty, not a sentence on sharing, reselling or third-party access.

### SEA-LION API (AI Singapore) (`sea-lion`)

- **`applies_per`**: stated, `other: user`.
  - https://docs.sea-lion.ai/guides/inferencing/api, read 2026-11-29: «our rate limits is set to 10 requests per minute per user .»
  - https://docs.sea-lion.ai/guides/inferencing/api, read 2026-11-29: «Only 1 API key is allowed to be created per user.»
  - Note: "user" is none of the proposed values; one key per user is allowed.
- **`reset`**: not stated.
  - https://docs.sea-lion.ai/guides/inferencing/api, read 2026-11-29: no sentence found.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://docs.sea-lion.ai/guides/inferencing/api, read 2026-11-29: «-H 'Authorization: Bearer YOUR_API_KEY'»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://sea-lion.ai/terms-of-use/, read 2026-11-29: «You agree not to disclose details of your account to any third party.»

### Bytez (`bytez`)

- **`applies_per`**: not stated.
  - https://docs.bytez.com/model-api/docs/billing, read 2026-11-29: no sentence found.
- **`reset`**: stated, `other: every 4 weeks`.
  - https://docs.bytez.com/model-api/docs/billing, read 2026-11-29: «Credits refresh every 4 weeks»
  - Note: a 4-week cycle is none of the proposed values.
- **`auth`**: stated, `Authorization: <key> (no Bearer prefix)`; environment variable: not stated.
  - https://docs.bytez.com/http-reference/examples/openai-compliant/chatCompletionsExample, read 2026-11-29: «-H 'Authorization: BYTEZ_KEY'»
  - Note: BYTEZ_KEY is a placeholder in the header, not an environment variable.
- **`key_sharing_forbidden`**: not read.
  - Note: not read: no terms page found at https://bytez.com/terms or https://bytez.com/terms-of-service (both HTTP 404).

### PLaMo API (Preferred Networks) (`plamo`)

- **`applies_per`**: stated, `key`.
  - https://docs.plamo.preferredai.jp/en/limit, read 2026-11-29: «Request num Each API key: 100 times / min - Limit for plamo-3.0-prime family models.»
- **`reset`**: not stated.
  - https://docs.plamo.preferredai.jp/en/limit, read 2026-11-29: no sentence found.
  - Note: the plamo-3.0-prime limit is per minute; the only longer window on the page ("Each user: 50 times / 24 hours") is for plamo-3.0-fin-beta.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: `PLAMO_API_KEY`.
  - https://docs.plamo.preferredai.jp/en/getting-started, read 2026-11-29: «export PLAMO_API_KEY = "your_api_key"»
  - https://docs.plamo.preferredai.jp/en/api, read 2026-11-29: «-H "Authorization: Bearer ${ PLAMO_API_KEY }"»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://docs.plamo.preferredai.jp/en/getting-started, read 2026-11-29: «Please keep your API key confidential and do not share it with others.»
  - Note: from the getting-started guide; the terms page https://plamo.preferredai.jp/info/terms renders only with JavaScript and was not read.

### Requesty (`requesty`)

- **`applies_per`**: stated, `organization`.
  - https://docs.requesty.ai/features/free-models, read 2026-11-29: «Free model usage is limited per organization:»
- **`reset`**: stated, `unknown (daily, time zone not stated)`.
  - https://docs.requesty.ai/features/free-models, read 2026-11-29: «The daily limit resets daily.»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: `REQUESTY_API_KEY`.
  - https://docs.requesty.ai/quickstart, read 2026-11-29: «export REQUESTY_API_KEY = "sk-..."»
  - https://docs.requesty.ai/quickstart, read 2026-11-29: «-H "Authorization: Bearer $REQUESTY_API_KEY "»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://www.requesty.ai/terms, read 2026-11-29: «resell or sublicense the Service without our written consent;»

### Experiential Labs (`experiential-labs`)

- **`applies_per`**: not stated.
  - https://www.experientiallabs.ai/pricing, read 2026-11-29: no sentence found.
  - Note: the pricing page says the free models "share one pool" but not whether the pool is per key, account or organization.
- **`reset`**: stated, `utc_day`.
  - https://www.experientiallabs.ai/pricing, read 2026-11-29: «Free core models share one pool of 10 RPM, 250K TPM and 1M input and output tokens a day, reset at 00:00 UTC.»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://docs.experientiallabs.ai/docs, read 2026-11-29: «-H "Authorization: Bearer &lt;YOUR_API_KEY&gt; "»
- **`key_sharing_forbidden`**: stated, `true`.
  - https://www.experientiallabs.ai/terms, read 2026-11-29: «You may not share account credentials or API keys with unauthorized persons or use multiple accounts to circumvent usage limits, fees, or enforcement actions.»

### Gonka Broker (`gonka-broker`)

- **`applies_per`**: stated, `account`.
  - https://gonkabroker.com/, read 2026-11-29: «Every account includes a monthly free tier: at least 1M tokens of any model in the catalog, renewed on the 1st of each month.»
- **`reset`**: stated, `monthly (calendar month, time zone not stated)`.
  - https://gonkabroker.com/free-llm-api/, read 2026-11-29: «The free tier is granted again on the 1st of every calendar month.»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://gonkabroker.com/free-llm-api/, read 2026-11-29: «-H "Authorization: Bearer gnk-prx-YOUR_KEY_HERE"»
- **`key_sharing_forbidden`**: not read.
  - Note: not read: no terms page found at https://gonkabroker.com/terms/, /terms-of-service/ or /legal/terms/ (all HTTP 404).

### Moark (Gitee AI) (`moark`)

- **`applies_per`**: stated, `account`.
  - https://moark.com/docs/getting-started, read 2026-11-29 (zh): «每个账号每天可以免费调用各种模型，共 100 次。»
  - Note: served in Chinese although English was requested. Our translation: "Each account can call the models for free, 100 times a day in total."
- **`reset`**: stated, `unknown (daily, time zone not stated)`.
  - https://moark.com/docs/getting-started, read 2026-11-29 (zh): «每个账号每天可以免费调用各种模型，共 100 次。»
  - Note: "每天" = "every day"; no time zone.
- **`auth`**: stated, `Authorization: Bearer`; environment variable: not stated.
  - https://moark.com/docs/getting-started, read 2026-11-29: «"Authorization" : "Bearer &lt;your_access_token&gt;"»
- **`key_sharing_forbidden`**: not read.
  - Note: not read: no terms page found at https://moark.com/terms, /docs/terms or /docs/agreement (all HTTP 404).

### Synap by Linkrra (`synap`)

- **`applies_per`**: stated, `account and ip (whichever is reached first); per-minute figure per key`.
  - https://synap402.com/free.html, read 2026-11-29: «One allowance per Google account or email address, and per network address — whichever limit is reached first»
  - https://synap402.com/free.html, read 2026-11-29: «Requests 50 a day, 10 a minute per key»
- **`reset`**: stated, `utc_day`.
  - https://synap402.com/free.html, read 2026-11-29: «Resets 00:00 UTC daily»
- **`auth`**: stated, `Authorization: Bearer`; environment variable: `LINKRRA_API_KEY`.
  - https://synap402.com/docs.html, read 2026-11-29: «export LINKRRA_API_KEY="&lt;key&gt;" curl https://synap402.com/v1/chat/completions \ -H "Authorization: Bearer $LINKRRA_API_KEY"»
  - Note: the same page also tells OpenClaw users to put the key in SYNAP_API_KEY.
- **`key_sharing_forbidden`**: stated, `true`.
  - https://synap402.com/terms.html, read 2026-11-29: «One person, one account; do not share your API keys,»

## Pages quoted

The hash is the SHA-256 of the page text as read with `html-text-v1` (first 16 hex digits), so a later reading can tell whether the page changed.

| Provider | Address | Text hash |
|---|---|---|
| `groq` | https://console.groq.com/docs/rate-limits | `31538e28945e17e0` |
| `groq` | https://console.groq.com/docs/api-reference | `6819d4f1381a4a3e` |
| `groq` | https://console.groq.com/docs/quickstart | `584ae53de4eb52f6` |
| `groq` | https://console.groq.com/docs/legal/services-agreement | `645fa99e30183933` |
| `openrouter` | https://openrouter.ai/docs/api_reference/limits | `a4a735b51188f452` |
| `openrouter` | https://openrouter.ai/docs/api_reference/authentication | `56c761031565068f` |
| `openrouter` | https://openrouter.ai/docs/quickstart | `d2d6521fd24cf4a8` |
| `openrouter` | https://openrouter.ai/terms | `550a5d0b01267bdc` |
| `cloudflare-workers-ai` | https://developers.cloudflare.com/workers-ai/platform/limits/ | `f2cc1810d40b7645` |
| `cloudflare-workers-ai` | https://developers.cloudflare.com/workers-ai/platform/pricing/ | `f79e1a973a7bdf05` |
| `cloudflare-workers-ai` | https://developers.cloudflare.com/workers-ai/get-started/rest-api/ | `c0fca82a7286961d` |
| `cloudflare-workers-ai` | https://www.cloudflare.com/terms/ | `a2733bda58c0dd5e` |
| `cohere` | https://docs.cohere.com/docs/rate-limits | `f15a8a223554620b` |
| `cohere` | https://docs.cohere.com/reference/about | `8c576d989fb0a700` |
| `cohere` | https://cohere.com/terms-of-use | `98aebea8332de84c` |
| `ibm-watsonx` | https://www.ibm.com/docs/en/watsonx/saas?topic=cloud-watsonxai-runtime-plans | `684d975917efd284` |
| `ibm-watsonx` | https://cloud.ibm.com/docs/apis/watsonx-ai | `b1cf07512bb43705` |
| `ovhcloud-ai-endpoints` | https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started | `8553736c94b7c534` |
| `sambanova` | https://docs.sambanova.ai/docs/en/models/rate-limits | `474add61f6efb002` |
| `sambanova` | https://docs.sambanova.ai/docs/en/get-started/quickstart | `d959a9f3398ffbf1` |
| `sambanova` | https://sambanova.ai/cloud-end-user-license-agreement | `36871dd2544bcb50` |
| `ai-horde` | https://raw.githubusercontent.com/Haidra-Org/AI-Horde/main/docs/reference/service_limits.md | `d13aedb773a94ea0` |
| `moondream` | https://docs.moondream.ai/rate-limits/ | `e424e9aeea406812` |
| `moondream` | https://moondream.ai/pricing | `8b7fc2ce089d67ab` |
| `moondream` | https://docs.moondream.ai/openai/ | `12d69b18e07044a4` |
| `moondream` | https://moondream.ai/terms | `a7c151d622c57167` |
| `typhoon` | https://docs.opentyphoon.ai/en/rate-limits/ | `29e04b75cfc82007` |
| `typhoon` | https://docs.opentyphoon.ai/en/quickstart/ | `9a397ea3530b0ac8` |
| `typhoon` | https://opentyphoon.ai/tac | `bd294bf5437a25eb` |
| `aion-labs` | https://www.aionlabs.ai/terms/ | `1947fa93108fe60a` |
| `aion-labs` | https://www.aionlabs.ai/docs/rate-limits/ | `d78161947470449d` |
| `aion-labs` | https://www.aionlabs.ai/docs/ | `d83e31e0ce037dfc` |
| `meganova` | https://docs.meganova.ai/free-model-quota | `1ae03d1b2841ab1f` |
| `meganova` | https://docs.meganova.ai/faq/api-technical-specifications | `299ed5589cac99ce` |
| `meganova` | https://docs.meganova.ai/legal-docs/terms-of-service | `143b152873b9c3a7` |
| `sea-lion` | https://docs.sea-lion.ai/guides/inferencing/api | `78f6cb102734e19f` |
| `sea-lion` | https://sea-lion.ai/terms-of-use/ | `39c58baf01f0a343` |
| `bytez` | https://docs.bytez.com/model-api/docs/billing | `ceb4551be4d14a5f` |
| `bytez` | https://docs.bytez.com/http-reference/examples/openai-compliant/chatCompletionsExample | `cfaabcdc6e87325b` |
| `plamo` | https://docs.plamo.preferredai.jp/en/limit | `14aa286336f5bd14` |
| `plamo` | https://docs.plamo.preferredai.jp/en/getting-started | `65c25c7cf5da989e` |
| `plamo` | https://docs.plamo.preferredai.jp/en/api | `3097f153f9a15887` |
| `requesty` | https://docs.requesty.ai/features/free-models | `d1cba51c9a945ff0` |
| `requesty` | https://docs.requesty.ai/quickstart | `a27875bb14a80a9a` |
| `requesty` | https://www.requesty.ai/terms | `20cd31efe4596174` |
| `experiential-labs` | https://www.experientiallabs.ai/pricing | `5ba7a1fb86621742` |
| `experiential-labs` | https://docs.experientiallabs.ai/docs | `d91a0d5cd1f65bf9` |
| `experiential-labs` | https://www.experientiallabs.ai/terms | `d9155c02f1dedaec` |
| `gonka-broker` | https://gonkabroker.com/ | `3cde927bb14d8213` |
| `gonka-broker` | https://gonkabroker.com/free-llm-api/ | `d2d3ec68076f81eb` |
| `moark` | https://moark.com/docs/getting-started | `de93a7bd03708e7d` |
| `synap` | https://synap402.com/free.html | `d39854c546281b02` |
| `synap` | https://synap402.com/docs.html | `d7f8ae169e406559` |
| `synap` | https://synap402.com/terms.html | `c264911227b04862` |
