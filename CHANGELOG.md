# Changelog

Notable changes to the dataset and the project. Format based on [Keep a Changelog](https://keepachangelog.com/); the project follows [Semantic Versioning](https://semver.org/) for the **dataset release** (`version` in `data/providers.json`, in lockstep with the `vX.Y.Z` tag; it is not a separate schema version).

- **Data changes** (a provider's limits/terms) are recorded here when notable; every change is also visible in the git history of `data/providers.json`.
- **Shape changes** (a new field, a changed meaning) bump the dataset `version` and are always recorded.

## [Unreleased]

## [2.17.0] — 2026-12-22

This release lets the dataset say why a provider's free limits or data policy are missing: field_checks now cover free_limits and data_policy, an absent free_limits now reads as not recorded, and /api/v1/models.json marks it with limits_scope not_recorded (13 providers with free models now read as not_recorded). Providers gain optional external_ids for the models.dev and LiteLLM catalogs, checked against dated snapshots (litellm on 20 text providers so far), and limits accept tokens_per_minute. A new /api/v1/compat/awesome-free-llm-apis.json serves the text providers in the shape of that list's data.json, and openai-clients, programs, history and best now name their own JSON Schema; best.json picks no longer carry env_key. First-time contributors: @AlexCFrost (#1341), @CodeLikeJatin (#1392), @Daronely (#1359), @flaviomartil (#1409, #1410), @RiyanshJaiswal (#1342), @Beehtrix (#1442), @AngeloMafilas (#1451), @arpitpatel460606 (#1467), @Devatharani23 (#1454), @kgaries-hue (#1463, #1464), @Prince404bit (#1476) and @Sumitcodes9 (#1458). Returning contributors: @mananbharti (#1362), @BloosomNet (#1332, #1333, #1334), @aaas72 (#1450), @mndoumghar (#1440) and @srikishore5727 (#1346, #1360, #1370, #1378). Thank you all. If the project is useful to you, a ⭐ on the repository helps other people find it. No breaking changes.

### Added

- `/api/v1/programs.schema.json`, `/api/v1/history.schema.json` and `/api/v1/best.schema.json`: JSON Schemas for `programs.json`, `history.json` and `best.json`, which now name them in a `schema` field. They describe the files as they already were; each pick of `best.json` refers to the provider of `/api/v1/schema.json` (#1402).
- `/api/v1/compat/awesome-free-llm-apis.json`: the text LLM providers of the client configs (verified, OpenAI-compatible, with an API-key variable pinned to their base URL's host, as in `openai-clients.json`) in the shape of the `data.json` of mnfst/awesome-free-llm-apis, so tools that read that file can switch by changing one URL. A lossy projection with its own JSON Schema; `models.json` stays the full record (#1383).
- `/api/v1/openai-clients.schema.json`: a JSON Schema for `openai-clients.json`, which now names it in a `schema` field (#1383).
- Add a Try it link to the ElevenLabs text-to-speech playground (#1342). Thanks @RiyanshJaiswal.
- `external_ids` on providers (dataset 2.17.0): an optional object with `models_dev` and `litellm`, the provider's id in the models.dev and LiteLLM catalogs, so API routers and gateways can join the dataset with them. A key is written only for the same provider and checked against a dated snapshot in `data/external-catalogs/` (no network in CI; `node scripts/external-catalogs.mjs` refreshes them by hand). First values: `litellm` on 20 text providers; no `models_dev` yet (#1393).
- `field_checks` takes `free_limits` and `data_policy` (dataset 2.17.0): an absent object can now record why it is absent (`source_silent`, `needs_account` or `sources_disagree`), with the pages read and the day. A reason goes only with an absent or `null` object; `data_policy` is never `stated` there, since its own `quote` is the receipt; a stated `free_limits` check carries the sentence of its main figure and shares the object's `source` and `checked` (#1391).
- `free_limits` accepts an optional `tokens_per_minute`, which the code already read but the schema refused (#1391).
- `tokens_per_minute` in every list of limit units: `free_limits.per_model` entries, the `free_limits` of `/api/v1/models.json` and the compatibility file, and the short limit figures of pages and the MCP server (`TPM`) (#1395).
- `npm run quotes:add -- <slug> --no-expiry` registers the quote of a provider's `no_expiry` as a `no_expiry_sentence` entry of `data/quotes.json`, and CI checks that such an entry is byte for byte the quote and the source of its `no_expiry` (#1390).
- Upstage: the official model catalogue link (`models_url`, https://console.upstage.ai/docs/models) (#1359). Thanks @Daronely.

### Changed

- Cohere (`cohere`): the data policy note now quotes the privacy policy's
  retention sentence, which covers Enterprise Users only ("generally 30
  days"). No retention period is stated for Trial Users, the free access,
  so `retention` stays empty (#1332, #1063). Checked 2026-11-30. Thanks @BloosomNet.
- An absent or `null` `free_limits` now reads "not recorded", no longer "the provider publishes no numeric free limits"; `field_checks.free_limits` says why when someone read the pages (#1391).
- Fish Audio (`fish-audio`): prompt data policy recorded (#1333, #744). Its terms
  say Usage Data and Content may be used to develop, train, or enhance AI
  or machine learning models; no retention period for prompts is stated.
  The enterprise Customer Agreement offers an opt-in Zero Data Retention
  setting. Checked 2026-12-01. Thanks @BloosomNet.
- `/api/v1/models.json`: `limits_scope` is `not_recorded` when a provider's `free_limits` is absent or `null`, and `none_published` only when `field_checks.free_limits` is `source_silent` (the official pages were read and give no number). An absent or `null` `free_limits` means "not recorded" since dataset 2.17.0; 11 providers move from `none_published` to `not_recorded` (#1395).
- The changelog uses the groups of Keep a Changelog (Added, Changed, Deprecated, Removed, Fixed, Security) from the next release on; a breaking change is an entry of Changed that starts with **BREAKING:**, and each entry is at most 600 characters (#1368).
- Entrim: `models_free` now samples five model IDs from its own model pages, each read on 2026-12-10 and each carrying "Test this model with $10 free credit" beside the ID in its request example (#1360). Thanks @srikishore5727.
- Kilo Gateway: `models_free` now samples six free model IDs from the gateway's public model catalog, read on 2026-12-22. The docs say the free models are available at no cost, subject to rate limits (#1378). Thanks @srikishore5727.
- Netlify AI Gateway: `models_free` now samples eight model IDs from Netlify's own model list, read on 2026-12-10. They are paid models that the Free plan can call with its 300 monthly credits, not models priced at zero (#1370). Thanks @srikishore5727.
- `/not-free/`: Perplexity API now shows the sentence from its Projects & Billing page about credits being purchased in advance, with the source and date it was read (#1341). Thanks @AlexCFrost.
- Requesty (`requesty`): `data_policy.retention` now records the terms'
  logging rule, "up to 30 days, then deleted", because prompt and output
  logging is on by default on self-serve plans (terms read 2026-12-10, #1362, #1063). Thanks @mananbharti.
- Sarvam AI: record that it trains on prompts by default, from its privacy policy, with the opt-out and the retention source in the note (#1346). Thanks @srikishore5727.
- SECURITY.md records that the `web-deploy` environment accepts deployments only from `main`, that the web watch reports only from `main`, and no longer lists the removed one-time MCP bootstrap workflow; GOVERNANCE.md adopts the shared community governance text, with this project's own rules (neutrality, continuity, maintainer scope, how decisions get made) kept after it (#1382).
- Voyage AI (`voyage-ai`): the data policy note now quotes the terms'
  deletion sentence ("immediately deleted by Voyage AI after it is
  processed for you"), which applies only after opting out of training
  use, and opting out may void the free credits. By default no retention
  period is stated, so `retention` stays empty (#1334, #1063). Checked
  2026-12-02. Thanks @BloosomNet.

### Fixed

- `/api/v1/best.json`: a pick no longer carries `env_key`, the name of the provider's API-key variable. It was never part of the file's documented fields or its schema: a pick carries the provider as `providers.json` serves it, and `env_key` is kept out of every public file except the client configurations (#1403).
- A directory in `changes/unreleased/` now stops `npm run validate` and
  `npm run release:prepare` with an error that names it, instead of
  "EISDIR: illegal operation on a directory" (#1375).
- `npm run quotes:add -- <slug> --field <flag>` removes the flag's sentence from `data/quotes.json`, without reading any page, when the flag is no longer stated, instead of refusing; the register is committed in the order the command writes, so a run for one provider no longer moves other entries (#1390).
- Release pull requests get a title the commit policy accepts, and the changelog summary credits every outside author of the release (#1377).
- `/take` on an issue of type Data labelled `help wanted` (a "pick one provider" issue) no longer assigns the whole issue to one person: it answers, as for a Data `good first issue`, that no claim is needed and the first correct, sourced pull request is merged. The reply about an issue already assigned now says that any other open issue without an assignee is free, without naming a label, and `npm run validate` reports a redirect to a listed provider as "the website builds its page" (#1376).

## [2.16.0] — 2026-12-11

This release adds `/api/v1/models.json`, a matrix of the 183 models in the providers' free-model samples with one row for each of the 221 provider–model pairs, and two terms flags for people who route requests across accounts: `multi_account_forbidden` (with `multi_account_condition`) and `limit_circumvention_forbidden`. `/api/v1/changes.json` gains fields, and the dataset schema gains an optional `free_limits.per_model`. The dataset still lists 95 providers (94 verified); 47 were re-read on their own pages on 2026-12-01. Every change to the data and the API is additive, and no action is needed. `providers.csv` gains three columns after `commercial_ok_condition`, so read it by column name.

### Added

- `npm run add-provider` writes the changelog fragment `changes/unreleased/add-<slug>.md` when it appends the provider and prints the next steps, and the new-provider issue form points to the first-provider tutorial (#1237).
- `/api/v1/models.json`, the free-model matrix: one record per model (the
  same keys and groups as the model pages `/models/<key>/`), with one row per
  provider that lists the model in its free-model sample. Each row carries the
  exact model ID, the plan, the card, phone, commercial-use and
  OpenAI-compatibility flags (projected to v1 types), the base URL, the data
  policy, the limits that apply to that model (`limits_scope`: published for
  that exact ID, provider-wide, none published or not recorded) and its
  provenance: the page to check it on and the day the entry was last verified.
  Only recorded values; `null` is never "no". Described by
  `/api/v1/models.schema.json`, listed in `/api/v1/index.json` and documented
  in `docs/api.md` (#774).
- `/api/v1/changes.json` gains fields, all additive to v1: `schema`
  (`/api/v1/changes.schema.json`, new), `page`, `feed`, `fields` (the tracked
  fields and their labels), `window_weeks` and `count`; on each week `title`,
  `summary` and `guid`, the same as the matching item of `/changes.xml`, and
  `providers`; on each change `label` and `commit` (the git commit of the
  change). The existing fields keep their names, order and meaning (#774).
- `free_limits.per_model` (optional, dataset schema): numbers a provider
  publishes for one model of its `models_free`, from the same page and reading
  day as the provider-wide limits. The validator requires the ID exactly as
  listed in `models_free`, once, with at least one number. Provider pages show
  the per-model numbers in their own table, and a model page shows the numbers
  for its exact ID, falling back to the provider-wide ones, marked as such. No
  provider carries it yet: it is filled only when an official page gives
  limits per model. `free_limits` stays one object, so v1 clients are
  unaffected (#774).
- Unstructured data policy recorded: the Platform Terms of Service license Customer Data, submitted documents included, for training and improving Unstructured's models (#1213). Thanks @mananbharti.
- `npm run dataset` writes every file of the dataset to `dist/dataset/`, at
  the path the site serves it (`providers.json`, `providers.csv`,
  `scores.json`, the badges, `changes.xml`, `changes.atom` and all of
  `/api/v1/`), with a deterministic `manifest.json` (sha256 and size of each
  file, the commit, and whether the Git history was complete; a shallow clone
  fails unless `--allow-shallow`). `npm run repo-docs` writes the committed
  files generated from the data (the README regions, `docs/schema.md`,
  `docs/api.md`, `docs/comparison-dimensions.md`, `docs/credit-programs.md`,
  `CITATION.cff`, `badge-verified.json` and `collections/`) without building
  the site. Both run the code `scripts/build.mjs` now calls
  (`scripts/lib/dataset-outputs.mjs`, `scripts/lib/repo-docs-outputs.mjs`), so
  their files are byte for byte the ones the build writes. Every built file is
  unchanged. `docs/api.md` says how to build and check `dist/dataset/` (#1200).
- **Dataset 2.16.0: two terms flags for API routers.** `multi_account_forbidden`
  (`true`, `false`, `"conditional"` or `null`, with `multi_account_condition`
  saying which users or which part of the offer a conditional ban covers) records
  whether the provider's own terms forbid one person holding more than one
  account. `limit_circumvention_forbidden` (`true`, `false` or `null`) records
  whether they forbid getting around rate limits, quotas or usage limits by any
  means, rotating keys or accounts included. Both are optional, additive in
  `/api/v1/` and new CSV columns. Each recorded value has a `field_checks` entry
  with the provider's sentence (registered in `data/quotes.json`) or, for
  `null`, the reason `source_silent`: the terms were read and say nothing.
  `null` is never permission. First values for 81 providers: the 79 of the
  research less Novita (which left the dataset), plus Google Cloud
  Text-to-Speech, Speech-to-Text and Vision API (Google Cloud Terms of Service
  3.3, read on 2026-11-27): 27 with a stated multi-account answer (20 `true`, 6
  `"conditional"`, 1 `false`) and 47 with a stated limit answer (46 `true`, 1
  `false`). Veryfi's Starter API terms page answers 404, so its two flags are
  `null` (re-read 2026-12-01). The 14 providers added since whose terms could
  not be read yet have neither flag, so their pages read Not stated. Provider pages show both
  under "What you need to start", reading forbidden, allowed, conditional or
  Not stated. The research, with every sentence, is in
  `docs/research/multi-account-terms-2026-11.md`; quotes were re-read on
  2026-11-26 and 2026-11-27 (#933).
- Free tier limits pages, `/limits/<provider>/`, with an index at `/limits/`.
  Each page brings together the recorded facts about one free tier: the
  structured limits, the limits as the provider words them, the card, phone
  and commercial-use flags, the data policy and the verification date. Each
  fact links to its source page and shows its reading date, plus the
  provider's own sentence where the dataset records one. A flag nobody has
  confirmed reads "not stated", with the reason recorded in `field_checks`
  when there is one ("not stated in the provider's docs", "not stated: needs
  an account to check", "not stated: the provider's pages disagree").
  The verified date appears in the title only while it is at most 30 days
  old. A page is built only for a verified entry inside the freshness window
  that has sourced `free_limits` and at least four of five sourced facts.
  Otherwise there is no page and no sitemap entry. A provider with a
  `keys_url` gets the same "Get a free key" button as on its provider page.
  31 pages today (#775).
- Free alternatives pages, `/alternatives/<provider>/`, with an index at
  `/alternatives/`, for a fixed list of providers that people look for
  alternatives to. The alternatives are verified providers with the same
  primary modality, OpenAI-compatible when the original is, and a comparable
  free offer (an ongoing tier, or a trial for a trial). The closest come
  first, up to eight. Each row shows card, phone, limits, verified date and
  one line on how it differs, built from recorded fields. A page needs at
  least five qualifying providers. A provider on the Not free page
  (Cerebras, Mistral, Together AI today) gets no page here: the index links
  its Not free entry, which already lists the closest free alternatives.
  OpenAI has no free API tier: the index links its Not free entry and the
  free OpenAI API alternatives guide. 7 pages today (#775).
- Provider pages get a "Hit the limit?" block that links their limits and
  alternatives pages when they exist, plus up to three similar providers.
  Every footer links both indexes. The new pages carry `WebPage` or
  `CollectionPage` + `ItemList` structured data with the same publisher and
  creator as the rest of the site. They have their own social images, are
  measured by the Lighthouse gate, and a test fails when two pages of the same
  template overlap more than 80 % (#775).

### Changed and fixed

- The `/take` and `/release` bot now answers two commands it used to ignore: a `/take` on an issue already assigned to you, and a `/release` on an issue that is not assigned to you. Nothing is assigned or unassigned in either case (#1277).
- Updated three Cartesia field checks to link to the current Terms of Service page (#1271). Thanks @stan270.
- Changelog fragments are checked more closely: text under a heading that is neither an entry nor an indented
  continuation of one is an error, `npm run validate` warns about unreleased entries with no `#NNN`, and
  `npm run release:prepare` warns about entries that cite only numbers that are not merged pull requests (#1192).
- `npm run links` now also reports a local Markdown link whose `#heading` anchor matches no heading of the target file, ATX and Setext headings included (#1095). Thanks @playlikeboy.
- CI: the commit policy now calls the shared reusable workflow of `pacocartones/.github` (pinned by full sha) instead of `scripts/check-commit-policy.sh`, so its required check is `commits / Commit policy`; the maintainer description check stays as its own job, and a new `not-blocked / Not blocked` check fails while a pull request is labelled `blocked` (#1190).
- Google Gemini: `model_tier` is matched again from the same LMArena snapshot (2026-10-02, `text_style_control`, overall) now that Gemini 2.5 Pro is no longer a free model. The best exact row among the current free models is `gemini-3.5-flash-lite` (rating 1455.0, 95% interval 1450.5–1459.5, 35,763 votes), so the tier goes from 3 to 4, marked as near a boundary. Rows with a reasoning-level suffix such as `-high` are not counted as the same model (#1307).
- Google Gemini: `openai_compatible` now has its provider sentence, from
  aistudio.google.com/docs/openai read in a browser on 2026-12-05 (the page
  renders only with JavaScript), so its unsourced allowlist entry is removed
  and the allowlist is empty (#1303).
- Google Gemini: `models_free` drops the deprecated Gemini 2.5 Pro and 2.5
  Flash, whose API requests now route to Gemini 3.8 Flash and 3.5 Flash-Lite,
  and lists the text models free on the Free Tier (Gemini 4 Hydrogen, 3.8
  Flash, 3.6 Flash, 3.5 Flash-Lite, 3.1 Flash-Lite, 3 Flash Preview and 2.5
  Flash-Lite) (#1303).
- Google Gemini: the terms and billing sources point to the
  aistudio.google.com/docs addresses that ai.google.dev now redirects to;
  Pollinations' privacy quotes are recorded as read in a browser on
  2026-12-05. No quoted text changed (#1303).
- `feed.xml` and `/updates/` link each commit by its full hash, so an item's id
  no longer changes as the repository grows. Every current item gets its new id
  once. The feed's maintenance filter also reads the type after one leading
  `[Tag] ` (`[Muse] docs: …` is left out), and the `/updates/` intro says that
  the RSS leaves maintenance commits out (#1197).
- `opencode.json`: Cloudflare Workers AI's base URL uses
  `{env:CLOUDFLARE_ACCOUNT_ID}` instead of `{account_id}`, which OpenCode does
  not substitute. `data/providers.json` and the other client configs are
  unchanged (#1197).
- `status.schema.json`: the `oldest_field_check` description says it can be
  later than `last_verified`, as `docs/api.md` does (#1197).
- Inclusion criteria: providers run by entities under EU or US sanctions are
  rejected, linking the existing GigaChat decision (#1197).
- Public AI: "Get a free key" now links the key page its plans page names (keys_url, from https://platform.publicai.co/plans, checked 2026-12-05) (#1315). Thanks @TheAgencyMGE.
- Merge manager: GitHub's native auto-merge, enabled by an account in `MERGE_TRAIN_LABELERS`, is the only approval; no label approves a pull request, and a `merge-train` label still on one is ignored. The manager puts approved pull requests through its trains and turns auto-merge off on any pull request it parks or that is labelled `blocked` or `needs-coordinator` (#1241, #1256).
- Merge manager: a pull request labelled `blocked` or `needs-coordinator` gets native auto-merge turned off whoever
  enabled it, not only when an account in `MERGE_TRAIN_LABELERS` did, so GitHub never merges it (#1251).
- `/not-free/`: Mistral now shows the sentence from its usage-limits page
  ("Free mode includes a monthly allowance for trying Vibe and Studio, but
  no API usage."), its source and the day it was read (#1314). Thanks @TheAgencyMGE.
- Point the OCR.space API documentation link to its redirect target (#1313). Thanks @TheAgencyMGE.
- A dataset release now needs the owner's recorded OK and three runs: `npm run release:pr` prepares the release
  pull request with its checklist and notes, `Tag release` builds the snapshot assets and a draft release when it
  creates the tag, and `scripts/release-publish.sh` checks the draft and publishes it (#1252).
- Re-verified six entries on official pages only (read
  2026-12-01): Aion Labs, Azure Speech, Baseten, Bytez, Camb.ai and SambaNova
  move `last_verified` to 2026-12-01, including a first re-reading of the
  `multi_account_forbidden` and `limit_circumvention_forbidden` flags (#1198).
- Aion Labs: `limit_circumvention_forbidden` is now `true`. Its terms list
  trying to "bypass our security, limits or billing" among the uses not
  allowed (#1198).
- Baseten: the Model APIs rate limits are now described as account defaults
  that a model, service tier or organization configuration can change; the
  figures are unchanged (#1198).
- SambaNova: docs.sambanova.ai can be read again, so its rate limits, Free Tier
  table and Preview-model note were re-read unchanged, and its
  OpenAI-compatibility quote is now registered (#1198).
- AI Horde keeps its 2026-11-25 verification: its main sources could not be
  read under the robots rules, so only its submit limits were re-read (#1198).
- Re-verified ElevenLabs, Entrim, Gladia and Inception (official
  pages only, read 2026-12-01): they move `last_verified` to 2026-12-01, and their
  data policies, flag quotes and the two terms flags were re-read (#1199).
- Inception: the Mercury API is winding down. It stays fully available through
  2026-12-28, and after that API requests stop being served. `free_tier` and
  `notes` now say so. `mercury-decide` is added to `models_free`, because the free
  credit is shared across all models (#1199).
- Gladia: the docs now give free accounts (the one-time €50 credit) 3 concurrent
  pre-recorded jobs and 1 live session. The 25 async / 30 real-time figures are
  the paid Self-serve defaults (#1199).
- ElevenLabs: "No credit card to sign up" is removed from `notes`, because no
  official page read states it. `notes` also says that the models page lists API
  concurrency limits for the Free plan (#1199).
- Inception: the `commercial_ok` check now quotes the terms' clause limiting use
  to "your own internal, personal use"; the value stays `null` (#1199).
- Google Gemini keeps its 2026-11-25 verification: its ai.google.dev docs now
  redirect to aistudio.google.com/docs, which renders only with JavaScript. Its
  stored values are kept, and the affected `field_checks` say why (#1199).
- Re-verified five of the entries last verified on 2026-11-25 (official pages
  only, read 2026-12-01): Infomaniak AI Services, Lemonfox.ai, Liquid AI,
  MegaNova AI and PLaMo API move `last_verified` to 2026-12-01. Their data
  policies, flag quotes and terms flags were re-read where the pages could be
  read (#1201).
- Liquid AI: `models_free` lists d1.2 instead of d1.1, which the models page now
  marks deprecated (#1201).
- OVHcloud AI Endpoints keeps its 2026-11-25 verification: the robots.txt of
  its site and docs hosts redirects in a loop, so its pages are left for a
  person to read in a browser (#1201).
- Re-verified Public AI, SEA-LION, SiliconFlow and Stability AI (official pages only, read 2026-12-01): all four move `last_verified` to
  2026-12-01, and their data policies and flag quotes were re-read (#1202).
- SiliconFlow: `rate_limits` now says that free models with dynamic rate
  limiting follow model load instead of fixed per-model limits (#1202).
- Public AI: the notes say that the model catalogue no longer lists Olmo,
  which the models page still uses in an example request (#1202).
- Re-verified five entries last verified on 2026-11-26 (official pages only, read 2026-12-01): AI21 Labs, Experiential Labs, Google
  Cloud Speech-to-Text and Google Cloud Text-to-Speech move `last_verified` to
  2026-12-01. Their flag checks, free limits and data policies were re-read, and
  no value changed (#1206).
- Experiential Labs now records both terms flags: its terms forbid using
  multiple accounts to circumvent usage limits or fees
  (`multi_account_forbidden: true`) and circumventing usage or rate limits
  (`limit_circumvention_forbidden: true`). Its billing docs moved to
  docs.experientiallabs.ai/kb/credits-and-billing, and the sources follow (#1206).
- Fireworks AI keeps its 2026-11-26 verification: its terms are a PDF that the
  host's robots.txt disallows, so the terms-based flags were not re-read. Its
  pricing, billing FAQ, account quotas, quickstart and privacy policy were
  re-read and are unchanged (#1206).
- Re-verified Google Cloud Vision, Hugging Face, IBM watsonx.ai, Kilo Gateway,
  LlamaParse and Nanonets against their official pages (read
  2026-12-01); all six move `last_verified` to 2026-12-01 (#1207).
- Kilo Gateway now records both terms flags: its terms bar more than one
  account per person or entity (`multi_account_forbidden: true`) and name no
  usage or rate limit to circumvent (`limit_circumvention_forbidden: null`) (#1207).
- Hugging Face and IBM watsonx.ai: notes that no official page states any more
  are removed (the Custom Provider Key remark; IBM's fine-tuning, "never
  expires" and ~$1 hold claims). IBM's notes now follow its plans page and
  account FAQ (#1207).
- Hugging Face's sign-up page and Nanonets' API reference could not be read by
  script; their checks keep their earlier dates and say why (#1207).
- Re-verified Netlify AI Gateway, Nutrient, OCR.space and Photoroom
  (official pages only, read 2026-12-01): they move
  `last_verified` to 2026-12-01. Their data policies, flag quotes and the two
  terms flags were re-read, and no value of a flag changed (#1209).
- Nutrient: its pricing FAQ now says existing credits plans see "Nothing yet"
  change and that users will be told when they can move to the new plans, so
  `free_tier` and `notes` no longer say those plans continue unchanged (#1209).
- Netlify AI Gateway: the null `commercial_ok` and `card_required` checks now
  quote the acceptable use policy's reselling clause and the pricing FAQ's
  credit-card sentence (#1209).
- NVIDIA NIM keeps its 2026-11-26 verification: its catalogue on
  build.nvidia.com and its API Trial Terms on assets.ngc.nvidia.com are left to
  a person by robots rules. Only its docs.api.nvidia.com pages and the NIM page
  were re-read; its notes add the NIM page's "unlimited prototyping" sentence
  (#1209).
- Re-verification batch R8 (quotes in the pull request): Requesty, Retell AI, Rev AI, Rime, Runware and Sarvam AI re-read on their own pages; `last_verified` and every re-read `checked` moved to 2026-12-01 (#1208).
  - Sarvam AI (`sarvam-ai`): the published Pay as you go limits for Speech to Text (REST and realtime streaming) and Text to Speech (REST, HTTP streaming and WebSocket) are now 150 requests a minute each, and `glm5.3-flash` is listed among the 50-a-minute language models (#1208).
  - Retell AI (`retell-ai`): the 20 included concurrent calls are per account, with more at $8 per concurrent call a month; its notes add that each person can verify only one account for outbound-call KYC (#1208).
  - Requesty (`requesty`): its terms now give both terms flags, `multi_account_forbidden` and `limit_circumvention_forbidden`, each `true` with the provider's sentence (#1208).
- Re-verified Smallest.ai, Typhoon, Upstage, Vercel AI Gateway, Veryfi and Voyage
  AI (official pages only, read 2026-12-01): they move `last_verified` to
  2026-12-01, and their data policies, flag quotes and the two terms flags were
  re-read (#1211).
- Vercel AI Gateway: three ids of the `models_free` sample left Vercel's
  catalogue, so the sample was built again by the method in its `notes`
  (`bytedance/seed-2.1-turbo`, `elorian/glimpse` and `google/gemini-2.5-flash`
  replace `anthropic/claude-3-haiku`, `arcee-ai/trinity-large-thinking` and
  `bytedance/seed-1.6`). The zero-priced models it names are now
  `reflection/beam` and `reflection/beam-free` (#1211).
- Voyage AI: "one-time complimentary" is removed from `free_tier` and `notes`,
  because no official page says it. The pricing page makes the first tokens of
  each model free for every account (#1211).
- Typhoon: `notes` now says the terms give the user ownership of the Output,
  instead of "SCB claims no rights in outputs" (#1211).
- Veryfi: `notes` records that the pricing page ("Up to 100 docs / mo") and
  the FAQ on API plans ("Free plan includes 100 Documents in total") still
  disagree. The Starter API terms page still answers 404 (#1211).
- Upstage, Vercel AI Gateway and Veryfi: the `openai_compatible` sources point
  to the pages their old addresses now redirect to (#1211).
- Re-verified W&B Inference and Z.ai (official pages only,
  read 2026-12-01): both move `last_verified` to 2026-12-01. Their data
  policies and flag quotes were re-read and found unchanged (#1210).
- Z.ai: "on a permanent basis" is removed from `free_tier` and "permanently"
  from `best_for`, because the pricing page lists the three Flash models as
  Free without saying for how long (#1210).
- Tools: the scripts that read provider pages (`source-watch`,
  `verify-quotes`, `quotes:add`, `check-sources`, `reverify`) now obey
  `robots.txt`. Each asks for it once per site and run, through the same
  public-URL transport and with the user-agent it reads pages with, checks the
  exact path and query before requesting a page, and checks every redirect hop
  through a new `beforeHop` hook of `scripts/lib/public-fetch.mjs`. A new pure
  parser, `scripts/lib/robots.mjs`, follows RFC 9309 (groups, longest match,
  a tie allows, `*` and `$`). `source-watch` and the monthly routine (which
  now passes `--robots=rfc9309` to `verify-quotes` and `check-sources`) follow
  RFC 9309 under their own names; run by a person or an agent, the scripts are
  stricter (only 404 and 410 mean "no rules"; 401, 403, 429, a challenge or
  an HTML page instead of rules, a group naming an AI assistant's or a
  generic client's user-agent that disallows the page, or `ai-input=no` in a
  `Content-Signal`, means the page is not requested). A page that may not be
  requested is reported as `person_only` with the rule that applies, never as
  a missing quote, a dead link or a fetch error, and does not fail the
  monthly checks. In `verify-quotes --json`, a `person_only` result also
  carries `detail`, the rule that applies, and `observed_page_sha256: null`.
  A `robots.txt` that does not answer or answers 5xx is not
  `person_only`: the page is not requested and each script reports it as a
  page it could not read, with a reason that says `robots.txt` was not read.
  Patterns are compared piece by piece, with no regular expression built from
  a site's file. `reverify` now sends
  `free-llm-api-hub-reverify/1.0 (+https://github.com/pacocartones/free-llm-api-hub)` (#1195).
- Updated Scaleway's data-policy source to its canonical privacy documentation URL (#1219).
- Berget AI: `rate_limits` now gives the Trial plan's published limit, 75
  requests per minute shared per account, from the plan comparison on its
  pricing page (#1258).
- Source addresses that moved now cite the page they redirect to:
  AssemblyAI's billing docs, Cartesia's pricing and terms, Pinecone
  Inference's FAQ, API reference and billing docs, and Speechify's
  quickstart and docs home. Values and dates are unchanged, except Cartesia's
  data-policy date, whose two quotes were re-read on the new terms address
  (#1258).
- Twelve null flags of Berget AI, Cloudflare Workers AI, Groq, Jina AI,
  Mixedbread, OpenRouter, Pinecone Inference, Speechify and Speechmatics stay
  `source_silent`; their notes now quote the sentence that bears on them and
  say why it does not settle the flag (#1258).
- The `/take` bot no longer assigns an issue labelled `tracker`: it replies that trackers are commented on, or that one of the tasks they link to can be taken, as CONTRIBUTING.md says (#1274).
- `npm run validate` warns, without failing, when a URL in `notes` is on a domain none of the provider's structured sources use (#1222).

### Removed

- The website's code, assets and site-only workflows (`pages.yml`, `lighthouse.yml`, `screenshots.yml`) are no
  longer in this repository. The dataset, the files of `/api/v1/`, the MCP server and the maintenance tooling stay.
  `npm run build` now runs `npm run dataset` and then `npm run repo-docs`; `npm run og` and `check-og` are gone, and
  `npm run check-live` checks the live sitemaps without reading a local copy. Website pull requests are no longer
  accepted here; contributions to the data and the tooling stay MIT (#1280).

## [2.15.0] — 2026-12-04

Thirty-four providers join the dataset and Novita AI leaves it (62 → 95),
among them Amazon Bedrock, OCI Generative AI, BytePlus ModelArk, three Google
Cloud APIs, Azure Speech and Document Intelligence, Stability AI, Gonka Broker,
Synap and several OpenAI-compatible gateways. All 34 are verified. Poolside,
which was already listed, is now `verified: false` until its hosted free access
is confirmed, so 94 of the 95 providers are verified (#707). Every yes/no flag that
holds a value now has a receipt: a new optional `field_checks` object records
the page and day it was read and, for all but two values, the provider's own
sentence; a flag that stays `null` records why (not stated, needs an account,
or two official pages disagree) in every case but one. `npm run validate`
enforces it. Several flags seeded without a source are now `null`, so filters
that treated them as known may return fewer rows. Official model catalogues
(`models_url`) go from 3 to 50 providers and prompt data policies
(`data_policy`) from 37 to 71. Other additive fields in `/api/v1/`:
`published_speed`, `anonymous_access`, `keys_url` and `keys_url_source`. New
files: `/api/v1/status.json` (freshness per provider) and
`/api/v1/opencode.json` (an OpenCode configuration fragment). The published API
schema now accepts fields added within v1, so clients that validate against an
older copy of `/api/v1/schema.json` should refresh it (#760). The site moves to the
warm "Cálida" brand. It adds "Find my free API", one page per model and model
family, answer-first provider and compare pages, provider badges, an Atom feed,
`/not-free/`, `/embed/`, `/quality/`, `/contributors/`, a monthly changes
report and long-form guides, including one for integrators. Provider pages are
now titled by the question people ask ("Is the Groq API free? Yes: …, checked
<date>"), and each has a Markdown twin.

No breaking changes.

### Added

- Amazon Bedrock: AWS Free Tier credit for new customers ($100 at sign-up plus up to $100 more, up to 6 months), usable on Bedrock's OpenAI-compatible Chat Completions API; a payment method is not required for most new customers (#956).
- OCI Generative AI: Oracle Cloud Free Trial credit ($300 for up to 30 days), usable on Grok, Gemini, Llama, Cohere and gpt-oss models through an OpenAI-compatible endpoint; most users need a phone number and a credit card (#956).
- Azure Speech in Foundry Tools, Free F0 tier (`azure-speech`): a permanent
  monthly allowance of 5 audio hours of real-time speech to text, 0.5 million
  neural text-to-speech characters and 5 audio hours of speech translation.
  F0 allows one concurrent real-time transcription and 20 text-to-speech
  transactions per minute. An Azure account needs a phone number and a
  non-prepaid card for identity verification, which is not charged. Real-time
  audio and text are not stored. `commercial_ok` stays unknown
  (`source_silent`). Checked 2026-11-25, agent-assisted (#755).
- Lemonfox.ai (`lemonfox`): a free first month on the $5/month plan, with 10
  million credits for OpenAI-compatible speech to text (Whisper large-v3), text
  to speech, an LLM chat API (DeepSeek V4 Flash, MiMo V2.5 Pro) and image
  generation. Whether the trial needs a payment method is not public, so
  `card_required` stays unknown (`needs_account`). The homepage says data is
  deleted right after processing. Checked 2026-11-25, agent-assisted (#755).
- Berget AI (`berget-ai`): a one-time €5 starting credit on the Trial plan of a
  Swedish, OpenAI-compatible open-model API. A card is required at sign-up but
  nothing is charged, and continued access needs a plan from €25 a month.
  Berget says it keeps no prompt data and does not train on it. Checked
  2026-11-26, agent-assisted (#903).
- Netlify AI Gateway (`netlify-ai-gateway`): the Free plan's 300 monthly
  Netlify credits can pay for model calls through the gateway at 180 credits
  per $1 of usage (at most about $1.67 a month), with a 90-credit-per-minute
  limit. Keys and base URLs are injected into Netlify Functions, and a
  production deploy is needed first. The gateway does not store prompts or
  outputs. Checked 2026-11-26, agent-assisted (#903).
- BytePlus ModelArk (`byteplus-modelark`): a one-time free inference quota for
  new BytePlus users of 500,000 tokens per model, counted separately for each
  model and shared across the primary account, on the OpenAI-compatible
  `https://ark.ap-southeast.bytepluses.com/api/v3` (Seed, DeepSeek, GLM and
  other models). It covers online token-billed inference only. An account that
  has not activated model services can turn on Free Tokens Only mode, which
  pauses the service instead of billing once the free tokens are used up. The
  campaign terms require enterprise information, allow one redemption per
  account and say the quota may have a validity period. Card, phone,
  commercial use and the prompt data policy are not stated on the pages that
  could be read. Checked 2026-11-27, agent-assisted (#1072).
- Bytez (`bytez`): an ongoing Free plan with $1 in credits refreshed every 4
  weeks, usable on open models up to 7B parameters (one concurrent request) and
  on closed models from OpenAI, Anthropic, Google, Mistral and Cohere at the
  provider's price plus 2% (10 requests per second). Each grant expires 4 weeks
  after it is issued. The chat endpoint is OpenAI-compatible. No terms of
  service or privacy policy are published, so `commercial_ok` and the data
  policy stay unknown. Checked 2026-11-25, agent-assisted
  (#790).
- Liquid AI (`liquid-ai`): a one-time $2 API credit for every new organization
  on Liquid Console, for its own LFM and d1 models, through an
  OpenAI-compatible API. The console calls it a limited-time offer. The terms
  allow use for internal business purposes and to operate applications, and
  let Liquid train on prompts and outputs. Checked 2026-11-25, agent-assisted
  (#790).
- Public AI Inference Utility (`public-ai`): a one-time $2 starter credit for
  every new account on a nonprofit, OpenAI-compatible gateway to public and
  sovereign open models (Apertus, SEA-LION, Olmo, Bielik), at 100 requests per
  minute per key on the Free tier. Checked 2026-11-25, agent-assisted (#790).
- Gonka Broker: at least 1M tokens of any model every calendar month (renewed on the 1st) on its OpenAI-compatible API to the Gonka decentralised GPU network, with no credit card; free-tier requests are rate-limited for fair use (#1015).
- Moark (Gitee AI): 100 free API calls a day per account across its Model Square models with the free trial access token, through an OpenAI-compatible API; the docs are in Chinese and sign-in is with a Gitee account (#1015).
- Morph: a Free plan with 200 requests a month to its coding-agent models (Fast Apply, WarpGrep and Compact); its chat models are prepaid (#1015).
- Google Cloud Text-to-Speech (`google-cloud-tts`): a permanent monthly free
  usage limit of 4 million characters each of Standard and WaveNet voices and 1
  million characters each of Chirp 3: HD, Neural2, Polyglot and Studio voices.
  Gemini-TTS has no free usage. The pricing page says billing must be enabled,
  so `card_required` is true (stated). Checked 2026-11-26, agent-assisted (#942).
- Google Cloud Speech-to-Text (`google-cloud-stt`): 60 free minutes of audio a
  month on the V1 API; the V2 API has no free minutes. Checked 2026-11-26,
  agent-assisted (#942).
- Google Cloud Vision API (`google-cloud-vision`): the first 1,000 units a month
  free for each feature, OCR included. Checked 2026-11-26, agent-assisted (#942).
- Inception (`inception`): a one-time grant of 100 million free tokens for
  every new account, shared across the Mercury diffusion LLMs (Mercury 3, 2.5,
  2 and Edit 2), with no payment details. The API is OpenAI-compatible and the
  Free Tier allows 1,000 requests per minute. No official page states an
  expiry. By default the terms let Inception train on API submissions; this
  can be switched off in the account settings. `commercial_ok` stays unknown
  because the terms do not address it. Checked 2026-11-25, agent-assisted
  (#741).
- Aion Labs (`aion-labs`): an ongoing free tier of 15 requests per minute and
  20,000 tokens a day on its roleplay and storytelling models, through an
  OpenAI-compatible API. API keys activate only after verifying a payment
  card, which is never charged. It is an EU provider; its terms allow
  commercial use and say prompts and outputs are not used for training, and
  its privacy policy says they are not stored. Checked 2026-11-25,
  agent-assisted (#741).
- MegaNova AI (`meganova`): an ongoing daily free quota of 50 requests per
  model at Tier 1 (free registration, no card) on selected models, among them
  its Manta Mini and Flash, Mistral Small 3.2, community roleplay fine-tunes,
  Qwen3 embeddings and the BGE reranker. Tier 1 allows 60 requests and 200,000
  tokens per minute, through an OpenAI-compatible API. `commercial_ok` stays
  unknown, recorded as `sources_disagree`: the site terms limit free modules
  to evaluation and interactive use, while the free-quota page mentions
  lightweight production use. Checked 2026-11-25, agent-assisted (#750).
- SEA-LION API (`sea-lion`): AI Singapore's free proof-of-concept API for its
  Southeast Asian-language models (instruct, reasoning, guard and embeddings),
  rate-limited to 10 requests per minute per user, through an
  OpenAI-compatible API. Its FAQ says the free API is not designed for
  production workloads, so `commercial_ok` is `false`. Checked 2026-11-25,
  agent-assisted (#750).
- Nscale: $5 of free credit for every new account on its OpenAI-compatible serverless inference API; a payment card is asked for only to buy more credit, and Nscale says it does not log or train on request or response content (#966).
- Lightning AI Model APIs: up to 40 million free tokens to start (the Free plan lists up to 30 credits) across open and closed models under one OpenAI-compatible key; no credit card to start (#966).
- Azure Document Intelligence (Free F0): 500 pages free every month for OCR, layout and prebuilt document models, 1 analyze transaction per second and the first two pages of each request; an Azure account needs a phone number and a card (#966).
- Reducto: $150 in free usage on the pay-as-you-go Standard plan for its document parsing and extraction APIs (#966).
- PLaMo API (`plamo`): an ongoing Free plan from Preferred Networks at 0 yen
  per token for PLaMo 3.0 / 3.1 Prime and PLaMo 3.0 Fin Beta, with usage and
  rate limits (20 requests per minute per tenant for the Prime family; Fin
  Beta 50 requests per user per 24 hours). The API is mostly compatible with
  the openai library. The terms limit use to residents of Japan and Japanese
  corporations, and on the Free plan prompts and outputs are stored and used
  for training. Checked 2026-11-25, and its limits again on 2026-12-01,
  agent-assisted (#816, #1203).
- Entrim (`entrim`): a one-time $10 credit for new users of a Slovenian,
  OpenAI-compatible open-model API, claimed after a temporary $1 card
  authorization hold. The credit expires 14 days after it is granted unless
  you top up. Entrim says it does not train on prompts or outputs. Checked
  2026-11-25, agent-assisted (#816).
- Infomaniak AI Services (`infomaniak`): one million free credits to test
  Infomaniak's Swiss-hosted, OpenAI-compatible open-model APIs for one month.
  A payment card must be registered. Infomaniak says queries are neither
  recorded nor used for training, and that apps built on the service can be
  monetised. Checked 2026-11-25, agent-assisted (#816).
- Regolo.ai (`regolo`): a 30-day free trial for new subscribers with access
  to all Core chat models, capped at 1M tokens per day, with no credit card.
  It is an EU provider with an OpenAI-compatible API, and it states that it
  does not retain, log or reuse prompts. The trial can be used once per
  subscriber; `commercial_ok` stays unknown because the terms regulate resale
  per plan and do not name the free plan. Agent-assisted check (#714).
- Google Gemini Enterprise Agent Platform, express mode
  (`google-agent-platform-express`, formerly Vertex AI express mode): a
  90-day free tier with an API key and no billing information, only for
  developers with a @gmail.com account who are new to Google Cloud. It is a
  different product from the Gemini API in AI Studio (`google-gemini`). The
  Gemini 2.5 models have 10 requests/min each and the Gemini 3.x models are
  listed as "Dynamic". The data policy comes from the platform-wide
  zero-data-retention page, which does not say whether it covers
  express-mode free-tier accounts. Agent-assisted check (#714).
- Requesty (`requesty`): a UK AI gateway whose free plan gives the models it
  lists as free at $0 per token, 200 requests a day and 20 a minute per
  organization, with no credit card, through the OpenAI-compatible
  `https://router.requesty.ai/v1`. On the free plan Requesty may train its own
  routing models on requests to models it labels Training Permitted Models,
  whose providers train on them too. Checked 2026-11-26, agent-assisted (#936).
- Kilo Gateway (`kilo-gateway`): the API gateway behind Kilo Code serves its
  `:free` models at no cost, even without an account (200 requests an hour per
  IP address), through the OpenAI-compatible
  `https://ai-gateway.kilo.ai/api/v1`. Kilo warns that its Auto Free router may
  send prompts to providers that log them and use them to improve their
  services. Checked 2026-11-26, agent-assisted (#936).
- Experiential Labs (`experiential-labs`): the Free plan of a US AI gateway
  gives 1M tokens a day shared across GPT-6 Luna, DeepSeek V4.1 Flash and the
  Clef decision endpoint (10 requests a minute), after a refunded $1 card
  verification. Free-plan prompts and outputs go into its Data Licensing
  Program: after de-identification they can be used to train AI models and
  sold to third parties. Checked 2026-11-26, agent-assisted (#936).
- Stability AI Platform API (`stability-ai`): a one-time grant of 25 free
  credits for a new account created with Google sign-in (1 credit = $0.01,
  about $0.25), enough for 8 Stable Image Core images. The credits work across
  the image generation, editing, upscaling, 3D and Stable Audio services. The
  API allows 150 requests every 10 seconds. The FAQ allows commercial use of
  API outputs. The terms let Stability use inputs and outputs to train its models
  unless you opt out (a toggle in the Platform API account settings). The terms say
  unused service credits expire one year after issuance. Whether the credits
  need a card or a phone is not stated (`source_silent`). Checked 2026-11-25,
  agent-assisted (#805).
- Synap by Linkrra (`synap`): a free tier on `qwen3-coder-30b` with no card,
  100,000 tokens and 50 requests a day for the first 7 days after sign-up, then
  50,000 tokens and 10 requests a day (10 a minute per key, reset 00:00 UTC),
  through the OpenAI-compatible `https://synap402.com/v1`. The free tier page
  says that tier runs only on GPUs dedicated to the model in its
  independent-operator network and never falls back to an upstream or
  third-party model. The privacy policy's broader clause still lets a request
  go to a zero-data-retention upstream provider when capacity is short. The
  privacy policy says API prompts and completions are not retained or used for
  training. Commercial use is not stated in the terms. Checked 2026-11-27,
  agent-assisted (#1035, issue #694). Thanks @weare-linkrra.
- "What other sources get wrong" on the provider pages of Cerebras, Google
  Gemini and Groq: the stale figures assistants still repeat (Cerebras "1M
  tokens per day, free", Gemini "1,500 requests per day", Groq "14,400
  requests per day, with Llama 4"), each next to the current value with its
  quote or field, source and date. The claims live in
  `data/stale-claims.json` (claim, where it was seen, the day it was noted,
  the evidence); the build refuses an entry whose provider, quote or field it
  cannot resolve (`scripts/lib/stale-claims.mjs`,
  `scripts/stale-claims.test.mjs`) (#1030).
- `llms.txt` now opens with the dataset date and provider count and follows the
  llms.txt layout more closely: a "Start here" section (`/find/`, `/best/`,
  `/not-free/`, `/compare/`), the dataset pages (`/api/`, `/quality/`,
  `/embed/`, methodology), the guides, the collections, the credit programs
  and one line per provider with its free type, its limits in one line, its
  page and its Markdown version (#901).
- Every provider page has a Markdown version at `/p/<slug>.md`, built from the
  same record: the "is it free" answer, the limits, the flags with the pages
  read and the date, the quickstart and the links. It names `/p/<slug>` as its
  canonical page and is not listed in `sitemap.xml` (#901).
- Every provider page advertises its Markdown version in `<head>` with
  `<link rel="alternate" type="text/markdown">`, so an agent on the HTML page
  finds `/p/<slug>.md` (#1012).
- Every fact on a provider page has a stable anchor to cite it by:
  `#card`, `#phone`, `#commercial` and `#openai` join `#is-it-free`,
  `#limits`, `#quickstart`, `#data-policy` and `#faq`. A link to a fact inside
  the closed "What you need to start" box opens it (#1012).
- `/p/<slug>.md` opens its answer with the same answer-first sentence as the
  HTML page, cites the official docs and the verification day next to the
  provider's own words on limits, lists the anchor of each fact under
  "Cite a fact", and names the publisher (Tweakeo, Inc.), the creator
  (Paco Cartones) and the repository (#1012).
- `llms.txt` names the publisher, the creator and the repository at the top,
  says which anchors each provider page carries, and has an "API files"
  section linking the static JSON files and the CSV (#1012).
- A "no account needed" collection (`collections/anonymous-access.md` and
  `/collections/anonymous-access`): providers whose own page says the API can
  be called with no account, each row quoting that sentence and the day it was
  read. It rests on a new optional `anonymous_access` object (`source`,
  `checked`, `quote`, optional `note`), validated like `no_expiry`. First
  entries: AI Horde (shared anonymous key `0000000000`) and OVHcloud AI
  Endpoints, whose note records that the same page also says a key is needed
  in each request (#731, issue #182).
- Copy-paste examples on the [API page](https://freellmapihub.com/api/#examples)
  and in `docs/api.md`, for `providers.json`, `status.json`, `providers.csv`
  and `llms.txt`, in curl, JavaScript (fetch, no dependencies) and Python
  (standard library only): ongoing free tiers with no card, providers that are
  fresh and free now, OpenAI-compatible base URLs, the provider with the
  highest daily request limit for a model, no-card commercial providers from
  the CSV, and every provider's Markdown page from `llms.txt`. Both places are
  generated from `scripts/lib/api-examples.mjs`, and
  `scripts/api-examples.test.mjs` runs every snippet against the built files
  with no network, checking that the languages print the same lines. The API
  page also points to the MCP server in `packages/mcp`, which runs from a
  checkout and is not published on npm (#944).
- `/api/v1/opencode.json`: a generated OpenCode configuration fragment for the
  verified OpenAI-compatible providers with a known base URL and key variable,
  the same set as `litellm.yaml`. It follows OpenCode's documented custom
  provider format (`providers`, `package:
  "@opencode/ai/providers/openai-compatible"`, `settings.baseURL`, a `models`
  map), uses provider IDs `fllmh-<slug>` so it never collides with a provider
  OpenCode ships, names each one "<name> (free tier)", lists the sampled free
  models and reads keys only as `{env:<env_key>}`. OpenCode's schema rejects
  unknown fields, so the dataset version and each provider's `docs_url` are in
  the companion `/api/v1/opencode.meta.json`. Both are registered in
  `index.json`, listed on the API page and described in `docs/api.md`;
  generated by `scripts/lib/opencode-config.mjs` and tested in
  `scripts/opencode-config.test.mjs` (#1148).
- Every provider now has an *aura*: a fan of radial bars drawn from its own record at build time. Each colour sector is
  a modality it serves, bars that grow from the centre mean an ongoing free tier and an outer crown only a trial, a
  dashed circle means its docs leave a production flag unsaid, and it fades when the last check is over 30 days old.
  The fan's rotation and bar lengths come from the provider's slug, so each aura is its own. It leads each row of the
  explorer and sits at the top of each provider page with its reading in words; the methodology explains how to read it (#845).
- The verified date is now a *receipt*: a perforated ticket on the provider page ("✓ | Verified 24 Nov 2026 · 7
  sources") and a flat pill in the explorer ("Verified · 24 Nov 2026 · 7 sources"). Both link to the page the entry was
  checked on and show the quoted sentence on hover; "N sources" counts the distinct pages behind the entry. Due and
  stale entries keep their own mark and a dashed border (#845).
- New brand mark: the hub's own aura, in the header, the favicon, the app icons and `assets/logo-*.svg` (#845).
- An Atom feed of provider changes at `/changes.atom`: one entry per ISO week,
  built from the same projected weeks as `api/v1/changes.json`, with tag-URI
  ids that never move and every date taken from the data. Every page, the home
  page and `/changes/` included, advertises it with a
  `<link rel="alternate" type="application/atom+xml">` next to the RSS feed.
  `scripts/changes-feed.test.mjs` checks it against the essentials of RFC 4287 (#957).
- `/changes/` opens with an answer-first summary of the latest week with a
  change: how many providers changed, how many ongoing free tiers ended and how
  many providers were added, then the changes provider by provider, with "not
  stated" for an unknown value (#957).
- Every static comparison page (/compare/<a>-vs-<b>/) answers "<A> vs <B> free tier" right under its title, built only
  from the data: what each side gives for free (published limits or the free-tier wording), when to pick which (only
  where both records hold different values: ongoing tier or trial, higher limits in the same unit, card, phone,
  commercial use, training on prompts, OpenAI compatibility), the flags side by side and the day each record was
  verified. A field the dataset leaves null reads "not stated" and never decides the pick (#955).
- Every static comparison page has a four-question FAQ (which free tier, card and phone, commercial use, training on
  prompts), each answer citing the days its sources were read, mirrored word for word as FAQPage JSON-LD (#955).
- Compare pages link the provider's official model catalogue under the free-model sample when one is recorded (#869, issue #705). Thanks @mananbharti.
- `/contributors/`: everyone whose work was merged, credited from the git
  history by GitHub handle (commit authors and co-authors, including commits
  carried over from forks), with their number of merged contributions, first
  contribution and kinds of work (data, site, docs, tests, CI). First-time
  contributors since the latest release are listed first, and the page points
  to good first issues and the contributing guide. `npm run contributors` now
  writes `data/contributors.json` and `CONTRIBUTORS.md` from the git history;
  the page builds from the committed file, without network. Linked from the
  footer, the sitemap, `llms.txt` and the README (#953).
- Published releases can be mirrored to a Hugging Face dataset and to Kaggle (a new
  version per release) by `mirror-dataset.yml`, with a generated dataset card that links
  back here and explains that `null` means unconfirmed. Each destination is skipped until
  its credentials are configured. GitHub stays the source of truth (#716).
- **`field_checks`: why a tri-state flag holds its value.** A new optional
  object on a provider records, for `phone_required`, `card_required`,
  `commercial_ok` and `openai_compatible`, the official pages read, the day,
  and either the provider's sentence (`stated`) or why the flag stays `null`:
  the pages do not say it (`source_silent`), only an account would tell
  (`needs_account`), or two official pages disagree (`sources_disagree`). A
  flag with no entry has no recorded check, which is never "no". It is
  additive in `/api/v1/` (documented in `docs/api.md`); the CSV does not
  carry it. Provider pages and comparisons show the reason and the day where
  they said "not confirmed", `/coverage/` splits each flag into open tasks
  and nulls resolved without an answer, and the MCP server adds
  `unconfirmed_reasons` and `excluded_unconfirmed_by_reason`. Stated quotes
  are registered in `data/quotes.json` as `field_sentence` entries
  (`npm run quotes:add -- <slug> --field <flag>`) (#719).
- "Find my free API" (`/find/`): six quick questions (what you build, card,
  phone, commercial use, no training on prompts, OpenAI compatibility) and a
  ranked shortlist with each provider's free allowance, published limits,
  flags, a "Get a free key" link when `keys_url` is recorded and a copyable
  Python quickstart. Every answer is one of the explorer's filters and the
  order is its Recommended sort; a requirement that is not confirmed never
  counts as yes and is listed apart. Answers live in the URL hash
  (`/find/#use=chat&card=no`), so results are shareable. Linked from the home
  hero, the Providers menu and the guides hub, listed in the sitemap, measured
  by the Lighthouse gate, and reported as `wizard_complete` only with analytics
  consent. Agent-assisted (#817).
- Product events for the optional Google Analytics, sent only when a visitor
  has allowed the analytics category: clicks to a provider's own pages, copied
  snippet kinds, explorer filters, sorting and searches (cut to 60 characters,
  sent after a pause in typing), comparisons and collections viewed, and data
  file downloads. No parameter carries personal data. Provider pages and static
  comparisons mark their outbound links with `data-provider` and `data-link`.
  The event names and the recommended key events are listed in
  `docs/architecture.md`; the privacy page describes them (#718).
- `keys_url` and `keys_url_source`: the provider's own page where a signed-up user creates an API key, as the provider's docs link it, and the docs page that links it. Provider pages show a "Get a free key ↗" button between the free limits and the quickstart when it is set; a click is an `outbound_provider_click` with `link_type: "keys"` (only with analytics consent). Filled for 16 providers from their official docs (checked 2026-11-25): Google Gemini, Groq, OpenRouter, Cloudflare Workers AI, Cohere, Hugging Face, SiliconFlow, Z.ai, SambaNova, Vercel AI Gateway, ModelScope, Fireworks AI, Alibaba Model Studio, Upstage, Inception and Typhoon. Additive within `/api/v1/`; the CSV columns are unchanged (#810). Agent-assisted.
- A `repo_click` product event for the optional Google Analytics, sent only with analytics consent, when a visitor follows a link to the project's GitHub repository, with where the link sits (`header`, `footer`, `contribute` or `content`). The privacy page mentions it (#810). Agent-assisted.
- The site now shows a first-party GDPR consent banner, and Google Analytics 4
  loads only for the categories a visitor allows. Every page offers "Accept
  all", "Reject all" and "Customize", with two independent categories, both
  off by default: analytics, and advertising & personalised measurement
  (Google signals). The choice is remembered in local storage and reopened
  from "Cookie settings" in the footer. Nothing loads from Google until a
  category is allowed; Consent Mode v2 starts with everything denied and
  grants only what the visitor chose. The privacy page describes the
  processing. Analytics is switched on by the repository variable
  `GA_MEASUREMENT_ID`; without it the site ships no analytics code and no
  cookies (#710).
- Free GPU compute: Paperspace Gradient Notebooks (DigitalOcean) added to
  `data/gpu-compute.json`. DigitalOcean's docs state a free GPU plan for
  Notebooks, with six-hour sessions and one running notebook at a time on the
  free tier; credit amount, expiry and card requirement are not stated. Agent-assisted check (#706, issue #317).
- Three long-form guides that each rank one structured field, in the "how to choose" section of the
  [guides hub](https://freellmapihub.com/guides-and-collections/):
  [Free LLM APIs with the highest rate limits](https://freellmapihub.com/guides/free-llm-api-highest-limits)
  ranks the free text LLMs by their structured `free_limits`, one table per unit (requests per day, per minute and
  per second, tokens per day, per month), never converting one unit into another, and lists every free text LLM
  with no structured figure as "not stated" with its published limits in the provider's words;
  [The strongest free LLM APIs, by Arena rating](https://freellmapihub.com/guides/strongest-free-llm-api) ranks the
  free text LLMs with a rated free model by the public LMArena rating behind `model_tier` (rating, 95% interval,
  votes, tier and snapshot date), names the unrated ones and says the rating measures preference, not capability;
  [Free APIs for open models](https://freellmapihub.com/guides/free-open-source-llm-api) lists the providers whose
  free-model sample names a Qwen, Gemma, DeepSeek, Llama, GPT-OSS or GLM model, with the exact IDs, using the
  model-family pages' own rule and linking each family page. Each has a shortlist table, a FAQ whose `FAQPage`
  JSON-LD is the visible text, a gotchas section and links to the provider pages, a collection, `/compare/`,
  `/find/` and `/not-free/`. Every number, list and pick is computed from `data/providers.json` at build time
  (`scripts/lib/long-guides.mjs`). Agent-assisted (#947).
- Home page: a six-question FAQ below the provider table ("Is there a free LLM
  API?", highest limits, no credit card, commercial use, OpenAI-compatible, how
  fresh the data is). Every count, provider name and date in an answer is built
  from `data/providers.json` at build time (providers are named in the hub's
  recommended order, the table's order); an unrecorded value is counted as
  "not stated". The same answers feed a FAQPage node in the home page's JSON-LD
  `@graph`, so the visible text and the structured data are the same string
  (`scripts/lib/home-faq.mjs`, `scripts/home-faq.test.mjs`) (#998).
- IndexNow: after each verified deploy, `pages.yml` sends the URLs whose
  sitemap entry is new or has a new `lastmod` to `api.indexnow.org`, which
  shares them with Bing, Yandex and the other participating engines. The list is
  capped at 100. The key file is served from the site root. The step is best
  effort and can never fail the deploy. See `docs/architecture.md` (#721).
- A guide for people who build routers, gateways or tools on API v1
  (`docs/integrators.md`): which files to read and how to poll them, what
  `null` ("not stated"), the four yes/no flags, `commercial_ok: "conditional"`,
  `freshness` and `free_now` mean, how to treat provider terms, use and
  attribution, and what stays stable in v1. Two small examples, in Python and
  TypeScript, make conditional requests; the test suite runs them (#1140).
- `llms-full.txt` gives each provider with a recorded `data_policy` a
  "Prompt data policy" line: whether it trains on prompts (yes, no or not
  confirmed, as on `/data-policy/`), its retention, and the source page and
  day. A provider without a `data_policy` gets no line (#807, issue #745). Thanks @AyhamJo7.
- Three long-form guides under `/guides/`:
  [Free alternatives to the OpenAI API](https://freellmapihub.com/guides/openai-api-alternatives) (what to switch
  to for chat, embeddings, speech, vision and OCR, with each provider's `base_url`, published limits and check
  date), [How to choose a free LLM API for production](https://freellmapihub.com/guides/choose-free-llm-api-for-production)
  (a six-point checklist: commercial use, limits, data policy, signup, expiry and freshness, and what a `null` flag
  means) and [Free LLM and AI APIs with no credit card and no phone number](https://freellmapihub.com/guides/free-llm-api-no-credit-card-no-phone)
  (every such provider with its catch). The copy is editorial; every number, limit, flag, date and provider list in
  it is computed from `data/providers.json` and `data/not-free.json` at build time (`scripts/lib/long-guides.mjs`),
  so the pages follow the data. Each has a FAQ (`FAQPage` JSON-LD), its own social image, and is on the Guides &
  Collections hub, in the sitemap and in `llms.txt`; related collections and provider pages link to them.
  Agent-assisted (#808).
- MCP server: ready for its first npm publication as `free-llm-api-hub-mcp` 0.2.0, with `npx` setup for Claude Desktop, Claude Code and Cursor in the package README and a one-time, manually run workflow for the first version (later versions keep the tag-driven trusted-publishing release) (#1006).
- **MCP server 0.2.0 (`packages/mcp`, not published by this change): provider status and "Is it free?".** A
  `get_provider_status` tool reads `/api/v1/status.json` for one provider or all of them (last verified, freshness
  against the 60/90-day SLA, `free_now`, last change). `search_providers` and `get_provider` add a `freshness` field
  when `status.json` is available and comes from the same build. An `is_free` tool answers "Is <provider> API free?"
  with the provider page's own sentence, "not stated" for a null field, and the day each fact's source was read; a
  test keeps its wording identical to the site's. New optional local override `--status` / `FLAH_STATUS`. No existing
  tool name or output field changes (#940).
- Five more model-family pages under `/free-api/`: Mistral (Mixtral, Ministral, Magistral, Codestral, Devstral, Pixtral and Voxtral IDs count as Mistral), Kimi, MiniMax, Nemotron and Cohere Command (Command A and Command R). They are the open families with three or more verified providers listing them in their free-model sample that had no page; each has the same provider table, shortlist and "Report a mistake" links as the first six, and they are linked from the free model index, the open-models guide, the sitemap and llms.txt (#1024).
- One page per open model family at `/free-api/<family>/`, answering "Where can I use Qwen / Gemma / DeepSeek /
  Llama / GPT-OSS / GLM for free via API?": the six families listed by the most verified providers in the
  free-model samples when the pages were added (Qwen 14, Gemma 12, DeepSeek 10, Llama 8, GPT-OSS 8, GLM 8). Each
  page opens with a one-sentence answer that gives the count, the ongoing/trial split and the first three providers
  in the recommended order, then a table of the verified providers whose sample lists a model of the family: the
  exact model IDs (linked to their model page when one exists), the free limits, card, phone, commercial use and the
  last verification date, all from `data/providers.json`, with "Not stated" where a field is null. A short computed
  shortlist (no card and no phone, commercial use allowed, ongoing tier, OpenAI-compatible) follows. An ID that names
  two families belongs to the one it names first (`deepseek-r1-distill-qwen-32b` is DeepSeek). Pages carry a
  canonical URL, a title and description, `WebPage` + `BreadcrumbList` JSON-LD and the model-sample caveat; they are
  in the sitemap and `llms.txt` and linked from `/models/` while two or more verified providers list the family, and
  carry `noindex` otherwise (`scripts/lib/model-families.mjs`). The Lighthouse gate now also measures
  `/free-api/qwen/`. Agent-assisted (#922).
- One page per model, `/models/<model>/`, for every model in the providers'
  free-model samples. Each is titled "Free API for" and the model name. The same model listed under
  different deployment names (`openai/gpt-oss-120b`, `gpt-oss-120b`,
  `@cf/…`, `…:free`) shares one page; a different size, version, date,
  quantisation or base/instruct suffix never does, and any other merge needs a
  reviewed entry in `scripts/lib/model-keys.mjs`. Each page shows the exact ID
  every provider lists, the plan, limits with their source and date, the
  card/phone/commercial flags, a quickstart when the provider is
  OpenAI-compatible, and says that model lists are a sample, not part of the
  verified core claim. Only models listed by two or more verified providers
  are indexed and in the sitemap; the others carry `noindex`. `/models/` and
  the provider pages link to them (#711).
- A monthly changes report on [`/state/2026-11/`](https://freellmapihub.com/state/2026-11/): "Free LLM API changes —
  November 2026", with the three changes that matter most, the month in numbers against October, the providers added
  and removed (with the reason from `data/not-free.json`), what changed for existing providers, data policies, what
  we couldn't confirm and how the report is made. The prose comes from `content/state/2026-11.md`. Counts, lists of
  names and dates written as `{{key}}` are filled from the data at build time
  (`scripts/lib/monthly-report.mjs`), and an unknown placeholder fails the build. The report has `Article` JSON-LD,
  is marked on [`/changes/`](https://freellmapihub.com/changes/) and is an item in both change feeds (`changes.xml` and
  `changes.atom`). A value the provider doesn't state reads "not stated", as everywhere else on the site.
  Agent-assisted (#815).
- Every monthly `/state/YYYY-MM/` page with a month before it now also shows generated sections: the month against
  the month before in numbers, providers added and removed, data policies added or changed, and flags that moved to
  unknown with their recorded reason. December and later months get them with no file; a
  `content/state/YYYY-MM.md` adds the prose (see `content/state/README.md`) (#815).
- A [`/not-free/`](https://freellmapihub.com/not-free/) page: the APIs people expect to be free and are not, or
  stopped being free (OpenAI, Anthropic, xAI, Together AI, DeepInfra, Mistral, GitHub Models, Cerebras and the
  other removals). Each entry gives what people expect, what the provider's own page says (with the quote already
  recorded in `docs/sources.md` or `data/quotes.json`), the day it was read, and the closest free alternatives in
  the dataset with a shared modality. It has a FAQ (with `FAQPage` JSON-LD) and is in the sitemap, the footer, the
  guides and the comparisons. The README's "Notably NOT free" section and the page are now generated from one
  file, `data/not-free.json`, so they cannot drift (#787). Agent-assisted.
- A [`/embed/`](https://freellmapihub.com/embed/) page, "Use the data": a snippet generator for the widget (count,
  modality, category) with a live preview, the verified badge and each provider's badge, links to the JSON API,
  `providers.json` and `providers.csv`, and a Cite block (BibTeX and APA generated from `CITATION.cff` at build
  time). First-party script only. Linked from the footer, `/api/` and every provider page ("Embed this provider's
  badge") (#787). Agent-assisted.
- The same "Cite this dataset" block (BibTeX and APA from `CITATION.cff`) is also on
  `/api/` and `/quality/` (#868, issue #801). Thanks @playlikeboy.
- Pollinations.ai (`pollinations`): prompt data policy recorded (#1103, issue #744).
  Its privacy policy says prompts and outputs are not used to train or
  fine-tune models without explicit opt-in, and are processed transiently,
  with generated response caches typically kept up to 30 days. The
  no-training statement covers Pollinations itself: requests sent to an
  externally hosted community model follow that provider's own practices.
- Free GPU compute: Kaggle Notebooks (free P100 or TPU v3-8; 12-hour sessions, 9 for TPU), and notes on the Azure free account (no quota increases on trial subscriptions), Amazon SageMaker Studio Lab (closed to new customers), SaladCloud (no free trial) and Oracle Cloud Always Free (no GPU compute), each with the provider's own sentence (#1001).
- Every provider page answers "Is <Provider> API free?" right under its name, in one or two sentences built only from
  the data: ongoing free tier or one-time trial credit, the published limits (or the free-tier wording), credit card,
  phone verification and commercial use, and the day the record was verified. A field the dataset leaves null reads
  "not stated" (#927).
- Every provider page ends with a six-question FAQ (is it free, limits, credit card, commercial use, training on
  prompts, OpenAI-compatible base URL), each answer citing the day its source was read, mirrored as FAQPage JSON-LD (#927).
- `/embed/` now offers the per-provider badge as HTML as well as Markdown, like
  the "Verified providers" badge. Both snippets follow the provider picker and
  `?p=<slug>`; the provider name is escaped in the HTML `alt` text (#849, issue #828). Thanks @bardrop.
- Provider badge kit: every provider now has a small SVG badge served by the
  site at `/badge/<slug>.svg` (and `/badge/<slug>-dark.svg`), in the Cálida
  colours, that reads "Free tier" or "Trial credit" and the date of our last
  verification, e.g. "Free tier · verified 24 Nov 2026". The text comes from
  the dataset on every build. A generic "Listed on Free LLM API Hub" badge sits
  at `/badge/listed.svg`. The new `/badges/` page gives copy-paste Markdown and
  HTML per provider, linking to `/p/<slug>`, the rules (a badge reflects only
  our verification and is not an endorsement) and how to request a correction.
  Each provider page links to its badge below the FAQ. `/badges/` is in the
  sitemap and llms.txt (#954).
- More published speeds (agent-assisted, official pages read 2026-11-24),
  each the provider's own claim for a model of its free sample: Groq
  `qwen/qwen3.8-27b` ~450 tok/s (preview model, the page writes "~450+");
  SambaNova `gpt-oss-120b` over 700 tok/s per user (launch blog post of
  2025-09-08); Scaleway `gpt-oss-120b` and
  `mistral-small-3.2-24b-instruct-2506` above 100 tok/s (Serverless FAQ,
  given as an order of magnitude). Other providers surveyed publish no
  per-model figure for a free model, only relative claims, or attribute
  the figure to a third party, so they get no entry (#733, issue #606).
- **`published_speed`: the speed a provider publishes, with its words.** A
  new optional list on a provider records a speed figure only when the
  provider publishes it on its own site for a model of its free sample:
  `model`, `metric` (`output_tokens_per_second` or
  `time_to_first_token_ms`), `unit`, `value` exactly as written, the
  `qualifier` its words give (`exact`, `approx`, `at_least`, `up_to`),
  optional `conditions`, `plan_named`, `source`, `checked` and `quote`. The
  validator refuses a source off the provider's site, a figure the quote
  does not carry, a qualifier the quote contradicts, a figure attributed to
  a third party and a model outside `models_free`. Quotes are registered in
  `data/quotes.json` as `speed_quote` entries
  (`npm run quotes:add -- <slug> --speed`). Provider pages show a
  "Published speed" section, comparisons a "Published speed" row, and
  `llms-full.txt` a line; all say these are provider claims, not our
  measurement. Additive in `/api/v1/` (documented in `docs/api.md`); the CSV
  does not carry it (#728, issue #606).
- Published speeds (agent-assisted, official pages read 2026-11-24) for Groq
  (gpt-oss-120b, gpt-oss-20b), Cerebras (gpt-oss-120b, qwen-3.8-27b) and
  Sarvam AI (deepseekv4.1-flash-1017). No page states its figure for the
  free tier, and vendor figures are not comparable, so there is no
  "fastest" collection (#728).
- A public data quality page, [`/quality/`](https://freellmapihub.com/quality/): the verified share, freshness
  (fresh, due and stale, and the last verification by week with the day each week turns due), the four yes/no flags
  as answered, null with a recorded reason or not checked, the coverage of `data_policy`, `free_limits` and
  `models_free`, and the non-text ratio under both definitions (no `text` in `modalities`, and `is_text_llm: false`).
  Every number is computed from `data/providers.json` at build time and dated by the dataset's as-of day; tables
  only, no script. Linked from the footer and the methodology, in the sitemap and in the Lighthouse gate.
  Agent-assisted (#765).
- Every provider page ends its FAQ with "Something wrong on this page? Report a
  mistake": a plain link to the data-correction issue form
  (`.github/ISSUE_TEMPLATE/inaccuracy.yml`) with the provider's slug, the title
  and the page's URL already filled in, and a link to how corrections work. The
  hero is unchanged, and nothing is loaded from GitHub until the link is
  clicked. Each provider row of a model-family page (`/free-api/<family>/`) has
  the same link under its verification date. `scripts/report-mistake.test.mjs`
  checks every page, every row and the form's field ids (#999).
- Structured data names who publishes the site and the dataset: Tweakeo, Inc.
  (the copyright holder in `LICENSE`) as `publisher` and Paco Cartones
  (GitHub `pacocartones`, the author in `CITATION.cff`) as `creator`. The home
  page carries one `@graph` with the `Dataset`, a `WebSite` node, the
  `Organization` and the `Person`, each with a stable `@id`
  (`https://freellmapihub.com/#website`, `#dataset`, `#publisher`,
  `#creator`). Every other page that names the site or the dataset refers to
  the same `@id` with the same publisher and creator. No email address is
  published (#764).
- Provider pages' `WebPage` structured data carries `dateModified`, the
  `last_verified` date shown on the page (#764).
- `sitemap-index.xml` lists `sitemap.xml` and `sitemap-state.xml`, so the
  monthly `/state/YYYY-MM/` reports can be found from one submitted sitemap.
  The post-deploy smoke test checks that it is published. `robots.txt` is
  unchanged (#764).
- A freshness histogram: how many verified entries become due (day 61) and
  pass the 90-day SLA (day 91) in each of the next 16 weeks, with clustered
  weeks marked. It is in the weekly worklist (issue #4) and on the
  [data coverage](https://freellmapihub.com/coverage/#freshness)
  page. Agent-assisted (#766).
- README.md now opens with a generated, citable first line: "Free LLM API
  list: N providers, checked <date>", the count from `data/providers.json`
  and the date from the dataset's own as-of day; the build refuses a README
  whose first line is not that headline (`scripts/lib/readme-headline.mjs`,
  `scripts/readme-headline.test.mjs`) (#1037).
- `data/stale-claims.json` entries can name the public page a stale claim was
  seen on (`seen_url`, https only) and that page's own date (`seen_date`,
  left out when the page states none, shown as "not stated"); the provider
  page links it next to the claim (#1037).
- "What other sources get wrong" on eight more provider pages, from
  third-party lists read on 27 Nov 2026, each described with its own date
  (not named or linked):
  OpenRouter ("20 requests per minute and 200 requests per day"), Hugging Face
  ("$0.10 a month of free credits"), NVIDIA NIM ("40 requests per minute"),
  Jina AI ("1M free tokens"), Cloudflare Workers AI ("10K tokens per day"),
  Fireworks AI ("600 requests per minute"), AssemblyAI ("50 hours a month")
  and Deepgram ("$150 in free credits"). Each sits next to the current
  `free_tier`, `rate_limits` or `free_limits` value from
  `data/providers.json`. Cohere and SambaNova were checked too: the lists
  read that day repeat no stale figure for them, so they have no block (#1037).
- **`/api/v1/status.json`: freshness per provider, keyed by slug.** A small
  generated file for clients that poll the dataset, such as API routers: for
  every provider, `last_verified`, the oldest day among its `field_checks`,
  its state against the 60/90-day freshness SLA (`fresh`, `due`, `stale` or
  `unverified`), whether its free access is in effect (`free_now`) and the
  day of its newest field change. States are graded at `generated_at`, the
  dataset day, and the thresholds are in the file, so a client can regrade.
  Contract v1 with a JSON Schema at `/api/v1/status.schema.json`, listed in
  `index.json`, on `/api/` and in `llms.txt`, and documented in
  `docs/api.md`. Purely additive: no existing file changes shape (#918).
- Five long-form guides organised by what you build, in a new "by what you're building" section of the
  [guides hub](https://freellmapihub.com/guides-and-collections/):
  [Free LLM APIs for coding assistants](https://freellmapihub.com/guides/free-llm-api-for-coding),
  [Free APIs to build a RAG app](https://freellmapihub.com/guides/free-api-for-rag),
  [Free LLM APIs for AI agents](https://freellmapihub.com/guides/free-llm-api-for-ai-agents),
  [Free LLM APIs for a chatbot side project](https://freellmapihub.com/guides/free-chatbot-api) and
  [Free AI APIs for students and learning](https://freellmapihub.com/guides/free-ai-api-for-students). Each has a
  "pick a stack" table, a comparison table, a quickstart filled from the data where the repository has one (chat,
  and for RAG an embeddings-plus-chat script with the picked providers' base URLs and free models), a FAQ whose
  `FAQPage` JSON-LD is the visible text, and links to `/find/` with its answers preset in the hash, the provider
  pages, the collections, `/compare/` and `/not-free/`. The coding guide shows the providers' published output
  speeds and structured rate limits; the agents guide says plainly that the dataset does not record tool calling and
  shows OpenAI compatibility, per-minute limits and commercial use instead; the chatbot guide checks every free text
  LLM against the `/find/` wizard's own card, phone, commercial-use and training rules, with unconfirmed checks
  shown as not confirmed; the students guide adds the no-account providers and the student programs from
  `data/programs.json`. Every number, list and pick is computed from the data at build time
  (`scripts/lib/long-guides.mjs`). Agent-assisted (#898).
- `npm run verify-quotes -- --json` now emits a versioned JSON report for full
  and per-provider runs, including observed page hashes; the default
  human-readable output is unchanged (#1220).
- Tooling for serving freellmapihub.com from a Cloudflare Worker with static
  assets, inert until the owner sets its variables: `scripts/parity-crawl.mjs`
  compares two origins URL by URL (status, redirect chain, canonical, robots,
  headers, body hash, both sitemaps) with an allow-list that needs a reason
  per entry; `web-deploy-trigger.yml` rebuilds the Worker when `main` moved
  past the live `/build.json`; `web-watch.yml` checks the live site every six
  hours or runs the parity crawl by hand; `smoke-live.mjs` takes `--origin`.
  With `WEB_HOST` = `cloudflare`, `pages.yml` no longer verifies or announces
  the Pages copy. See docs/architecture.md, "Hosting cutover" (#1051).

### Changed and fixed

- NLP Cloud: `rate_limits` now gives the Free plan's 2 parallel requests
  next to Pay-as-you-go's 10, and says that no per-minute limit is published
  for free access (#685). Thanks @Sumit-sourabh45.
- Modal re-verified: the Starter plan's monthly credit is still not settled
  for commercial use, because the No-Fee Use Limitations its terms refer to
  are not published; `commercial_ok` stays unknown (#688). Thanks @BloosomNet.
- Alibaba Cloud Model Studio re-verified: no official sentence says whether
  the evaluation-only rule for "model trials" covers free-quota API calls, so
  `commercial_ok` stays unknown and the reading is recorded (#690). Thanks
  @BloosomNet.
- Photoroom: `data_policy` recorded. Its privacy policy excludes images
  processed through the API from model improvement, so `trains_on_prompts`
  is `false` for the free API access; no retention period is stated (#698).
  Thanks @BloosomNet.
- IBM watsonx: `data_policy` recorded. IBM states it does not use uploaded
  content or model output to train IBM-developed models; text sent through
  the Prompt Lab or API is not stored unless saved, and prompt information
  for up to 500 prompts is kept 30 days (#692). Thanks @BloosomNet.
- SambaNova re-verified: the Free Tier now lists only gpt-oss-120b and
  gemma-4-31B-it (20 RPM / 20 RPD / 200,000 TPD each); DeepSeek-V3.1 and
  Llama-3.3-70B leave `models_free`, `model_tier` moves from 3 to 2, and the
  Developer Tier limits are corrected. `commercial_ok` becomes `false`: its
  docs say all SambaCloud models are Preview models for evaluation, not
  production (#697). Thanks @BloosomNet.
- Google Gemini: `rate_limits` now gives the published Free-tier limits of
  Gemini Decision 1 on the Decisions API (200 RPM, 50,000 TPM, 10,000 RPD).
  `free_limits` stays absent, because Google publishes no free-tier numbers
  for the Gemini 2.5 models in `models_free`; those are shown only in AI
  Studio (#691). Thanks @BloosomNet.
- Moondream: `free_limits` records the published 2 requests/second of the
  Base Tier, the default for all API keys (10/second once the balance is at
  least $10), cited to the official rate-limits page (#689). Thanks
  @Abhishekkumar071.
- Re-verification batch (agent-assisted, official pages read 2026-11-24) for
  Tencent Hunyuan, Groq, OpenRouter, Cloudflare Workers AI and Cohere (#701).
  The sign-up flags (card, phone or commercial use) that no current official
  page states were then set to `null` with a reason, and the five entries
  moved `last_verified` to 2026-11-24 (#719, see `field_checks` below).
  Other changes:
  - Tencent Hunyuan: the TokenHub package can be claimed once per account
    for each model, and the offer may continue or change after 2026-12-31.
    Real-name verification is now cited to the quick start, and the backup
    API hosts are listed. The terms page was re-read and the no-training
    clause still holds.
  - Groq: `trains_on_prompts` is now `false`. Its Services Agreement §4.2
    bars training on inputs and outputs unless the customer allows it. The
    notes say that qwen/qwen3.8-27b is a Preview model, for evaluation only.
    The Free plan tab of the rate-limits page, read in a browser, shows the
    same limits as the dataset.
  - OpenRouter: two `:free` models that are no longer in the catalog are
    removed from the sample.
  - Cloudflare Workers AI: limits, pricing and data policy re-confirmed.
    `@cf/google/gemma-3-12b-it` and `@cf/meta/llama-3.1-8b-instruct` are
    gone from the model catalog and leave the sample.
    `@cf/google/gemma-4-26b-a4b-it`, a free-access model on the pricing page,
    joins it. `model_tier` moves from 2 to 3 (LMArena snapshot 2026-10-02,
    gemma-4-26b-a4b, 1437.5).
- Accessibility pass (November 2026). The home page's hero, `<h1>`, first-use
  strip and explorer filters are now inside `<main>`, so "jump to main" lands
  on the heading and no content sits outside a landmark. Source links in the
  guide tables, the speed lines on compare pages and the source under a
  provider's quote are underlined, not told apart by colour alone (WCAG
  1.4.1). On phones, opening the menu moves keyboard focus into it; Escape in
  the Providers menu returns focus to "Providers" instead of a hidden link.
  The theme button is named "Light theme" with a pressed state, and the two
  tables on `/coding-tools/` have distinct names. A new test
  (`scripts/a11y-guard.test.mjs`) checks these on every built page (#959).
- Citable titles, after the first AEO baseline (27 Nov 2026: 0 of 26
  AI-assistant answers cited the site; the pages that were cited repeat the
  question and carry a count and a date). The highest-limits guide is now
  "Free LLM API with the highest limits (<month>): N tiers ranked" and opens
  with one table of every tier ranked by the requests and tokens per day it
  publishes (`free_limits` only, "not stated" otherwise). The
  OpenAI-compatible guide is "OpenAI-compatible free LLM APIs (N, checked
  <date>): base URLs" and lists each `openai_base_url`. `/collections/commercial-use`
  is "Free LLM API for commercial use: what each provider’s terms allow (N
  checked)". The home `<title>` reads "Free LLM API list (<month>): …". Every
  count and date is filled from the data; the h1, the JSON-LD names and
  llms.txt say the same as the `<title>` (`scripts/aeo-titles.test.mjs`)
  (#1030).
- `robots.txt`: `Google-Extended` may now crawl the HTML pages as well as the
  data files. That token also decides whether Gemini may ground its answers on
  these pages and cite them. Every other AI training crawler still gets the
  data files only. The comments at the top of the file explain the policy, and
  `scripts/robots.test.mjs` checks it (#901).
- The header of `llms-full.txt` reads "Data of <date>", like the rest of the
  site (#901).
- `/p/<slug>.md` writes an unknown as "not stated" (with its recorded reason),
  like the HTML page, instead of "unknown" or "not confirmed" (#1012).
- The creator `Person` in the structured data of every page carries
  `alternateName` and `sameAs` (the GitHub account), not only on the home
  page. The `Organization` gets no `sameAs`: no public profile of Tweakeo is
  recorded, and none is invented (#1012).
- Provider pages are titled by the question a developer asks, with its
  answer and a date, from the data (`scripts/lib/provider-title.mjs`): "Is
  the Groq API free? Yes: 30 RPM, 1,000 RPD (checked 2026-11-27)", "Does
  Cerebras have a free API? No: $5 trial (checked 2026-11-27)". The answer
  word comes from `category`, the catch from `free_limits`, the credit at the
  start of `free_tier` and `card_required`, and the date is the newest
  `last_verified` or field-check day ("check date not stated" when there is
  none). Titles stay under 65 characters: the catch is shortened first, then
  the short question and the short name are used. The `<title>`, the h1, the
  first clause of the meta description, the JSON-LD `WebPage` name, the first
  FAQ question, the `/p/<slug>.md` heading and the `llms.txt` line all use the
  same words. The answer under the h1 for a trial credit now opens with "No."
  (it was "Not permanently."), and the MCP server's `is_free` answer follows.
  URLs and canonicals are unchanged. Pinned in
  `scripts/aeo-provider-titles.test.mjs` (#1034).
- AI Horde: `free_limits` records the published ordinary HTTP submit rate limits
  (2 requests/second and 90 requests/minute per IP on text, chat and image submit
  routes) from the official `Haidra-Org/AI-Horde` `service_limits.md` reference (#722, issue #557). Thanks @Abhishekkumar071.
- `anonymous_access` recorded for two more providers after a survey of all 64
  entries against their own pages on 2026-11-25 (agent-assisted reading):
  Jina AI, whose Reader repository says "Anonymous traffic is the most
  aggressively rate-limited and lands in the lowest-trust pool" (Reader only;
  its Embeddings, Reranker and search APIs need a key), and OCR.space, whose
  API page publishes the shared `helloworld` key in samples that are "ready to
  run without any further edits". Pollinations was checked and does not
  qualify: its docs require a secret key for generation requests and leave
  only model listing open (#737).
- The home title and meta description start with "Free LLM APIs", then the dataset month and the counts, built from
  the data: "Free LLM APIs (Nov 2026): 85 tiers & credits, 84 verified" and "… 43 ongoing free tiers + 42 trial
  credits, 84 of 85 verified …". og:/twitter: copies repeat them. The verified count is no longer stated alone next to
  a larger provider total, and `llms.txt` states it the same way ("84 of 85 verified") (#952).
- The answer-first paragraph of every provider page has a stable anchor, `#is-it-free` (#952).
- A provider page's `dateModified` is the newest day one of its facts was read (`last_verified` or a later field
  check, free-limits or data-policy reading), not only `last_verified` (#952).
- AssemblyAI now has sourced, machine-readable evidence that its free transcription credits do not expire (#1158).
  Thanks @henrivalle.
- Contributing: contributors who use AI now say so with an `Assisted-by: <tool>/<model>` line (pull request description or commit trailer) instead of an optional checkbox, and tools are never listed as co-authors. `AI_POLICY.md` is the reference; `CONTRIBUTING.md`, the SWoC guide and the pull request template link to it (#1089).
- The tagline is the owner's choice, "We read the docs. You ship the code.", kept in one constant
  (`scripts/lib/brand.mjs`) that the home title, the README, the home social image, the README banner and the GitHub
  social preview all read (#847).
- Social images in the Cálida palette: warm off-white cards with the hub's mark, the title in Roboto Flex and the
  radial-bar auras. Provider cards show up to three published limits, their own aura and the perforated-ticket receipt
  "Verified · N sources"; collections and guides show their first members' auras. They are rendered with bundled
  fonts only, so every machine draws the same image (#847).
- The README opens with a banner of every provider's aura (light and dark), and its static badges use the Cálida
  colours. The site's own footer badge is now the perforated ticket (#847).
- The home hero takes the owner's tagline, "We read the docs. You ship the code.", aligned left, with its two actions
  (Find my free API, Browse all) and the field of every provider's aura beside it with the key to read it (hidden on
  phones, so the explorer stays in the first viewport). The field is a picture, not links. The tagline's second sentence
  "breathes" once on load when motion is welcome; the blinking cursor is gone (#846).
- Provider pages put the aura and its reading beside the name, the perforated ticket above it, up to three published
  limits as large numbers and the sentence quoted from the provider's page with where and when it was read. Right under
  "What's free" come "Get a free key", a new "Copy base URL" button and a "Compare with…" link, then the quickstart; the
  limits, the requirement cards (behind one summary line) and the score, now one line with a small bar, follow (#846).
- On phones the explorer's sort takes its own row, so Requirements and the modality picker are no longer crushed (#846).
- Generated pages keep a side gutter on phones: the hero's breadcrumb, title and lede no longer touch the screen edge (#846).
- New look, part 1 of the "Fingerprint + Receipts" brand, in its warm "Cálida" palette: a warm off-white (or warm
  near-black) ground instead of terminal green, a toasted-saffron accent, one warm colour per modality (text, vision,
  image, speech, embeddings, rerank, OCR) and Roboto Flex with DM Mono for data. The site opens in the light theme
  unless the system asks for dark; the toggle still remembers the visitor's choice. Every colour keeps WCAG AA contrast
  in both themes (checked in CI), and a page's fonts stay under a 90 KB budget that the Lighthouse gate now enforces (#844).
- Gemini, AI Horde and Pollinations `commercial_ok` and Tencent Hunyuan
  `phone_required` now show the provider's own sentence. Each page renders only
  with JavaScript, so it was read in a browser on 2026-11-29; the values do not
  change (#1123).
- `changes.xml` now reads the same projected weeks as `api/v1/changes.json`,
  so RSS, Atom and the API list the same changes, and each item links to the
  monthly report that holds the week instead of a `/changes/` anchor that no
  longer exists (#957).
- Maintenance: the repository's agent settings also turn off the session link that coding sessions add to pull request descriptions (`attribution.sessionUrl: false`), so pull requests carry no tool footer (#1074).
- Site: Cloudflare Web Analytics is now on for freellmapihub.com. Cloudflare
  injects its cookieless beacon at the edge, so the Content-Security-Policy of
  every page now allows `https://static.cloudflareinsights.com` (script) and
  `https://cloudflareinsights.com` (connect); without them the browser blocked
  it. The privacy page no longer says the site does not use Cloudflare's
  analytics: it describes what Cloudflare Web Analytics collects (aggregated
  page views, referring site, Core Web Vitals, country, browser and device
  type), and that it sets no cookies and stores nothing on the device (#806).
- `/coding-tools/` describes itself to search engines: a CollectionPage whose
  ItemList names every tool page, and a BreadcrumbList (#859, issue #793). Thanks @alvaroalonsoparrondo-a11y.
- Hugging Face (`huggingface`): `commercial_ok` stays not stated, now with its reason (`source_silent`): the terms, pricing and billing pages do not allow or forbid commercial use of the free tier. Checked 2026-11-29 (#1110).
- IBM watsonx.ai (`ibm-watsonx`): `commercial_ok` stays not stated (`source_silent`): the plans page presents the Lite plan for evaluation and the account FAQ for building an app, without saying whether commercial use is allowed. Checked 2026-11-29 (#1110).
- Baseten (`baseten`): `commercial_ok` stays not stated (`source_silent`): the terms, pricing and billing pages say nothing on commercial use of the free credits. Checked 2026-11-29 (#1110).
- PLaMo API (`plamo`): `commercial_ok` stays not stated (`source_silent`): the terms of use (article 19) let Free plan users share or publish outputs without particular restriction, but no sentence names commercial use. Checked 2026-11-29 (#1110).
- BytePlus ModelArk (`byteplus-modelark`): `commercial_ok` stays not stated (`source_silent`): the campaign terms, Terms of Service and quota pages do not allow or forbid commercial use; the Trial Terms say trial services are not intended for production environments. Checked 2026-11-29 (#1110).
- `CONTRIBUTORS.md` lists every outside contributor with a merged pull request (36 when it was
  regenerated; it listed 13).
  `npm run contributors` regenerates it from the merged pull requests through `gh`, leaving out
  maintainers and bots and listing no email, and it is now a step of every release (`RELEASING.md`).
  The first-merge thanks comment now suggests two open, unassigned good first issues, of the other
  kind when it can (data or code and docs), and CodeRabbit asks less of first-time contributors:
  scoped test reviews and no automatic replies in its threads. Agent-assisted (#763).
- On the compare pages (`/compare/<a>-vs-<b>/`) the links under a cell — "official catalogue ↗" under the
  free-model sample and "#N in the top 10" under the score — are now underlined, so they no longer rely on
  colour alone. Their colour differed from the text around them by 2.88:1 in the light theme and 1.6:1 in the
  dark one, below the 3:1 that WCAG 1.4.1 asks for; axe reported it as `link-in-text-block` (#987, issue #951).
- `data_policy` recorded for five more providers from their own pages:
  Hugging Face (Inference Providers stores no user data for training and keeps
  no request bodies; debug logs up to 30 days), W&B Inference (CoreWeave does
  not train on Inference Content; zero data retention by default), Z.ai (no
  training on API User Content unless agreed; API texts not stored), Veryfi
  (submitted documents may train its proprietary, non-generative models;
  business opt-out) and Voicegain (retention 0 seconds to 7 days; training not
  stated, so `trains_on_prompts` stays unknown); agent-assisted reading
  (#708).
- `data_policy` recorded for Cohere from its own policy page (agent-assisted):
  section 2.3 says the inputs and outputs of Trial Users (free trial accounts
  with no payment method on file) are used to improve the performance and
  safety of its AI models, after steps to de-identify them, so
  `trains_on_prompts` is `true` and the clause names the trial plan. Retention
  is stated only for Enterprise Users, so it stays unknown for the free trial.
  With this row every provider listed in issues #442 and #445 has a recorded
  `data_policy` (#729).
- Twelve Labs: `data_policy` recorded from its self-serve Terms of Use, which
  license prompts and other Customer Data for training and improving the
  services, so `trains_on_prompts` is `true`; retention is not stated (#870,
  related to issue #744). Thanks @mananbharti.
- Wording: the project now describes itself as a dataset, not a list. The home
  page's first-visit panel reads "New here? How this dataset works", collection
  FAQs say "this collection", the methodology page says how a provider "gets
  into the dataset", and the llms.txt summary says each entry is checked against
  the provider's own docs and dated, quoted where the docs say it and "not
  stated" where they don't. No data, URLs or anchors changed (#1000).
- The home page's schema.org `Dataset` block, for Google Dataset Search, is now
  generated by the build from `CITATION.cff` and the data: version, last data
  change, verification date range, the fields a reader filters on, and
  downloads for the API v1 JSON, `providers.json`, the CSV and `llms-full.txt`. A build test
  checks it against Google's required properties and that every download is in
  the build (#717).
- The change history is easier to find: the home page links to /changes/ and
  advertises its RSS feed (`changes.xml`), and /changes/ has a Subscribe button (#717).
- The embeddable widget (`/widget.js`, previewed on `/embed/`) uses the Cálida
  dark palette. The rebrand had left the old crimson accent on the old green
  panel, so the heading and the "see all" link read at 3.3:1 (WCAG AA asks for
  4.5:1). Every text colour is now at least 7.7:1, and
  `scripts/widget.test.mjs` ties the widget's colours to the dark tokens in
  `site/styles.css` (#932).
- The "Recommended" order opens with what most visitors look for: text LLMs with an ongoing free tier and no card
  (Z.ai, Typhoon, Google Gemini, AI Horde, Cloudflare Workers AI, Groq, ...), then the rest by the same flag score,
  with text LLMs before other modalities and the rated model tier as tie-breaks. Gemini moves from 9th to 3rd and
  Groq from 21st to 6th. One order (`recommendedCmp` in `scripts/lib/rules.mjs`) is shared by the home table, the
  explorer, the widget and the guides' "Top pick", which is now shown only when it belongs to the guide's modality.
  Agent-assisted (#786).
- The home's search box and filters are in the first desktop viewport (at 598px instead of 1,175px on a 1440×900
  screen; on a phone at 616px instead of 1,856px): the hero repeats no logo, the title is two lines, the four counter
  tiles are one line of text and "New here? How this list works" is a collapsed section. The freshness counter reads
  "Re-checked within the last N days" instead of "Nd oldest verification · 90-day SLA" (#786).
- The header menu is Providers (all providers and The Best), Models, Compare, Changes, API and Guides; Submit is the
  secondary "Contribute" button next to it (#786).
- The titles of the home, `/best/`, the guides and `/models/` carry the dataset month, e.g. "Free LLM APIs (Nov 2026):
  69 verified free tiers & credits, sourced & dated" (#786).
- **`/feed.xml` lists changes to the dataset and the site, not maintenance
  commits.** Commits whose conventional-commit type is `chore` (the
  regeneration bot's `chore(generated): …` included), `docs` (changelog
  fragments included), `test` or `ci` no longer appear in it; `/updates/`
  still lists every commit. The feed's URL, format and item ids (the commit
  URL) are unchanged, so a reader does not see existing items again. The
  builder is `scripts/lib/updates-feed.mjs`, tested on a fixed commit list
  (#1136).
- `docs/api.md` says that `oldest_field_check` in `status.json` may be later
  than `last_verified`: a single field re-checked after the last full
  verification does not move `last_verified`. A test pins it (#1136).
- Flag values seeded on 2026-07-30 (and Tencent's card flag of 2026-08-14)
  with no recorded source, which no official page states on 2026-11-24
  (agent-assisted reading), are now `null` with their reason: Groq
  `phone_required` and `commercial_ok`; OpenRouter `phone_required`,
  `commercial_ok` and `card_required` (its terms say credits must be
  purchased to make API calls, its FAQ gives new users a free allowance);
  Cloudflare Workers AI `phone_required` and `commercial_ok`; Cohere
  `phone_required`; Tencent Hunyuan `card_required`. Cloudflare's
  `card_required: false` ("Start building for free — no credit card
  required.") and Cohere's `card_required: false` and `commercial_ok: false`
  now carry the provider's sentence (for Cohere, the pricing page's sentence
  that trial keys are not for production or commercial use). Tencent Hunyuan
  `phone_required` becomes `true`: Tencent Cloud's sign-up guide binds a
  mainland China phone number by SMS code. These five entries, re-verified in
  #701, move `last_verified` to 2026-11-24 (#719).
- First recorded reasons for 22 more null flags, all read 2026-11-24
  (agent-assisted reading), among
  them Modal and Alibaba Cloud Model Studio commercial use (not stated),
  Hugging Face phone (needs an account, issue #12) and SambaNova card (pages
  disagree) (#719).
- Site: `/find/` no longer jumps when its script starts. The questions and the
  live count used to appear only after `find.js` ran, pushing the rest of the
  page down (layout shift 0.49 on a phone, performance 0.79 against the 0.80
  budget, the only page under it). They are now in the page from the first
  paint; without JavaScript the form is hidden by CSS and the no-script links
  show as before (#943, issue #874).
- Re-read on 2026-11-27 the official pages behind the nine flag values that still have no registered quote (NLP Cloud card and commercial use, Tencent Hunyuan phone, Gemini commercial use and OpenAI compatibility, AI Horde and Pollinations commercial use, SambaNova OpenAI compatibility): every value still holds. None could be registered, because each page is script-only or refuses non-browser clients; each note now says why, and the Gemini sources point to aistudio.google.com, where ai.google.dev now redirects. Poolside stays unverified: its platform page still says hosted inference shut down on 31 October 2026, while its docs still offer a free key (#1036).
- NLP Cloud, read in a browser on 2026-11-27: the card and commercial-use flags now carry the provider's own sentences, commercial use becomes "conditional" (the Free plan is for development and testing only), and the record names the Free plan that needs no card (development and testing only, one per IP address) next to the $15 pay-as-you-go credit (#1036).
- Speechify (`speechify`): `free_limits` records 1 request per second on the
  Free plan, per account across every text-to-speech endpoint (also 3
  concurrent requests and a burst of 10), read on Speechify's API limits page
  on 2026-11-27. The other 32 providers in the first half of the backfill list
  publish no free-tier number in a unit the schema records, or are trial-credit
  offers, which carry no `free_limits`; they stay not stated (#1038).
- Nutrient (`nutrient`): `free_limits` records 100 requests per minute per API
  key on the DWS Processor API, which Nutrient says applies across all plan
  levels, read on its DWS Processor pricing page on 2026-11-27. The Data
  Extraction API publishes no number. The other 32 providers in the second half
  of the backfill list publish no free-tier number in a unit the schema
  records, or are trial-credit offers, which carry no `free_limits`; they stay
  not stated (#1039).
- Google Gemini now records why no card is required for the Free Tier: new accounts begin on it, and a billing account is only set up to reach the Paid Tiers (billing docs, checked 2026-11-25) (#776, issue #758). Thanks @BloosomNet.
- `data_policy` recorded for Gladia from its official data-retention documentation (checked 2026-11-25): Free accounts retain audio input, transcription output, API metadata and logs for 1 year by default (paid accounts keep audio and transcripts 3 weeks; only Enterprise offers custom or zero retention), while `trains_on_prompts` remains `null` because Gladia's Pricing/Security pages and Compliance Hub conflict on default training (#783, related to issue #744). Thanks @Abhishek882772.
- Gonka Broker: `phone_required` is now `true`, with the provider's sentence. Its
  privacy policy, read in a browser on 2026-11-29, asks for a verified mobile
  number to activate the free tier, one free tier per number (#1161).
- The site serves Google Search Console's ownership file
  (`/googlee1498fc573a3811d.html`), so the maintainer can see search
  coverage and submit the sitemap. It is a static file and sets no cookie (#713).
- The coding, RAG, AI-agents and OpenAI-alternatives guides state their count and "Checked" in their titles, like the modality guides, and the chatbot guide's title gains its missing comma ("(n, Checked)"); every rewritten title stays within 60 characters (#1071, issue #911).
- The change history counts each real change once. It now follows `main`'s first-parent line instead of every
  commit of every merged branch: with two pull requests open at the same time their commits interleaved, and each
  branch's revision undid the other's edits, so every flip counted as a field change. A merged pull request is now
  one revision, dated the day it landed, and a month-end snapshot is always `main`'s state (#798). The commits of
  one day also merge into one entry per field, with the value before the day's first commit and after its last; a
  field that ended the day where it started is left out, and limits and flag changes show before → after (#789).
  `/state/2026-11/` had reported 362 field changes for November 2026 where `main` had about 170, and `/changes/`,
  `changes.xml`, `api/v1/changes.json`, `api/v1/history.json`, the monthly reports and the provider pages'
  history repeated the same flips (`/p/groq` listed "Updated the catch" ten times on 2026-11-24; it now lists it
  once).
- Home page density: the first desktop screen is back to a few clear choices. The hero
  keeps one primary action, "Find my free API" (to `/find/`), and a quiet "Browse all ↓"
  link to the table; the "Get started" and "Popular" rows and the hero's Star button are
  gone (the GitHub link stays in the header), and the counters sit on one quiet line (#892).
- The explorer has one control bar: a search box, a "Requirements (n)" dropdown that
  groups the boolean filters (no card, no phone, commercial use, no training,
  OpenAI-compatible, text LLMs only, verified only) and the type, the modality menu and
  "Sort by". Active filters show under the bar as removable chips with ✕. The collections
  are plain text links. The filter ids, URL parameters and GA4 events
  (`explorer_filter`, `explorer_sort`, `site_search`) are unchanged (#892).
- A visible "All providers" heading now sits above the table. This supersedes #850 (#892);
  thanks to @alvaroalonsoparrondo-a11y for proposing it.
- The table has four columns. The type (Ongoing / Trial) sits next to the provider name,
  and the "Type" column with its flag icons and "The catch" are replaced by a short
  "Needs / unknown" cell that says in words only what a provider requires and which of
  the four production flags are unknown ("Card required", "Unknown: phone, training",
  "Nothing required"). "Not stated" and the ✓ marks are gone from the table. Sorting
  that column orders by fewest requirements. Rows are at most 72 px tall on a desktop
  (they were 82 to 129 px). The server render and the browser repaint still run the same
  function (`scripts/lib/rows.mjs`) (#892).
- Phones: the cookie banner is a compact bar (about 106 px tall at 390 px wide, it was
  319 px) with the same texts, the same three answers and the same consent behaviour;
  the menu panel is opaque and starts with "Find my free API" (#892).
- New `scripts/home-density.test.mjs` holds the budget: two controls in the hero, one
  control bar, no "Not stated", rows of at most 72 px, the banner height, the GA4 hooks
  and server/client row parity (measured in a real browser when Playwright is installed).
  Agent-assisted (#892).
- The home page no longer rebuilds the whole provider table when its script
  loads. It keeps the server-rendered rows and replaces only the cells your
  clock changes (how many days ago a provider was verified, an expired "NEW"
  badge), which removes most of the page's blocking time on a phone. Filters,
  sorting, shared links and the table's keyboard navigation work as before (#754).
- Home page: a short "New here? How this list works" section between the hero
  and the explorer (collapsed since #786) says what the list is, what "verified" means and how to use
  the data, with links to the methodology, the JSON API and the change log. Its
  counts and the oldest and newest verification dates come from
  `data/providers.json` (`scripts/lib/home-first-use.mjs`). It replaces the four
  generic trust cards; on a phone its cards are tighter and drop their icons (#720).
- Home page: `theme-color` has a light value for a light colour scheme, so the
  mobile browser bar matches the page (#720).
- Issue forms, workflows and scripts use GitHub issue types instead of type labels: the forms set
  their type (Bug, Data, Feature, Task) and drop the `bug`, `data` and `feature` labels; the monthly
  issues, the monthly source check and the Regeneration, Verify and Lighthouse failure issues are
  opened through the REST API with their type and only the labels that stay, and warn when GitHub
  drops the type; `/take` and the first-merge suggestions read the Data type (a merged pull request
  counts as data when it changes `data/`). `.contributors.json` moves to the shared v2 label set,
  and `.github/labels.extra.tsv` lists the repository's own labels (#1154).
- `playground_url` for Jina AI: the Reader page (`https://jina.ai/reader/`), whose built-in demo fetches a URL without signing in (checked 2026-11-25) (#780, related to issue #746). Thanks @duan-n2d.
- Baseten now links directly to its workspace API key settings (#1155).
  Thanks @henrivalle.
- "Get a free key" now links the key page each provider's docs name (`keys_url`,
  with that docs page as `keys_url_source`, checked 2026-11-26) for 14 more
  providers: Aion Labs (#836), Bytez (#837), Novita AI (#838), Mixedbread
  (#839), Stability AI (#840), Datalab (#841), Cartesia (#851), Fish Audio
  (#852), Gladia (#853), Moondream Cloud (#854), Speechmatics (#855), Voyage AI
  (#856), ElevenLabs (#857) and Google Gemini Enterprise Agent Platform
  (express mode) (#858). Thanks @alvaroalonsoparrondo-a11y.
- Kilo Gateway (`kilo-gateway`): the rate limit now says that free models are
  limited to 200 requests an hour per IP address for signed-in requests too,
  not only anonymous ones. Kilo's usage and billing page (read 2026-11-27) says
  "All free model requests (both anonymous and authenticated) are rate-limited
  by IP address". The entry used to say the signed-in limit was not published (#1042).
- Docs: contributor and maintainer docs match push mode and today's setup: commit only source changes (the regeneration bot commits derived files), `npm run check` as the gate, absolute links to the issue forms from `docs/`, the v2.15.0 checklist expects MCP 0.2.1 and rebuilds the live site through the Worker, and the AI-trailer wording separates maintainer commits from contributors' `Assisted-by:` lines (#1093).
- Docs: `SECURITY.md` says what is true in push mode (the regeneration bot and the merge manager write to `main` through one App, the only ruleset bypass), and `docs/freshness-sla.md` drops a future-dated decision, an outdated provider count and a sentence that contradicted the uncommitted freshness badge (#1088).
- `llms-full.txt` now shows the commercial-use condition for providers marked
  `conditional`, on its own line after `Gates:` (#736, issue #704). Thanks @Lil-Clanky.
- Docs: the README and the methodology state the CC BY 4.0 terms of the LMArena data behind `model_tier_source` (link to the licence, the attribution line to keep, and what this project changes), so redistributing those fields is clearly attributed (#1080).
- MCP server 0.2.1: no change to the tools; the first version published to npm through trusted publishing (GitHub OIDC from `release-mcp.yml`, with provenance), which validates the trusted-publisher connection. The README examples pin 0.2.1 (#1083).
- Docs: `docs/mcp-release.md` records what the first npm publication of the MCP server needed: the `release-mcp` environment allowing `main` for the bootstrap run, the self-review rule and the second reviewer, and npm's staged publishing (a provisional `0.0.0-stage` until the owner approves) (#1079).
- Maintenance: the merge manager now closes the issues a pull request links
  with closing keywords (`Closes #N`) after it merges it. GitHub skips that
  close when the merging account has no Issues permission, and the App token
  the queue merges with has none, so #926 stayed open after #1032 merged. The
  manager reads the pull request's linked issues with the workflow token,
  closes each open one of this repository with a short comment, and never
  reopens anything; a failure is logged without blocking the queue. The rule is
  in Part 1 of `docs/maintenance/merge-train.md` (#1040).
- Maintenance: approved pull requests are now merged by a manager that runs in
  GitHub Actions. A pull request is approved with the `merge-train` label,
  which only counts from an account on the allow-list; from anyone else it is
  removed. When several wait, the manager tests them together on a temporary
  branch with the required checks and merges each one if they pass. New commits
  on a labelled pull request from a fork void the approval. How it works:
  `docs/maintenance/merge-train.md` (#1009).
- The provider table keeps its table semantics on phones. The card layout
  sets `display: block` on the table, which makes some screen readers
  (VoiceOver on iOS, some Chromium versions) drop the rows, cells and column
  headers; the markup now states `table`, `rowgroup`, `row`, `columnheader`
  and `cell` roles explicitly. The visible card labels are drawn with an empty
  alternative text, so the column name is not read twice (#739).
- The embeddings, speech, OCR and image-generation guides are now long-form guides, at the same URLs:
  [Free embedding APIs](https://freellmapihub.com/guides/free-embeddings-apis),
  [Free speech-to-text and text-to-speech APIs](https://freellmapihub.com/guides/free-speech-to-text-apis),
  [Free OCR and document-parsing APIs](https://freellmapihub.com/guides/free-ocr-document-ai-apis) and
  [Free image generation APIs](https://freellmapihub.com/guides/free-image-generation-apis). Each has who it is
  for, a comparison table (free limits, card and phone, commercial use, data policy, check date), how to choose,
  the gotchas from each entry's notes and the reasons a flag stays unconfirmed, and a FAQ (`FAQPage` JSON-LD). The
  embeddings guide has the repository's embeddings quickstart, filled from the data. The speech guide's
  speech-to-text and text-to-speech labels and the image guide's split between generation and other image APIs are
  read from the words of each entry, and the pages say so. Every number and list is computed from
  `data/providers.json` at build time (`scripts/lib/long-guides.mjs`). Agent-assisted (#820).
- `models_free` samples for six active text-LLM providers that had none,
  each read from the provider's own catalogue on 2026-11-24 and tied to the
  free access recorded in the entry: IBM watsonx (Lite plan), Fireworks AI
  and Baseten (trial credit), Alibaba Cloud Model Studio (models whose
  Singapore free quota is still listed), AI Horde (text models served by
  volunteer workers on that day, which change often) and Tencent Hunyuan
  (TokenHub new-user quota for all language models). Five gain a
  `models_url`. IBM watsonx's `model_tier` moves from unknown to 2, from
  the Arena row of gpt-oss-120b (snapshot 2026-10-02) that SambaNova
  already cites; the trial-credit offers stay unrated, and no AI Horde model
  maps to an exact Arena row. NLP Cloud, Contextual AI, Upstage and Novita stay `null`:
  no official page read ties their free credits to model IDs, or the docs
  were unreachable (#712, issue #455).
- `/models/` no longer breaks words in the middle on a phone: under 560px each row is a card with its column names as
  labels, and on wider screens words wrap only at spaces. The table keeps its column headers (with `scope`), a caption
  and explicit table roles, inside a labelled scroll region you can reach with the keyboard (#964).
- `/models/` opens with an answer line built from the data ("161 models free across 40 providers; most widely
  available: …"), links each model of an open family to its `/free-api/<family>/` page, shows the free type in words,
  and its title and description lead with "Free AI models API" (#964).
- Eleven more provider pages link the official model catalogue (`models_url`): ModelScope (#1118), thanks @Prakash-codeMaker; and Vercel AI Gateway (#1156), OVHcloud AI Endpoints (#1166), Scaleway Generative APIs (#1167), HuggingFace (#1168), Pinecone Inference (#1169), Speechmatics (#1170), Jina AI (#1171), SiliconFlow (#1172), Twelve Labs (#1173) and Runware (#1174). Thanks @henrivalle.
- Maintenance: `npm run validate` and the build reject a stale claim that names or links the third-party page it was seen on, instead of describing it (#1096). Thanks @Phantom6Paradise7.
- ElevenLabs: provider page links the official model catalogue (`models_url`, https://elevenlabs.io/docs/overview/models, checked 2026-11-26; #867). Thanks @alvaroalonsoparrondo-a11y.
- Provider pages link the official model catalogue (`models_url`) of 12 more
  providers, checked 2026-11-25 and 2026-11-26: OpenRouter
  (`https://openrouter.ai/models`; #773, issue #747), Voyage AI (its embeddings
  model list; #822, issue #796), Liquid AI (#833), Public AI (#834), Bytez
  (#835), Cloudflare Workers AI (#860), Cohere (#861), Cerebras (#862),
  SambaNova Cloud (#863), NVIDIA NIM (#864), Deepgram (#865) and AssemblyAI
  (#866). Thanks @BloosomNet (OpenRouter), @AyhamJo7 (Voyage AI) and
  @alvaroalonsoparrondo-a11y (the other ten).
- Contributors: a monthly workflow (`monthly-issues.yml`, `scripts/monthly-issues.mjs`) opens two
  recurring issues on the 1st: "Free tier changes — <Month YYYY>", listing the providers added and
  removed and the limit and flag changes of the month that ended (from the same git history as the
  What changed page) and asking for changes we missed with a source link, and "New provider
  candidates — <Month YYYY>", one proposal per comment under the inclusion criteria with the current
  non-text share against the 35% guardrail. It never opens the same month's issue twice and never
  edits data. `CONTRIBUTING.md` lists where to find work each month. Agent-assisted (#784).
- The `copy_snippet` GA4 event (sent only with analytics consent) recognises the widget snippet, which starts
  with `<div`, as `embed` instead of `other`, and takes two new values, `badge` and `citation`, from the code
  blocks of `/embed/` (#787).
- The widget's "Could not load" fallback line takes the host page's text colour instead of a fixed grey that
  failed contrast on dark pages (#787).
- `/not-free/`: Replicate, GitHub Models and Featherless AI now show the
  sentences from their own pages, the source and the day they were read,
  instead of "Date not recorded": Replicate's prepaid-credit page ("To use
  Replicate, you must first purchase credit upfront.") (#821), GitHub's
  retirement changelog ("As of July 30, 2026, GitHub Models is now retired.")
  (#842) and Featherless AI's billing page (Chat is a flat $25/month
  subscription; Pay-As-You-Go is a prepaid credit balance, and API calls are
  blocked at zero) (#843); issue #803. Thanks @AyhamJo7 (Replicate) and
  @alvaroalonsoparrondo-a11y (GitHub Models, Featherless AI).
- A value the dataset does not hold reads "not stated" everywhere people read it: the pages, the README, llms.txt,
  llms-full.txt and the `.md` provider mirrors. It used to read "unknown", "not confirmed", "not recorded",
  "not specified", "none recorded", "no sample", "not listed" or "—" depending on the page. A recorded reason follows
  the words ("not stated in the provider's docs (checked 24 Nov 2026)"). The home explorer's column is now
  "Needs / not stated" and groups the flags as "Not stated: phone, training". llms-full.txt no longer says
  "text" for a provider without modalities. JSON keeps `null` and the `field_checks` reasons (`source_silent`,
  `needs_account`, `sources_disagree`) as they were; the API shape does not change (#929).
- Dates people read use one format, "24 Nov 2026", inside `<time datetime="2026-11-24">` on the pages. JSON, the API,
  CSV, JSON-LD, sitemaps, feeds, llms.txt and the `.md` mirrors keep ISO dates (#929).
- The wording comes from one helper, `scripts/lib/not-stated.mjs` (with the reasons in `REASON_LABEL`), and every
  date from `scripts/lib/dates.mjs`, which replaces the month tables and day helpers that were repeated in
  `stamp.mjs`, `provider-meta.mjs`, `state.mjs`, `changes.mjs`, `quality.mjs`, `freshness-histogram.mjs` and the
  scripts. CONTRIBUTING.md's style section states the rule (#929).
- Numeric `free_limits` for four more providers, each read on the provider's
  own limits or pricing page on 2026-11-26 (agent-assisted):
  - Google Gemini (`google-gemini`): 200 RPM and 10,000 RPD on the Free tier,
    for Gemini Decision 1 on the Decisions API only. That is the one Free-tier
    table the page publishes; it says other models' limits are shown in AI
    Studio.
  - Bytez (`bytez`): 10 requests per second on closed models on the Free plan.
  - Photoroom (`photoroom`): 1,000 sandbox calls a month on the Image Editing
    API.
  - Azure Speech (`azure-speech`): 20 requests per minute for F0 real-time
    text to speech, which the page words as "20 transactions per 60 seconds" (#941).
- [Free alternatives to the OpenAI API](https://freellmapihub.com/guides/openai-api-alternatives): every table now
  lists providers in the explorer's Recommended order (`recommendedCmp`, the order `/find/` uses), instead of a
  score-only sort, and shows the card and phone requirement and the commercial-use flag for each row (with the
  recorded condition, or the reason when the provider's pages do not state it). A line above the tables says how
  they are ordered and what "not confirmed" means. [Find my free API](https://freellmapihub.com/find/) and the
  [OpenAI-compatible guide](https://freellmapihub.com/guides/openai-compatible-free-apis) now link to the guide (#1022).
- Groq and Cerebras: `field_checks` now record the sentence behind
  `openai_compatible: true`. Groq's OpenAI compatibility page says the API was
  designed to be mostly compatible with OpenAI's client libraries; Cerebras's
  says it is compatible with OpenAI client libraries for many common workflows.
  Both give the same base URL as `openai_base_url`. The flags and the base URLs
  are unchanged (#785, #797, issue #777). Thanks @AyhamJo7.
- Point the OpenRouter rate limits documentation link to its canonical URL (#1133).
- Issue forms and the contribution guide follow the maintainers' shared standard: the
  maintainer "Prepared task" form (formerly "Program task") tells contributors to commit only the
  files they edited and never regenerated files; a new "Proposal" form agrees the scope before
  code; the issue chooser links the security policy; and `CONTRIBUTING.md` states a best-effort
  reply goal of 3 business days, a cap of about 30 open good first issues and the new `tracker`
  label, which the monthly issues now carry. A `.contributors.json` profile records these rules (#917).
- Maintenance: the parity run's allow-list accepts the one difference the production-only `/guides/` zone redirect causes when production is compared with `next.freellmapihub.com` (#1076).
- On a 390px phone, the 30 compare pages, the coverage page and the Goose coding-tool page no longer scroll the whole page sideways: the compare and coverage tables scroll inside their own labelled region, as the other wide tables do, and a source listed by its full URL wraps (#902).
- **Poolside, now `verified: false`:** Poolside Platform's own page says its
  hosted inference "will shut down on 31 October 2026" and points to
  self-hosting the open weights, while the docs still offer a free Platform
  key. Whether free hosted access still works could not be confirmed (read
  2026-11-24, agent-assisted). It leaves the ranking until confirmed; removal follows only if
  the end is confirmed (#707).
- Commercial use, from official terms read 2026-11-24 (agent-assisted):
  Pollinations becomes `"conditional"` (its terms say "Model licences vary;
  verify before commercial use."), and Contextual AI becomes `true` (its
  terms grant the right to make Customer Applications available to third
  parties, with no evaluation-only clause) (#707).
- Free GPU compute: Google Colab gains its 12-hour free-runtime sentence and Hugging Face ZeroGPU its per-tier daily quota (2 minutes unauthenticated, 5 with a free account, 40 with PRO) (#1001).
- docs/self-hosting-on-free-compute.md: rewritten against the re-read pages, pointing to the Free GPU compute data; stale July figures from an earlier project (Lightning 15 monthly credits, SageMaker Studio Lab sign-ups, Azure default GPU quota of 0, card claims no page states) removed (#1001).
- `CONTRIBUTING.md` has a section for participants of contribution programs such as Social
  Winter of Code Season 7 (1 January to 30 March 2027): how to pick and `/take` an issue, the
  limit of two open assigned issues, no hoarding, 7-day inactivity during a program, at most two
  Easy merges per person, the three difficulty levels, that a maintainer adds the level label at
  merge and only to pull requests that close a labelled issue, review times, the first-fork
  approval wait, and the AI policy and quote rules. The program's label names appear in one table,
  to update when SWoC publishes them. A maintainer issue form, "Prepared task", writes tasks in the
  good first issue shape (context, task, how to check, done when, files, size) with level guidance.
  The `/take` bot reads its per-person limit from one `MAX_OPEN` setting, says the limit when it
  refuses and links the inactivity rules; `scripts/issue-assign.test.mjs` runs the workflow's shell
  against a local `gh` double and checks the limit matches `CONTRIBUTING.md`. Agent-assisted (#772).
- The home page title is "Free LLM APIs (<month>): <N> verified free tiers & credits", under 60 characters (#927).
- Provider pages put the quickstart snippet right after the free limits, before the speed figures, the data policy
  and the provider's own description: on `/p/groq` it moves from 4,540px to 2,349px down the page on a phone and
  from 2,769px to 1,431px on a desktop. Agent-assisted (#789).
- A provider page suggests comparisons with providers of the same main modality (Groq: SambaNova Cloud, Sarvam AI,
  Scaleway; no longer Jina AI, an embeddings API), with the published compare page when there is one and the
  interactive view otherwise. No compare page is added or removed (#789).
- Provider pages with published numeric limits lead their meta description with them, e.g. "Groq free tier: 30 RPM,
  1,000 RPD, 200K TPD, no card. Verified 24 Nov 2026 with source."; the others cut the free tier at a word (#789).
- The score reads as a place ("#N of M scored") with a bar of its six inputs, unknowns in grey, and the note that
  unknowns lower the score on purpose. The formula is unchanged (#789, #891).
- The 404 page has a search box that opens the explorer with the query and links six popular providers (#789).
- Public AI Inference Utility now records its prompt data policy: deleted chats (prompts and outputs) are removed from active systems within 30 days, subject to legal holds; technical logs are kept no longer than 90 days. The terms also route prompts to the model providers the user enables, who act as independent controllers with their own retention and training practices. Checked 2026-11-28 (#1102, issue #744).
- The README TL;DR row "The fastest inference" (Groq or SambaNova, "far
  faster than typical GPU-served APIs") had no source. It is now "Published
  speed figures", generated from `published_speed` and checked by a test:
  each provider's own figure for the model two providers publish, labelled
  as a claim that neither says applies to the free tier. The unsourced
  "fastest" wording also leaves the /best/ picks of Groq and SambaNova and
  Cerebras's `best_for` (#728).
- Guides: every plain link in a guide's table cells is now underlined, in the
  same style as the score and compare links, with its colour unchanged. Links
  set one level down in a cell (the "Published speed" and "Rated free model"
  notes, the model-family lines of the open-source guide) were told apart by
  colour alone (WCAG 1.4.1; axe `link-in-text-block`, from the post-brand QA
  pass). The guide pages carry a `guide-prose` class so the rule stays on
  guides; `scripts/guides-a11y.test.mjs` checks the rule and that the guides
  still emit such links (#1021).
- README: the terminal demo (`assets/demo.svg`) moves from the pre-brand green
  to the Cálida palette: the dark tokens of `site/styles.css` by default, the
  light-theme tokens on a light system. The drawing, text and animation are
  unchanged; the comment and title text now reach 4.5:1 or more.
  `scripts/demo-svg.test.mjs` fails on any colour that is not a token (#1021).
- Receipts backfill for the four yes/no flags (`card_required`,
  `phone_required`, `commercial_ok`, `openai_compatible`): every flag that
  holds a value now has a `field_checks` entry, and all but eight carry the
  provider's own sentence, registered in `data/quotes.json` with its page and
  date. The eight are official pages that render only with JavaScript or
  refuse non-browser clients; they stay `stated` without a quote. The 13
  providers that had no `field_checks` now have them. Where no official
  sentence supports a value, the flag is now unknown with its reason
  (`source_silent`) instead of an unsupported answer: most `openai_compatible:
  false` values, and several `card_required: false` and `phone_required: false`
  values, including Groq's `card_required`. Corrections from the providers'
  own pages: Alibaba Model Studio and Scaleway need a payment method
  (`card_required: true`), Cerebras' free Developer credit is not for
  production (`commercial_ok: false`), Gemini's unpaid quota may not serve
  users in the EEA, Switzerland or the UK (`commercial_ok: "conditional"`),
  and Mixedbread, Fish Audio, AI Horde, Runware and Modal now document an
  OpenAI-compatible API (`openai_compatible: true`). Checked 2026-11-26 and
  2026-11-27, agent-assisted (#949).
- `npm run validate` now enforces the receipts rule: a `card_required`,
  `phone_required`, `commercial_ok` or `openai_compatible` value (true, false
  or `"conditional"`) needs a `stated` `field_checks` entry with the
  provider's own sentence, registered in `data/quotes.json`. Otherwise the
  flag must be `null` with its reason. Eight official pages that
  `quotes:add` cannot read are listed in a time-boxed allowlist (until
  2026-12-31) in `scripts/lib/field-checks.mjs`. An entry fails once its day
  has passed or once it is no longer needed. See `docs/quotes.md` (#950).
- The regeneration bot runs again. `derived-fingerprints.json` now pins the
  gitignored build outputs under `site/` instead of every output git does not
  track, so it no longer depends on the git index. The never-committed
  `/contributors/` page was pinned by the bot's first build and dropped by its
  second (after `git add -A` staged it), which failed the idempotence check on
  every push to main since #953 and held back the site deploy.
  `scripts/regen-idempotence.test.mjs` pins it (#1032, issue #926).
- Regeneration bot cut-over, ready for `REGEN_MODE=push` and inert until then:
  in push mode a data pull request no longer regenerates or commits derived
  files. The required "Dataset integrity" check regenerates before its checks
  and blocks only derived files a pull request edits by hand, release pull
  requests that are not regenerated and drift outside the bot's allowlist; the
  site deploys after "Regenerate derived files" finishes on `main`; Lighthouse
  performance skips the bot's pushes. With any other mode every workflow
  behaves as before. See `docs/regeneration-bot.md` (#809). Agent-assisted.
- Maintenance: a post-merge regeneration workflow, `regenerate.yml`, in
  shadow mode and off by default (`REGEN_MODE` unset). After a push to
  `main` that changes canonical inputs it rebuilds the derived files from
  `main`, checks that every changed path is a generated target and that a
  second build changes nothing, then opens a draft pull request from
  `chore/regenerate-derived` through a dedicated GitHub App, or only reports
  the diff while no App is configured. Pull requests still ship their
  regenerated files until the switch to direct push; see
  `docs/regeneration-bot.md` (#715).
- Maintenance: the derived files of a pull request, as a patch. When a
  pull request's derived files differ from a fresh build, the "Dataset
  integrity" check lists them in its run summary and uploads them as the
  `regen-preview-patch` artifact, so they can be applied with
  `git apply --binary` without a local build. It started as a separate
  `regenerate-preview.yml` workflow while the regeneration bot was in
  shadow mode (#742), and now runs inside `verify.yml` instead of a
  second full build of every pull request. See `docs/regeneration-bot.md`.
- **Nothing changes for API and dataset consumers:** `generated` in
  `/api/v1/*`, the site's `providers.json`, the CSV column
  `dataset_generated`, `llms.txt` and the sitemap still means the date of
  the last dataset change, now derived from the newest date recorded in the
  data. In the canonical `data/providers.json`, `generated` is now the
  dataset release date and changes only with `version`; `date-released` in
  `CITATION.cff` is that release date. Data pull requests no longer edit
  `generated` or `CHANGELOG.md` (changelog entries are fragments in
  `changes/unreleased/`), so open data pull requests stop conflicting on
  those lines. The README freshness badge is served by the site and refreshed
  on every deploy (#702).
- Maintenance: CodeRabbit is no longer used on this repository. Its configuration (`.coderabbit.yaml`) is removed and `CONTRIBUTING.md` no longer mentions it; earlier CHANGELOG entries that mention it stay as they were (#1077).
- The 17 retired provider and comparison URLs that Google still knew (and reported as 404 in Search
  Console) now redirect: a retired provider to its section on `/not-free/`, a retired comparison to
  the interactive `/compare/?compare=a,b` view while both providers are listed, otherwise to
  `/compare/`. The map lives in `data/redirects.json`; each stub is `noindex`, carries a canonical
  link and stays out of the sitemap, and the build fails if a source is built as a real page again
  or a target does not exist (#890). Agent-assisted.
- Re-verified five of the twelve entries last verified on 2026-11-24
  (agent-assisted, official pages only, read 2026-11-27): Groq, OpenRouter,
  Cloudflare Workers AI, Cohere and Modal move `last_verified` to 2026-11-27.
  Their data policies, published speeds and flag quotes were re-read (#1043).
- Modal: the pricing page now gives the Starter plan 250 containers (was 100),
  with 10 GPU concurrency, 5 deployed crons and 1-day log retention unchanged (#1043).
- Groq: "no credit card required" is removed from `free_tier`, because no page
  read states it (`card_required` stays `null`, `source_silent`). The note on
  rate-limit scope now follows the page: organization level, not individual
  users (#1043).
- SambaNova keeps its 2026-11-24 verification: docs.sambanova.ai answers HTTP
  403 (a Vercel security checkpoint) to scripts and to headless Chromium, so the
  rate limits, Free Tier table and Preview-model note could not be re-read. Its
  stored values are kept and the affected `field_checks` say why (#1043).
- Re-verified the other six entries last verified on 2026-11-24
  (agent-assisted, official pages only, read 2026-11-27): Pinecone Inference,
  Moondream, Tencent Hunyuan (TokenHub), Datalab, Regolo and Google Agent
  Platform (express mode) move `last_verified` to 2026-11-27. Their data
  policies and flag quotes were re-read (#1044).
- Pinecone Inference: the pricing page now includes OpenAI's
  text-embedding-3-small and text-embedding-3-large on Starter, at 5M tokens a
  month each like the other embedding models, so `free_tier`, `free_limits`
  and `models_free` list them (#1044).
- Tencent Hunyuan: the TokenHub free package and API pages were updated on
  2026-11-27. The notes record that the free package page says all models
  under an account share the quota, and that it now lists credit packages for
  video and 3D generation models (#1044).
- Weekly re-verification batch for the week of 2026-12-01 (agent-assisted,
  official pages only, run 2026-11-25), with `field_checks` for the flags
  checked. AI Horde, SiliconFlow, Baseten and Camb.ai move `last_verified` to
  2026-11-25. AI Horde's rate limits now follow its service reference: 2/second
  and 90/minute per address on ordinary submit routes, 60/minute for text/chat
  status polling and a default account concurrency of 30. The per-API-key
  limits and the 10/minute image polling figure are gone, because the cited
  reference does not state them. SiliconFlow's phone requirement is now
  sourced: its privacy policy asks for a mobile number and a verification code
  at registration. Camb.ai's Free plan allows 500 characters per generation and
  watermarks videos. Its card requirement is not stated, and Baseten's card
  and phone requirements are still not stated. Nothing else changed for Baseten (#791).
- OVHcloud AI Endpoints' data policy and anonymous rate limit were re-read, but
  its catalog's Free labels could only be partly read, so it keeps its
  `last_verified`. Google Gemini could not be re-read, because its docs now
  redirect to aistudio.google.com, so nothing changed for Gemini (#791).
- Upstage's terms now show a version effective 2026-11-30, in which the quoted
  Article 22(6) sentence continues past "(including training)". The quote and
  its register entry drop the final period. The promotional exception is
  unchanged, so `trains_on_prompts` stays unknown (#791).
- Weekly re-verification batch for the week of 2026-12-08 (agent-assisted,
  official pages only, run 2026-11-25). Google Gemini, OVHcloud AI Endpoints,
  Cartesia, ElevenLabs and Gladia move `last_verified` to 2026-11-25 (#818).
- Google Gemini's free tier now lists the models its pricing page gives as
  "Free of charge" on the Free Tier: Gemini 4 Hydrogen, 3.8 Flash, 3.6 Flash,
  3.5 Flash-Lite, 3.1 Flash-Lite, 3 Flash Preview, 2.5 Flash-Lite, embeddings,
  the Flash TTS models and Gemma 4. Gemini 2.5 Pro and 2.5 Flash are deprecated,
  and API access to the 2.5 models is limited to existing users. Google's HTML
  docs now need scripts, so these facts were read from the official Markdown
  sources on ai.google.dev. Its terms page could not be read, so its data policy
  is unchanged (#818).
- OVHcloud AI Endpoints' catalog now marks ten models as Free. The new ones are
  three Olala-v1.0 text-generation models, so the entry now counts as a text LLM
  (`is_text_llm: true`). Stable Diffusion XL is being retired, with end of life
  on 2027-02-10 (#818).
- ElevenLabs' rate limits now give the Free plan's concurrency for each model
  family: 2 for Multilingual v2, 4 for Flash, 8 for Speech to Text and 6 for
  Realtime Speech to Text (#818).
- Fireworks AI's data policy was re-read (privacy notice last modified
  2026-09-16). Its $1 trial credit is not stated on the pages read, so it keeps
  its `last_verified` (#818).
- The source watch (#771) reported that the pages behind these quotes had
  changed. The quotes were re-read and their register entries refreshed, with
  no change to the data: Cartesia (its terms moved to www.cartesia.ai),
  ElevenLabs, Fireworks AI, AI21 Labs, AssemblyAI, Deepgram and Jina AI (#818).
- Weekly re-verification (agent-assisted, official pages only) of five entries
  last verified 2026-11-14, with `field_checks` for the flags checked. Cerebras,
  Pinecone Inference and Datalab move `last_verified` to 2026-11-24. Datalab now
  gives new accounts a one-time credit that does not expire ($10 at signup plus
  $10 with a card on a work email, $5 plus $5 on a personal one) instead of a
  monthly allowance, so it moves to `trial` / `trial-credit` with a sourced
  `no_expiry`; its free rate limits are 25 requests/min and 25 concurrent, and
  its phone requirement is now unknown (needs an account). Pinecone's card
  requirement is not stated by Pinecone, so `card_required` becomes unknown.
  Google does not say whether Gemini signup needs a phone, so its
  `phone_required` becomes unknown and the README TL;DR lists it as "No card;
  phone not confirmed"; its notes add that API access to the 2.5 models is
  limited to existing users and that 2.5 Pro TTS has no free tier. OVHcloud AI Endpoints'
  data policy was re-read; its Free model labels could not be read, so OVHcloud
  and Gemini keep their `last_verified` (#723, #725).
- Weekly re-verification batch for the week of 2026-12-15 (agent-assisted,
  official pages only, run 2026-11-26). Hugging Face, IBM watsonx.ai, LlamaParse,
  Mixedbread, Nanonets, Nutrient, Retell AI and Runware move `last_verified` to
  2026-11-26; their free tiers, headline numbers and catches match the
  providers' own pages (#875).
- IBM watsonx.ai's Lite limits (2 inference requests per second, 300,000 tokens
  per month) were re-read on the runtime plans page, so `free_limits.checked`
  moves to 2026-11-26 (#875).
- Novita AI updated its Terms of Service on 2026-11-26; the training sentence and
  the commercial-use clause are unchanged, and the dates in its notes are
  updated. Its rate-limit numbers could not be read from the docs page, so it
  keeps its `last_verified` (#875).
- Retell AI updated its Terms of Service on 2026-10-25; the recording and
  training sentence is unchanged, and the dates in its notes are updated (#875).
- Fireworks AI's data policy was re-read. Its $1 trial credit is still not
  stated on the pages read, so it keeps its `last_verified` (#875).
- The source watch reported changed pages behind the quotes of Novita AI,
  Retell AI and Runware. Every quoted passage is still on its page; the quotes
  of these three and of Fireworks AI, Hugging Face, IBM watsonx.ai, LlamaParse
  and Mixedbread were re-read and their register entries refreshed (#875).
- SambaNova Cloud re-read on its official pages (agent-assisted): `field_checks`
  now record why `phone_required` stays unknown (quickstart, plans page and
  terms are silent) and the sentence behind `commercial_ok: false` (all
  SambaCloud models are Preview models, for evaluation and developer
  experimentation only). Its card requirement still has two official pages that
  disagree. The free limits, models and notes are unchanged (#726).
- Re-verified Deepgram, AssemblyAI and Jina AI (agent-assisted, official pages
  only, read 2026-11-27): `last_verified` moves to 2026-11-27, and their
  data-policy sentences were re-read (#946).
- Deepgram: the no-expiry passage now quotes the current pricing FAQ; the no-card
  and commercial-use flags carry the providers' sentences; `phone_required` is
  `null` (`source_silent`) (#946).
- AssemblyAI: the free tier adds the pricing FAQ's 185 hours of pre-recorded or
  333 hours of streaming transcription; the no-card and commercial-use flags carry
  the providers' sentences; `phone_required` is `null` (`source_silent`) (#946).
- Jina AI: `commercial_ok` is now `conditional`: the hosted API is covered by the
  service terms, but jina-embeddings-v4 has no commercial option, through the API
  either. `card_required` and `phone_required` are `null` (`source_silent`) (#946).
- Re-verified the next ten oldest verifications (agent-assisted, official pages
  only, read 2026-11-26): Upstage, Fireworks AI, Smallest.ai, Veryfi, Voyage AI,
  NVIDIA NIM, W&B Inference, AI21 Labs and Novita AI move `last_verified` to
  2026-11-26. Poolside was re-checked but stays unverified (#939).
- Veryfi: numeric `free_limits` added (100 requests a month: the pricing FAQ
  counts one API request per document); the no-card and commercial-use flags now
  carry the providers' sentences (#939).
- Upstage: the FAQ no longer mentions sign-up free credits, so the free tier now
  says what the pages state (keyless testing from the docs and Playground, 10
  free runs per Studio agent) and records it as anonymous access;
  `commercial_ok` is `null` (`source_silent`) (#939).
- Voyage AI: the pricing page now agrees that rerank-3 and rerank-3-lite get
  200M free tokens and no longer lists voyage-code-2; `card_required` is `null`
  (`source_silent`) (#939).
- W&B Inference: `card_required` and `commercial_ok` are `null`
  (`source_silent`); the pricing page describes the Free plan as for personal
  development (#939).
- Poolside: `card_required` is `null` (`source_silent`); the Platform page no
  longer renders without scripts, so the October 31 shutdown notice could not be
  re-read (#939).
- Fireworks AI, AI21 Labs, Smallest.ai and Novita AI: card and commercial-use
  flags now carry the providers' sentences (#939).
- Berget AI: re-verified on 2026-11-29 after the weekly source watch (#1128).
  The pricing page no longer says a card is required at signup, and no other
  official page does (the terms say only that Berget may require payment
  details), so `card_required` goes back to `null` (`source_silent`). The Trial
  plan's rate limits now read "standard", as the page does (#1137).
- Re-verified five of the oldest verifications (agent-assisted, official pages
  only, read 2026-11-27): Contextual AI, Fish Audio, ModelScope, Pollinations.ai
  and Scaleway Generative APIs move `last_verified` from 2026-11-20 to
  2026-11-27. Their free tiers, limits and catches match the providers' own
  pages, and the quotes behind their flags were re-read (#1017).
- Pollinations.ai updated its Terms of Service on 2026-11-26. The commercial-use
  clause ("Model licences vary; verify before commercial use.") is unchanged.
  Its card and OpenAI-compatibility quotes now point at the README file on the
  default branch (#1017).
- Contextual AI: the billing guide cited for `card_required` now answers 404,
  so the check cites the pricing page and FAQ. The card requirement is still
  not stated (#1017).
- Fish Audio: the note on the free API model s2.1-pro-free now follows its
  launch post. It is built for experimentation and prototyping, with no SLA,
  uptime or TTFA guarantees, and requests may be used to improve model quality.
  The post does not support the earlier "smaller businesses" and "DPA" wording (#1017).
- Scaleway: the data policy was re-read (`data_policy.checked` 2026-11-27), and
  the flag checks now list only the pages read for them (#1017).
- NLP Cloud was re-checked but could not be read: nlpcloud.com answers HTTP 403
  to scripts and to a headless browser, so it keeps its `last_verified`
  (2026-11-20) and needs a reading in a normal browser (#1017).
- Re-verified the next six of the oldest verifications (agent-assisted, official
  pages only, read 2026-11-27): Speechify API, Twelve Labs, Unreal Speech,
  Unstructured, Alibaba Cloud (Model Studio) and Cerebras move `last_verified` to
  2026-11-27. Their data policies, published speeds and flag quotes were re-read (#1019).
- Unstructured: the pricing page now gives the Personal plan "$150 in credit,
  one time" with no card, instead of 10,000 free pages. Documents then bill per
  page, from $0.002 (Fast) and $0.010 (Balanced) to $0.030 (VLM). The Transform
  page still says the first 10,000 pages are free, and the notes say so. The
  limits (100 MB per document, 50 MB for MCP clients, one document per request)
  were re-read on the Transform limits page (#1019).
- Unreal Speech: the API docs, labelled Text-to-Speech API v7, list a Free rate
  limit of 2 requests per second, so `rate_limits` now gives it. The "no credit
  card" note is removed, because no page read states it (`card_required` stays
  `null`, `source_silent`). `best_for` no longer calls the 250K characters
  monthly, because the pricing page does not say so (#1019).
- Twelve Labs: the "no credit card", "indexed data expires after 90 days" and
  "not OpenAI-compatible" notes are removed, because no page read states them.
  `free_limits` now cites the new-billing rate-limit page (#1019).
- Speechify: Simba 3.5's 333K-character Free allowance is in force, so
  `free_tier` states it as current. The note on voice agents is removed,
  because no page read mentions them (#1019).
- Re-verified the eight oldest verifications (agent-assisted, official pages
  only, read 2026-11-26): Z.ai, OCR.space, Typhoon, Rime, Rev AI, Vercel AI
  Gateway, Sarvam AI and Photoroom move `last_verified` to 2026-11-26 (#925).
- Vercel AI Gateway: the free tier is now stated as a $5/month credit, and the
  getting-started page says free credits need a valid payment method on the
  team, so `card_required` is `true` (#925).
- Photoroom: `card_required` is `null` (`sources_disagree`): the API pricing
  FAQ says no card is needed, the terms say a Free Account must provide a
  payment method (#925).
- Typhoon: the API models page now lists four models (adds
  typhoon-v2.1-12b-instruct, drops five ids it no longer lists), and its
  rate-limit table adds typhoon-v2.1-12b-instruct. `commercial_ok`,
  `card_required` and `phone_required` are `null` (`source_silent`) (#925).
- Z.ai: `card_required` and `phone_required` are `null` (`source_silent`);
  `commercial_ok` keeps `true` with the terms' sentence recorded (#925).
- Rev AI: `card_required` is `null` (`source_silent`); a data policy is
  recorded (the terms allow training on speech-to-text Customer Content); the
  key page is linked (#925).
- OCR.space: card, phone and commercial-use flags now carry the providers'
  sentences, and a data policy is recorded (uploads deleted after processing) (#925).
- Sarvam AI: `commercial_ok` is now backed by the commercial licensing page;
  the unsupported "commercial production rights for Output" wording is replaced (#925).
- Rime and Photoroom: the API key pages are linked (#925).
- `robots.txt` now holds the whole crawler policy, reviewed in pull requests,
  instead of a block managed in Cloudflare.
  - Search engines and AI search or user agents may crawl every page: Googlebot,
    Bingbot, Baiduspider, PetalBot, OAI-SearchBot, ChatGPT-User,
    Claude-SearchBot, Claude-User and PerplexityBot. Baiduspider and PetalBot
    were blocked before.
  - AI training crawlers (GPTBot, ClaudeBot, CCBot, Google-Extended and the
    others the managed block listed) may fetch the machine-readable data
    files: `llms.txt`, `llms-full.txt`, `providers.json`, `providers.csv`,
    `feed.xml`, `changes.xml`, the sitemaps and `/api/`. They may not fetch
    the HTML pages.
  - The `Content-Signal:` line that Search Console flagged is gone, and so is
    the duplicate `User-agent: *` group.
  - `scripts/robots.test.mjs` parses the file and checks these rules (#767).
- SambaNova Cloud now records its prompt data policy: Customer Content is processed only as necessary to provide the service or as required by law, so prompts are not used for training; query logs are a separate category the terms allow for service improvement (SambaCloud Terms of Service, checked 2026-11-26) (#1104, issue #744).
- The published API schema `/api/v1/schema.json` now sets
  `additionalProperties: true` on every object (envelope, provider and nested
  objects such as `field_checks`), so a strict validator no longer rejects
  fields added within v1, such as `field_checks`, `published_speed` and
  `anonymous_access`. Listed fields keep their types, enums and required rules.
  The canonical `data/schema.json` stays closed, so `scripts/validate.mjs`
  still rejects a misspelt or undeclared field in the dataset. Clients holding
  an older copy of the schema should refresh it (`docs/api.md`).
  Agent-assisted (#760).
- Site: the Content-Security-Policy of every page is tighter. It adds
  `script-src-attr 'none'`, `font-src 'self'`, `manifest-src 'self'`,
  `worker-src 'none'`, `form-action 'self'` and `upgrade-insecure-requests`,
  and the two inline-script hashes are now computed by the build from the
  scripts it writes instead of being typed in by hand. Redirect stubs get
  `default-src 'none'`. A new test (`scripts/csp.test.mjs`) pins the exact
  policy, checks every inline script is hashed, and rejects inline event
  handlers, mixed content, unpinned third-party subresources and
  `target="_blank"` links without `rel=noopener` (#945).
- Site: with Google Analytics on, the `_ga` and `_gcl` cookies gtag writes
  after consent are now `Secure; SameSite=Lax` (`cookie_flags` in the gtag
  config); gtag's default set neither (#945).
- The embeddable widget renders with its styles again: the quoted `Segoe UI` font name
  closed the inline `style` attribute early, so the box lost its colours and border (#891).
- `/changes/`: the "no revision" months use the table's text font instead of the
  browser default (#891).
- Guides: the "Checked" date no longer wraps across two lines (#891).
- Counts read the same way everywhere: a provider page says "#N of 76 scored", and the
  production checklist guide counts every figure over the verified providers it
  says it covers, instead of mixing in the tracked total (#891). Agent-assisted.
- Maintenance: a weekly, report-only source watch (`source-watch.yml`,
  `scripts/source-watch.mjs`) re-reads every page cited in `data/quotes.json`
  the way `npm run quotes:add` reads it and keeps one "Source watch: quotes to
  re-check" issue: quotes no longer on their page, per provider, and fetch
  errors that lasted two runs in a row (404/410 at once). It is closed when a
  run is clean. Pages whose text changed while the quote is still present are
  listed as low priority. It never edits data, uses no secret, has only
  `contents: read` and `issues: write`, and lists our own ids and URLs, never
  page text; the run-to-run memory lives in the issue body, not the repository.
  See `docs/update-playbook.md#source-watch` (#771).
- The weekly re-verification batch (issue #4 and `npm run reverify`) now asks
  for at least 6 entries a week, the approved pace, and spreads same-day
  cohorts out: while a coming week has more than 8 entries becoming due (day
  61), entries due by then are pulled forward, oldest first, from 7 days old
  instead of waiting until they are 28 days old. Ties are broken by slug, so
  the batch does not depend on file order. This staggers the 45 entries
  verified on 2026-11-19 and 2026-11-20, which would otherwise all become due
  in the week of 2027-01-18 and overdue in mid-February. Agent-assisted (#766).
- Structured data: fixed the errors and warnings Google's Rich Results Test
  reported. Every `Dataset` node (on provider pages, `/not-free/`, `/api/`,
  `/quality/`, `/embed/` and the long guides) now carries a `description` (one
  sentence from the data: what is free, the verified-provider count and the
  data date) and the dataset's MIT `license`. Guide `Article`s name the
  maintainer as `author`, Tweakeo as `publisher`, the guide's OG image as
  `image`, and a `datePublished`. Every `datePublished` and `dateModified` is
  now a full ISO 8601 datetime with a timezone (`2026-11-24T00:00:00Z`). The
  home `Dataset` no longer has an `isPartOf` pointing at the `WebSite`, and
  provider pages are now `isPartOf` the `WebSite` and `about` the `Dataset`.
  `scripts/structured-data.test.mjs` walks every built page's JSON-LD and
  checks these rules (#904).
- The agreements table on `/agreements/` now scrolls from the keyboard and is
  announced by name ("Agreements in force"), like every other wide table. A new
  test (`scripts/table-regions.test.mjs`) checks every built page so that no
  scrollable table wrapper ships without `role="region"`, a name and
  `tabindex="0"` (#1151).
- The explorer and the provider pages show card, phone, commercial use and training on prompts through one flag, in that order, drawn with a shape as well as a colour: ✓ when it holds, ✕ when it does not, ~ when commercial use is conditional and a dashed ? when the provider's docs do not confirm it. Screen readers hear the whole answer, for example "Card required: unknown — not stated in the provider's docs" (#813). Agent-assisted.
- The modality filter of the explorer drops the emoji from its options, which screen readers announced ("speech balloon, Text / LLM"), and shows a small dot in the colour of the selected modality instead (#813, issue #792). Agent-assisted.
- Trial credits re-checked against each provider's own pages for all 42 trial providers (2026-11-27); no trial has ended (#965).
- Speechmatics: the $100 sign-up credit now lasts 12 months (`expires` was unset); the pricing FAQ says "Sign-up bonus, credit-pack credits and annual subscription credits last 12 months." (#965).
- Mixedbread: when the $5 Starter credit is used up, the pricing page says to upgrade to the Scale plan ($20/month); the standalone embedding and reranking APIs are no longer in the current docs, so the free tier now describes the managed search stores (#965).
- AssemblyAI: the notes now say the $50 credit does not expire and quote the billing FAQ's current wording (#965).
- Voicegain: the free tier now says the console signup page gives $50 with a business email and $5 otherwise (#965).
- `field_checks` recorded for fourteen more providers whose official pages
  were read on 2026-11-25 (UTC) and do not settle the flag (`source_silent`):
  `phone_required` for Speechmatics, Unreal Speech, Gladia, Rime, Cartesia,
  Fish Audio, Rev AI, Nutrient, Veryfi, Voicegain, Smallest.ai, CAMB.AI and
  Google Agent Platform express mode, and `commercial_ok` for Fireworks AI,
  Voicegain, CAMB.AI and Google Agent Platform express mode. The flags stay
  unknown; the site shows why and when they were checked (#738, issues #7 and #8).
  Agent-assisted: an AI agent read the pages and drafted the entries for
  maintainer review.
- Photoroom: `commercial_ok` is now `false`, sourced from its terms, which
  license Free Accounts "for your own personal, non commercial purposes"
  (#730, issue #8).
- `field_checks` recorded for nine providers whose official pages were read
  on 2026-11-24 and do not settle the flag (`source_silent`): `phone_required`
  for Moondream, Modal, Voyage AI, Twelve Labs, Retell AI and Regolo, and
  `commercial_ok` for Moondream, Voyage AI, Twelve Labs, Rime, Retell AI,
  Regolo and Unstructured. The flags stay unknown; the site now
  shows why and when they were checked (#730, issues #7 and #8). Agent-assisted: an AI agent
  read the pages and drafted the entries for maintainer review.
- Alibaba Model Studio and ModelScope: `phone_required` is now `true`. The
  Alibaba Cloud registration guide says an account registered with an email
  address "must complete secure phone number verification", and the ModelScope
  registration form asks for a mobile number and an SMS code (#743, issue #7).
- `field_checks` recorded for five flags whose official pages were read on
  2026-11-25 and do not settle them (`source_silent`): `phone_required` for
  IBM watsonx.ai, Unstructured, Photoroom and Poolside, and `commercial_ok`
  for Poolside. The flags stay unknown; the site shows why and when they
  were checked (#743, issues #7 and #8). Agent-assisted: an AI agent read the pages
  and drafted the entries for maintainer review.
- Maintenance: `npm run validate` now reports the data checks that only the
  build ran before: `data/not-free.json`, `data/stale-claims.json`,
  `data/redirects.json` and the ADVISORY-007 client-config guard. The rules and
  messages are unchanged and `scripts/build.mjs` still runs them. To prepare
  the website split, `scripts/validate.mjs` no longer imports an HTML renderer
  or reads `site/`: the guards moved to data modules (`scripts/lib/slug.mjs`,
  `not-free-data.mjs`, `stale-claims-data.mjs`, `free-limits.mjs`,
  `compare-pairs.mjs`), re-exported where they were. The provider-count check
  of `site/index.html` moved to `scripts/site-figures.test.mjs`, and
  `scripts/validate-graph.test.mjs` fails if the validator's imports reach a
  module that writes HTML. Every built file is unchanged (#1057).
- Veryfi: `commercial_ok` goes back to not stated (`source_silent`). The Starter API terms page, its only source, answers HTTP 404 (2026-11-30 and 2026-12-01), and the terms, pricing page and FAQ do not say whether the free API may be used commercially (#1176).
- Maintenance: the Cloudflare Worker that serves the site is asked to rebuild right after each GitHub Pages deploy of `main` (a `workflow_run` on "Deploy site"), not only every two hours, so the site follows a merge within minutes (#1073).
- The home page no longer jumps on a phone while it loads (PageSpeed measured a layout shift of 0.188): the menu is
  collapsed behind its button from the first paint instead of showing its links until the page script ran. Without
  JavaScript the links still sit under the brand. Both JetBrains Mono weights are now preloaded and declared in each
  page's head with `font-display: optional`, so a late font cannot re-flow the text either (#724).
- Stylesheets, scripts and fonts are linked with a hash of their content (`styles.css?v=…`), so a page never runs
  with an outdated script and these files can be cached for a long time (#724).
- `/.well-known/security.txt` (RFC 9116) points to private vulnerability reporting and SECURITY.md, and
  `/favicon.ico` no longer answers 404 (#724).
- Structured data for the pages that had none: `/models/`, `/compare/` and `/programs/` are a `CollectionPage`
  with the list of their pages, `/changes/` and `/updates` a `CollectionPage`, `/api/` a `WebPage` about the
  dataset, and each static comparison lists its two provider pages. Every list now points to pages of this site:
  the collections listed each provider's own docs, which Google ignores in a list (#735).
- Every comparison page in the sitemap is now linked from `/compare/` ("More comparisons"), and the credit-program
  pages link back to `/programs/`; 15 pages could only be found through the sitemap (#735).
- `/updates/page/2/` onwards carry `noindex,follow`: thin lists of commit titles that only the first page needs
  to be indexed for (#735).
- Every page advertises the weekly change feed (`changes.xml`), and both feeds carry their own URL
  (`atom:link rel="self"`) (#735).
- The comparisons, the coding tools and the API have their own social image instead of the site-wide one (#735).
- `/api/` says that the API answers plain `GET` requests: custom headers trigger a preflight the host refuses (#735).
- Cookie settings: when reopened from the footer, Escape closes the panel without changing the choice and returns
  focus to "Cookie settings" (#735).
- A coding-tool page linked the `.html` address of a collection (#735).
- Weekly re-verification (agent-assisted; quotes in the pull request) (#734, issue #4):
  - Moondream Cloud (`moondream`) and Modal (`modal`) re-confirmed against
    their own pages: `last_verified` and `data_policy.checked` moved to
    2026-11-24. `card_required` now has a stated source for both: Moondream's
    home page says no credit card is required, and Modal's billing guide
    says a payment method must be on file to use Modal at all. Modal's notes
    add that the $30 Starter credit covers compute only; free usage of
    Modal's Model APIs is not part of Starter since 2026-09-01.
  - SambaNova Cloud (`sambanova`): the Developer Tier is also capped at 20M
    tokens per day across all models. The Free Tier limits are unchanged.
  - Tencent Hunyuan (`tencent-hunyuan`): the international endpoints page now
    lives at www.tencentcloud.com (updated 2026-11-16), and its Silicon Valley
    host is tokenhub-us.tencentcloudmaas.tech.
- Maintenance: `scripts/workflow-policy.test.mjs` checks every workflow in
  `.github/workflows` for the rules the existing ones already follow: actions
  pinned by full commit SHA with a version comment, top-level `permissions:`,
  `persist-credentials: false` on every checkout, no checkout or repository
  script under `pull_request_target` or `workflow_run`, and no pull request,
  issue or comment text pasted into a `run:` script. A new workflow that drops
  one of them fails in its own pull request, with the file and line (#749).
- Maintenance: a failing Verify run on `main` (after a merge) now opens one
  "Verify failed on main" issue, comments on it while `main` stays broken and
  closes it on the next clean run, like the nightly Lighthouse performance
  check. The report job checks nothing out and can only write issues; pull
  requests never reach it. This is the alert the roadmap asks for before the
  strict up-to-date rule can be relaxed (#749).
- Maintenance: the weekly worklist (issue #4) now has a **Quote drift**
  section from the latest source watch: the providers and quotes no longer
  found, one checklist line per provider, and the fetch errors that have lasted
  two runs. It says so when the watch was clean or has not reported yet (#1135).
- Maintenance: the source watch no longer reports a quote that was recorded
  from a browser (`page_sha256: null`) as missing. A plain fetch can never find
  such a quote, so it now goes in its own "read in a browser, not checkable by
  this job" group (#1135).
- Maintenance: the same weekly run generates the status block of the trackers
  #7 (`phone_required`), #8 (`commercial_ok`) and #455 (`models_free`
  backfill) from `data/providers.json`. Only the text between the
  `AUTOGEN:status` markers is replaced, and an issue without the markers is not
  edited (#1135).

### Removed

- Novita AI leaves the dataset and moves to the "Notably NOT free" list
  (`data/not-free.json`, group `removed`). Its sandbox pricing doc no longer
  mentions the $100 promotional Sandbox credits, no official page read on
  2026-11-29 states a free credit or free tier for the Model API, and every LLM
  on its pricing page is priced above $0. `/p/novita` now redirects to
  `/not-free/#novita` (#1137).

## [2.14.2] — 2026-11-20

Released as a correction users are relying on: five providers whose free
access could not be confirmed leave the dataset, AI21's trial credit is
evaluation-only (`commercial_ok: false`), and NVIDIA NIM's rate limits and
requirements are no longer stated as confirmed. Three providers gain a prompt
`data_policy`. No dataset or API shape changes.

### Removed

- Arli AI, Nebius and Hume, which no longer offer the free access the dataset
  listed, and Clarifai and Ollama Cloud, whose free terms no official page now
  states. All five had been `verified: false`; they move to "Retired or
  removed" in the README. The dataset has 62 providers, all verified (#677).

### Changed and fixed

- AI21 Labs re-verified: the trial credit's validity is given as AI21 states
  it, three months in its docs and 7 days on its pricing page, instead of
  choosing one; the rate limits are re-confirmed (#677).
- NVIDIA NIM re-verified: the free credits for prototyping are confirmed, but
  no credit amount, rate limit or expiry is published, and the cited trial
  terms page now returns 404. The rate limits and the phone and card
  requirements become unconfirmed (#677).
- Novita re-verified: the 90-day validity of the Sandbox credits is not stated
  on any official page, so `expires` is unset; the commercial-use restriction
  is re-quoted from the current Terms of Service (#677).
- Alibaba Cloud Model Studio gains a prompt `data_policy`: no training on
  business data without consent, and inference prompts kept no longer than
  30 days by default (#678). Thanks @BloosomNet.
- Mixedbread gains a prompt `data_policy`: Free Tier data is kept
  indefinitely; whether it trains on it stays unconfirmed, because its privacy
  policy and terms disagree (#681). Thanks @aryankalantri.
- NVIDIA NIM gains a prompt `data_policy` from its API Trial Terms of Service
  (PDF): trial prompts and outputs may be used to improve NVIDIA products,
  including AI models, and are not stored after each session apart from
  fine-tuning and security logging (#680). Thanks @aryankalantri. The same
  terms restore the official source for evaluation-only use. The quote
  register can now read PDF sources (#682).
- AI21 Labs: `commercial_ok` is `false`. Its Terms of Use make a free trial an
  "Evaluation Product" for internal evaluation only (§5.2, §5.3), which covers
  the $10 trial credit. `last_verified` stays 2026-10-08 while AI21's pages
  still disagree on how long the credit lasts (#675). Thanks @BloosomNet.

## [2.14.1] — 2026-11-20

Released as a correction users are relying on: three providers no longer offer
the free access the dataset listed, and 44 of the 50 entries last verified on
2026-10-08 were re-checked against their providers' own pages. No dataset or
API shape changes. Provider availability, sampled model IDs and confirmed
values can change as sources are re-verified.

### Changed and fixed

- **No longer free, now `verified: false`:** Arli AI (paid plans only), Nebius
  (no published trial credit) and Hume (no published pricing) (#659, #660).
- Re-verification of the 2026-10-08 cohort, with every changed fact quoted from
  the provider's own page (#656, #659, #660, #661). Notable corrections:
  - Novita prices no LLM at $0.
  - Upstage no longer publishes a signup-credit amount (#658), and whether it
    trains on prompts is unconfirmed (#657).
  - Speechmatics has a single $100 balance; Speechify, W&B, Alibaba, Veryfi,
    Nutrient, Twelve Labs, Unstructured and Contextual AI terms were corrected.
  - Pollinations: publishable `pk_` keys return 401 since 2026-11-01.
- Baseten gains a prompt `data_policy` (#647). Thanks @BloosomNet.
- `models_free` samples refreshed with the largest-catalogue-first sampler
  (#662); Pollinations is read from its current public catalogue (#665).
- Site: the page heading sits inside `main`, navs are labelled, and the
  collections list only verified providers (#655); the home page inlines only
  the fields the explorer reads, from 282 KB to 241 KB (#664); a refreshed mark,
  PNG icons and web manifest, and new social images (#666, #667).
- README: the TL;DR leads, overlapping sections are merged, the contributors
  list moves to CONTRIBUTORS.md, and long catches in the top table are cut at a
  sentence with a link to the full text (#668, #669, #671). OpenRouter's free
  ceiling is 50 requests a day (1,000 after a $10 credit purchase). The "Notably
  NOT free" claim about OpenAI, Anthropic and xAI is dated 2026-11-20 with
  quotes, and Kimi's $1 minimum recharge is recorded (#670).
- Maintenance: a monthly workflow runs the link, source and quote checks and
  opens an issue when one fails; `check-sources` no longer reports large or
  compressed pages as dead (#673). One shared bounded reader, and the
  ollama-cloud model extractor is removed because its catalogue does not mark
  the free subset (#672). CHANGELOG sections for 2.10.0 to 2.12.0 (#674).

## [2.14.0] — 2026-11-19

Released as a correction users are relying on: AssemblyAI's paid gateway was
listed in the free client exports, and Mistral no longer offers a free API.
No breaking dataset or API shape changes. Provider availability, sampled model
IDs and confirmed values can change as sources are re-verified.

### Added

- The application-based Alibaba Cloud AI Catalyst Program in the separate
  credit-programme catalogue, rather than the free API provider dataset (#594).
  Thanks @abhi478jeetur-rgb.
- Five Sarvam AI serverless model samples compatible with the shared `/v2`
  endpoint, an official catalogue link and vision discovery. The `/v1`-only
  conversational variant is excluded from this shared-endpoint sample and explained in the provider notes (#626). Thanks @harshkanhat.
- Four Pinecone Starter model samples and four SiliconFlow China free-model
  samples, with qualified prompt-policy evidence. OVHcloud gains confirmed
  anonymous access without a signup phone and qualified prompt-policy evidence
  (#630, #631, #632). Unknown commercial permission, quotas and retention stay
  unknown where the sources do not establish them.
- Local provider changelog and reproducible release-snapshot preparation
  commands, and an automatically generated schema field reference (#616, #628).
- Copy controls and curl examples for every endpoint on the API page (#639).
- Site: a "Clear all filters" button under an empty result, and "/" to focus
  the search box (#648, #649).

### Changed and fixed

- Re-verified Datalab, Gemini, Groq, OpenRouter, Workers AI, Cohere, Cerebras and
  Mistral against official sources. Datalab's conflicting quotas are disclosed
  and its structured quota cleared; its opt-in training and result retention are
  recorded. Workers AI gains a qualified retention policy. OpenRouter loses
  retired model samples; Cerebras trial expiry and model-specific limits are
  clarified without temporary uplifts. Gemini notes the announced December 1
  API migration. Unknown fields remain unknown (#620).
- Discovery guides show verified providers and verification dates and
  distinguish image editing from generation (#621).
- Explained the source and limitations of Model quality scoring (#592).
  Thanks @duy-dev-26.
- Documented public-access boundaries for Together AI, Hyperbolic and DeepSeek
  (#610). Thanks @teotiabhumik-ship-it.
- Documented DeepInfra's billing requirement without adding an unsupported
  free allowance (#622). Thanks @Rishankgupta08.
- Clarified Ollama Cloud's unconfirmed card requirement and recorded the
  InclusionAI verification result (#623, #625). Thanks @harshkanhat.
- Kept MiniMax in the backlog: its official tutorial mentions a free quota but
  does not publish sufficient grant terms (#624, incorporating evidence from
  #634). Thanks @harshkanhat and @abhi478jeetur-rgb.
- Recorded Replicate's verified free-allowance limitation in the backlog (#598).
- Safer generated-conflict synchronization, and correct handling of mixed-case
  HTML raw-text elements and closing-tag syntax (#593, #596, #597).
- Clarified MCP boundaries and prepared gated npm/Registry distribution. Local
  MCP installations now require Node 22.14.0 or later; this dataset preparation
  does not publish an MCP package (#618, #629).
- Strengthened accessibility and security checks and clarified contribution
  and release guidance (#590, #614, #619, #627).
- Refreshed ten provider entries from official sources: Rime, Cartesia, Gladia,
  Mixedbread, NLP Cloud, Nutrient, AssemblyAI, Nebius, Sarvam and LlamaParse.
  Partial corrections keep the overall verification dates. Nebius's historical
  trial is explicitly unconfirmed, policy exceptions remain visible, and
  AssemblyAI's paid gateway is excluded from the free client exports (#642).
- The schema descriptions of `openai_compatible` and `openai_base_url` now say
  that they describe the listed free offering: paid-only compatibility does
  not set them (#642). No field was added or removed.
- MCP chat examples are limited to confirmed text/vision-only offerings, the
  embed widget counts only verified providers, and mobile navigation works
  without JavaScript (#642).
- Validator tests cover API-key host pinning (#637). Thanks @Aaqibhafeezkhan.
- Maintenance scripts read provider catalogues with a byte limit and never
  follow a redirect while sending an API key; the free-model sample now
  spreads across the largest publisher catalogues, and the probe no longer
  rewrites `models_free` (#643).
- Documentation links are generated only from `https://` URLs (#644).
- CI and site hardening: the commit policy runs from the base commit, Pages
  write permissions are limited to the deploy job, MCP inputs are bounded,
  and dataset tags are published only when the version changes (#636, #645,
  #646). Code-block copy buttons are visible on touch screens, copy results
  are announced through one status line, and the change-history pager keeps
  keyboard focus (#648).
- The repository tooling now requires Node 22, the version CI tests (#651).
- Documented the required checks, release-tag rulesets and the MCP release
  environment (#652).
- The private root `package.json` version now follows the dataset version.

### Removed

- Mistral (`mistral`): its [official usage limits](https://docs.mistral.ai/admin/billing-usage/usage-limits), checked 2026-11-14, say Free
  mode does not include API access; API keys require billing activation and
  pay-as-you-go (#620). Free Studio/Vibe budgets are not a free developer API.

### Consumer notes

- Do not assume that `mistral` remains present, sampled model IDs are stable or
  Datalab has a confirmed structured request quota.
- Local MCP users must upgrade Node separately. Dataset and MCP versions and
  publication approvals remain independent.
- `openai-clients.json` and the client exports list only endpoints confirmed
  for the free offering; AssemblyAI's paid gateway is no longer included.

## [2.13.0] — 2026-11-14

Changes from the v2.12.0 tag to the existing v2.13.0 tag at `74ebf8d23b644ce65323c56e88b2ff41a569b985`. Later corrections on main remain Unreleased; the tag is never moved.

### Added
- Optional provider-owned `playground_url` links and “Try it” buttons, first sourced for OCR.space (#588).
- Optional official `models_url` catalogue links, first sourced for Gemini, Groq and Mistral (#591). The CSV gains a `models_url` column; consumers should use column names. The JSON additions are optional and do not imply that every catalogue model is free.
- Explorer and JSON API entry points in the homepage hero (#582).

### Changed and fixed
- OpenRouter retention-policy evidence and upstream scope (#583).
- Source checks include provider claim evidence and avoid a cancellation-stream race (#574, #585).
- MCP remote JSON loading uses a total deadline; partial publication recovery is independent per destination (#576, #578). This dataset tag does not publish an MCP package.
- The first-provider tutorial explains data policy and quote registration. (#507). Thanks @Logic769.
- Contribution paths and repository automation were clarified, the weekly verification worklist was refreshed from main, the next improvement sprint was documented, test-harness listeners are closed, and Lighthouse was updated (#575, #579, #587, #581, #577, #580).


## Historical notes already present in v2.13.0

These retained entries span earlier versions and were previously listed under
Unreleased. They are already present in the immutable v2.13.0 snapshot and are
not additions in v2.14.0. Their time-relative wording is kept for traceability;
it does not describe the current catalogue.

### Corrected
- **Corrección:** the notes of the data policy rows of Voyage AI, Cartesia, Retell AI and LlamaParse said "the page names no plan". That was wrong: a search of each page for the words free, trial, paid and plan finds them (Cartesia: section 2.6 "Free Trials"; Retell AI: section 7 "Beta, evaluation, and trial services"; LlamaParse: section 6 "Payments, Billing, and Subscription Plans"). The Voyage AI note mattered most: its opt-out clause says that, if you opt out, "any credits or tokens for free usage of the Service may be automatically void", so the clause does name free usage and its `plan_named` is now `true`. What changes: those four notes, plus the ones of Scaleway and Moondream, now say only what was checked (the sentence or the clause names no plan, with the nearby section where there is one); `plan_named` is now set on the rows that had a sentence and no value (AssemblyAI `true`, ElevenLabs `false`, Cartesia `false`, Retell AI `false`). A statement about the whole page is kept only where the search finds none of the four words (AI21 and Fireworks AI).

### Changed
- **`/changes/` is now the one page for what changed**, with a section «Month by month» (the index of the monthly state reports) and a section «Week by week» (what it showed before). `/state/` is a redirect page to `/changes/#months` (GitHub Pages cannot send a server redirect, so it is a meta refresh with a canonical link, as `/collections/` and `/guides/` already are); the reports keep their URLs `/state/YYYY-MM/`, `/state/` leaves the sitemap and the footer entry «Monthly state report» goes. A test now checks that every internal link of every built page points to a file that exists.

### Added
- **`commercial_ok: "conditional"` and `commercial_ok_condition`** (dataset 2.12.0): the canonical dataset can record commercial use permitted only under documented provider conditions. API v1 preserves its existing `boolean | null` contract by projecting `"conditional"` to `null` while retaining the condition field, including in slices, picks and change values. Scoring and coverage treat it as unconfirmed, and commercial collections still contain only `commercial_ok: true`. First entry: AI Horde, based on its per-model licences and official FAQ give-back rule (#327).
- **`data/quotes.json` and the consistency check of the passages** (a register, not part of the API): every sentence a data policy row quotes, every phrase of a note between « » and every claim that a whole page names no plan has an entry with its page, the day it was read and how the text was made. CI checks that the register and the data agree, offline; it does not check that the page says that now (see `docs/quotes.md`). The reading is done in English: a Spanish copy of a page is never an "expired" passage.
- **`/api/v1/score.json` and `/api/v1/score.schema.json`**: the whole FLLMAPIHUB score (every eligible provider, with its parts and its confirmed inputs) in the stable API, with a JSON Schema at a stable URL. Contract v1, documented in `docs/api.md`. A new file, not a change to the dataset shape, so the dataset `version` does not change.
- **`data/sponsorships.json` and the page `/agreements/`** (a new file and a new page, not part of the API): every paid relationship has a row in the file, shown on `/agreements/` with a visible “Sponsored” label, and every relationship without money is a “Disclosure” line on the provider page. Nothing in the file reaches the score, `/api/v1/`, `llms.txt`, `providers.json`, the structured data of a page or the ranking. The only addition to the sitemap is the URL of `/agreements/`, which is not paid content. The validator rejects the words that the labels do not use (featured, partner, recommended).
- **`data_policy`** (dataset 2.11.0, a new optional field): what the provider itself says about your prompts on the free access, whether it trains on them (`trains_on_prompts`) and how long it keeps them (`retention`), with the provider's `source` and the day it was `checked`. No provider has one yet; the provider page shows a *Data policy* section only when the field is set, and a value is added only from the provider's own page.
- **`data_policy.plan_named`** (an optional field of `data_policy`, additive on `/api/v1/`): whether the provider's sentence about training names the free or trial plan (`true`), was read and does not (`false`), or was not checked (`null` or absent). `false` never means the free plan is covered, nor that it is not. The 13 providers that say they do not train now carry `false`, read one by one on 2026-10-15; the no-training collection marks each row "plan not named in the source".
- **`no_expiry`** (dataset 2.10.0, a new optional field): on a one-time trial credit, the provider's own statement that the credit does not expire, with its `source`, the day it was `checked` and the `quote`. Until now a trial credit with no end date was ambiguous (the provider says it does not expire, or nothing is known). First entries: Deepgram and Sarvam AI, from what each provider's own pages say (not from the terms a customer signs), read 2026-10-09; Sarvam's passage is on the rate-limits page of its docs, and its pricing page agrees. Nanonets stays *not confirmed*: its pages define credits in general as never expiring but say nothing about the sign-up credit. The provider page and the comparison show it and the API carries it; a trial credit with neither `expires` nor `no_expiry` now reads *not confirmed* on both pages (comparisons used to say *no expiry*).

### Removed
- **`partner` and `partner_note`** (two optional provider properties added to the schema in 2.11.0, released on 13 October 2026, and withdrawn after it): no provider ever carried them (none in `providers.json` of v2.11.0, no commit with `partner: true`) and no response of `/api/v1/` ever contained either one. What changes for a reader of the API: the published `/api/v1/schema.json` loses those two properties, `validate` now rejects both fields, and the `intro` of `/api/v1/best.json` says "Money adds nothing to the score" instead of "Being a partner adds nothing to the score". This is a withdrawal from a published v1 schema, even though no value changes; it is also written in `docs/api.md`. Paid relations live in `data/sponsorships.json`.
- **LMNT** (`lmnt`): lmnt.com now says "LMNT has shut down" and the docs URL no longer resolves (checked 2026-10-08). Removed under the inclusion criteria: an entry leaves when the provider ends free access entirely.

### Data
- **Free limits, batch 1 (2026-10-09).** OCR.space, OVHcloud AI Endpoints, Twelve Labs, Datalab and Pinecone Inference gain `free_limits`, each with the provider's own page and the day it was read. Datalab's own page gives 10 requests per minute and 5 concurrent on the free tier, not 25: the entry's `rate_limits` text now follows it.
- **Re-verification — batch 3B (2026-10-08).** Jina AI, Mixedbread, Ollama Cloud, ModelScope, OCR.space, LlamaParse, Nanonets, Moondream, Nutrient and Photoroom were re-checked against their own pages. Corrections:
  - Ollama Cloud's free plan is now credit-based with a monthly reset. The 5-hour and weekly limits are gone.
  - ModelScope's free calls are now paid in daily "Magicubes".
  - OCR.space's Engine 3 quota is now 1,000 a month.
  - Moondream publishes 2 requests per second.
  - Nutrient has a new docs URL.

## [2.12.0] — 2026-11-14

Backfilled on 2026-11-20 from the merged pull requests between the v2.11.0 and v2.12.0 tags (`769f7d7`). The tag had no release notes; this section summarises its 182 first-parent commits and does not move the tag. Dataset: 68 providers, `generated` 2026-11-14.

### Added
- `data_policy` grows from a handful of rows to 26 of 68, each from the provider's own page; a register of the quoted passages (`data/quotes.json`), an offline consistency check, `verify-quotes` to re-read them and `quotes:add` to add a provider's entries (#271, #357, #376, #378, #380–#383, #459, #484).
- `plan_named`: whether the quoted sentence names the free plan (#372). A "does not train on your prompts" collection and explorer filter (#289, #291).
- Conditional `commercial_ok` with a reason (#327, thanks @Enard52), and commercial-use confirmations for several providers (#401–#403, #406, #412).
- New pages: `/coverage/` (what the dataset does not know yet) (#264), Free GPU compute (#275, #297) and `/coding-tools/` (#356), apart from the ranking, with their JSON (`/api/v1/free-gpu.json`, `/api/v1/coding-tools.json`) and `/api/v1/score.json` (#263, #299); `/methodology/` and `/contributing/` rendered from the repository documents (#503).
- Guides for reranking and vision, and collections of renewing allowances and signup credits (#500); a sourced summary on each provider page (#502).
- A providers CSV, a CLI to scaffold provider rows and an external source-link check (`check-sources`).
- CI: Lighthouse accessibility and performance budget (#268), OpenSSF Scorecard (#267), commit-policy check (#331), AI-trailer alert (#333), first-issue greetings and first-merge thanks (#338, #475).

### Changed and fixed
- Accessibility: captions and header scopes on every table, keyboard-reachable filter chips, announced result counts, 320 px reflow, underlined links in running text and visible focus rings (#343, #359–#368).
- Site: a green header, a shared page hero and footer, `/changes/` as the one page for what changed, a daily deploy that refreshes the star count, and a 404 built with the shared layout (#407, #419, #426, #491, #493).
- Security: provider metadata is validated at output sinks, bounded document fetches, safer quickstart encoding, LiteLLM YAML comment-injection prevention, release tagging restricted to pushes on main, and redacted local MCP paths.
- Data: re-verifications including Tencent Hunyuan and SambaNova; Ollama Cloud flagged for re-verification; Clarifai's unverified status explained; Hugging Face Spaces ZeroGPU added to Free GPU compute (#398).
- `validate` rejects a `generated` date after today (UTC) (#392). Tests run every `scripts/*.test.mjs` on disk, and portably on Windows (#384).
- Docs: `RELEASING.md` and the release template (#292), branch and identity rules (#470, #472), `CONTRIBUTORS.md` generated from merged pull requests (#332).
- MCP: a publication path, disabled until the owner approves it (#342); dependency updates.

## [2.11.0] — 2026-10-13

Backfilled on 2026-11-20 from the [v2.11.0 release notes](https://github.com/pacocartones/free-llm-api-hub/releases/tag/v2.11.0), which also cover v2.10.0.

### Added
- `data_policy` per provider: `trains_on_prompts`, `retention`, `source` and `checked`. A provider that does not state it on a page we could cite stays empty; that does not mean it trains (#254).
- The top 10 comes from the score, with a podium of three and a public methodology page (#253).
- `data-category` and `data-sort` attributes for the embeddable widget (#242). Thanks @mananbharti.

### Changed and fixed
- Tests: the regex tag filters in the build tests are replaced by string search (#252).

## [2.10.0] — 2026-10-10

Backfilled on 2026-11-20 from the v2.11.0 release notes and the 41 commits between the v2.9.1 and v2.10.0 tags. v2.10.0 was tagged without a release notes page.

### Added
- The FLLMAPIHUB score engine and the public editorial ratings file (#232), with the score inputs per provider (`is_text_llm`, `model_tier`, `free_limits`), each with its source (#231).
- `no_expiry` for trial credits that the provider says do not expire (#245).
- `free_limits` for OCR.space, OVHcloud, Twelve Labs, Datalab and Pinecone Inference (#243); a `models_free` sample for Vercel AI Gateway (#238).
- A provider compare view and static compare pages, and keyboard navigation for the explorer table (#214, #215).
- LiteLLM and OpenAI client configs, a published schema and an API stability policy (#209).
- A weekly change feed, a monthly state report and a report-a-change button (#210).
- An MCP server over the dataset (`packages/mcp`, not published) (#211).

### Changed and fixed
- Score: friction counts as confirmed when one of its two parts is known (#234).
- SambaNova Cloud: `card_required` is unconfirmed because its own pages disagree (#233), and other re-verifications (#246, #250, #251).
- Weekly re-verification batches (#217, #218, #220, #221, #226, #230); LMNT was removed from the dataset (#217).
- `rate_limits` states limits, never models or prices, and validation enforces it (#216); `category` follows `free_type` (#223).
- Site: menu and footer reorganised (#239), a complete sitemap with absolute canonicals (#229), Lighthouse accessibility of at least 95 on key pages (#235), no horizontal scroll from 360 to 860 px (#247–#249), explorer filters and sorting fixed (#213).

## [2.9.1] — 2026-10-08

Dataset snapshot: 24 providers re-verified against their own docs, and the date-dependent CI failure fixed. No schema change.

### Data
- **Re-verification — 2026-10-08, 24 providers.** Every entry last verified in early or mid-August was re-checked against the provider's own pages, ahead of the 2026-11-12 cliff.
  - **Corrected:**
    - Groq: `llama-3.1-8b-instant` and `llama-3.3-70b-versatile` are now Enterprise / Contact Sales.
    - Cerebras and OpenRouter: retired models dropped from the samples.
    - Google Gemini: free-tier numbers are no longer in the public docs.
    - Mistral: Free-mode training is opt-out, not opt-in.
    - Hugging Face: no Inference Providers credit on the Free plan.
    - SiliconFlow: the $0 models are on the China platform and need real-name verification; new `docs_url` and base URL.
    - Novita AI: the $100 credit is for Agent Sandbox usage.
    - Alibaba Model Studio: 90-day quota.
    - Modal: a payment method is required.
    - Scaleway: published rate limits.
  - **Confirmed:** Cloudflare Workers AI, OVHcloud AI Endpoints, Fireworks AI, Baseten, Cohere, IBM watsonx.ai, Nebius, AI21 Labs, NLP Cloud, NVIDIA NIM and Z.ai.
  - **Not re-dated:** SambaNova, whose own pages disagree on whether the free tier needs a card.
  - **Marked unverified:** Clarifai, whose docs domain no longer resolves.
  - [#197](https://github.com/pacocartones/free-llm-api-hub/pull/197), [#205](https://github.com/pacocartones/free-llm-api-hub/pull/205)
- **Datalab:** `phone_required` confirmed `false`; free-tier rate limit corrected to 25 requests/min. Thanks @piyusshhjangid. [#198](https://github.com/pacocartones/free-llm-api-hub/pull/198)
- **Attribute enrichment — batch 2 (flags + base URLs).** Resolved 13 more `card_required` nulls (12 need no card — SiliconFlow, Z.ai, Scaleway, Moondream, Sarvam, Gladia, Tencent Hunyuan, Contextual AI, LMNT, Rev AI, Poolside, Smallest.ai; Retell AI captures a card at signup per its Stripe case study) and closed the `openai_base_url` gap for OpenAI-compatible providers (Cohere `api.cohere.ai/compatibility/v1`, IBM watsonx `us-south.ml.cloud.ibm.com/ml/v1`, Novita `api.novita.ai/openai`). `card_required` gap 16 → 3 (Baseten, Arli AI, Camb.ai — card policy not stated on current pricing pages).
- **Attribute enrichment — batch 1 (tri-state flags).** Resolved five `openai_compatible` nulls (Mistral and AI21 are OpenAI-compatible, with `openai_base_url` added; Speechify, Gladia and Rime are first-party REST APIs) and five `card_required` nulls (Mistral, NVIDIA NIM, Unreal Speech and Cartesia need no card; Modal's full $30/month credit requires a payment method, so `card_required: true` with a clarifying note). `card_required` gap 21 → 16; `openai_compatible` gap 5 → 0.
- **Paced re-verification — batch 2026-08-14.** The 6 oldest providers re-checked against their own docs: Vercel AI Gateway (the $5/month free credit is now stated in the docs, and BYOK is not available on the free tier), Jina AI (embeddings now v5), and Deepgram, AssemblyAI, Mixedbread and Arli AI re-confirmed unchanged. `last_verified` moved to 2026-08-14. [#151](https://github.com/pacocartones/free-llm-api-hub/pull/151)
- **Paced re-verification — batch 2 (2026-08-14).** The next 6 oldest providers re-checked against their own docs: Ollama Cloud, AI Horde, ModelScope (API-Inference), Pollinations.ai, Runware and Pinecone Inference. All six already matched their live docs (no drift); only the `last_verified` dates moved to 2026-08-14. [#155](https://github.com/pacocartones/free-llm-api-hub/pull/155)
- **Paced re-verification — batch 3 (2026-08-14).** Speechmatics replaced its recurring allowance (3,000 min/month + 1M chars) with a one-time $100 credit (no card) on 2026-07-31 — the entry moved from ongoing to trial and its free tier was rewritten. Nanonets gained a note (credits never expire). Twelve Labs, OCR.space, LlamaParse and Moondream re-confirmed unchanged. [#160](https://github.com/pacocartones/free-llm-api-hub/pull/160)
- **Paced re-verification — batch 4 (2026-08-14).** The next 6 oldest providers (Speechify, Hume AI, Unreal Speech, ElevenLabs, Sarvam AI, Gladia — all audio/TTS) re-checked against their own docs: all six already matched (no drift), only `last_verified` moved to 2026-08-14. [#162](https://github.com/pacocartones/free-llm-api-hub/pull/162)
- **Paced re-verification — batch 5 (2026-08-14).** Rime now states "No credit card required" (`card_required` null→false) and has an internal inconsistency (the pricing table says ~800 free minutes while the FAQ/docs say 3,000 — recorded in the notes). Voyage AI's free bucket now lists `voyage-code-4` (launched 2026-08-13) instead of `voyage-code-3`, plus `voyage-4-large` and `voyage-multimodal-3`. Tencent Hunyuan noted the TokenHub migration. Contextual AI, Cartesia and LMNT confirmed unchanged. [#164](https://github.com/pacocartones/free-llm-api-hub/pull/164)
- **Paced re-verification — batch 6 (2026-08-14).** The next 6 oldest providers (Fish Audio, Camb.ai, Rev AI, Unstructured, Nutrient, Photoroom) re-checked against their own docs: all six already matched (no drift), only `last_verified` moved to 2026-08-14. Nutrient's Data Extraction API free tier was double-checked against its dedicated pricing page (5,000 credits/month, no card — unchanged).
- **Paced re-verification — batch 7 (2026-08-14).** Poolside's free access is now described as "free for a limited time" (not perpetual) and the free models are Laguna M.1 (225B) and Laguna XS.2 (33B, open-weights) — the entry moved ongoing→trial and `free_type` perpetual→trial-credit. Upstage's $10 signup credit is gone: the API is now paid prepaid (commitment tiers from $100/mo) with Solar Pro 4 free as a limited-time promo and 10 free Studio agent runs. Voicegain gained its documented rate limits (4 concurrent requests or 4 hours of audio/hour). Veryfi, Smallest.ai and Retell AI confirmed unchanged. This closes the October re-verification cliff.

### Fixed
- **Required check no longer fails by date.** `derived-fingerprints.json` pinned the per-provider badges, whose colour depends on the age of the verification. Any pull request built on a later day than main's last regeneration therefore failed, whatever it changed. The badges are now excluded like `site/p/`, and checked directly by a test. [#202](https://github.com/pacocartones/free-llm-api-hub/pull/202)

### Changed
- **CodeQL is now weekly-only.** The broad static scan moved from every PR/push to a Monday schedule (plus manual dispatch), cutting the biggest single slice of per-PR Actions minutes. The per-change security signal stays: the explorer XSS regression suite gates every PR inside `verify.yml`.
- **Model-sample backfill degraded to local on-demand.** `backfill.yml` (the last scheduled job) is deleted: `models_free` is refreshed with `npm run models -- --write` locally, then `npm run build && npm run og && npm test` and PR'd like every other change. This removes the weekly Actions minutes and the `BACKFILL_PR_TOKEN` requirement entirely.
- **README Contributors section is now deterministic.** It renders from the committed `data/contributors.json` (refreshed via `scripts/update-contributors.mjs`) instead of being mined from `git log` inside the build — the old approach was self-referential and blocked external PRs at the drift gate (a contributor's own unmerged commit rewrote the README). Personal-email contributors also get a profile link via an optional `login` field.
- **Backfill PR path.** `backfill.yml` no longer dispatches `verify.yml` (a `GITHUB_TOKEN` cannot chain workflows — it returned HTTP 403), and a live drift test showed the same token also cannot open the PR (`createPullRequest` is denied). The branch is pushed but no PR appears, so the weekly backfill needs a `BACKFILL_PR_TOKEN` (PAT) or the repo's "Allow GitHub Actions to create and approve pull requests" setting before it can ship anything.
- **Fingerprint gate excludes self-referential files.** `updates.html`, `feed.xml` and `api/v1/history.json` are derived from `git log`, so their bytes change on every squash-merge; they are no longer part of `derived-fingerprints.json`, which removes the post-merge pin-refresh chore. [#154](https://github.com/pacocartones/free-llm-api-hub/pull/154)

### Added
- **Serializer/schema drift test.** `ORDER` in `_serialize.mjs` must match the provider properties in `data/schema.json`. Thanks @mananbharti. [#201](https://github.com/pacocartones/free-llm-api-hub/pull/201)
- **Quickstart on every provider page.** Non-OpenAI-compatible providers now ship a copyable curl + Python skeleton (Bearer auth, with the endpoint path left to the official docs) alongside the existing OpenAI-SDK quickstart that OpenAI-compatible providers already had.
- **"Recently re-verified" panel on the explorer homepage.** The 10 providers re-checked most recently (by `last_verified`) are surfaced server-rendered on the homepage, each linking to its full per-field change history. Deterministic by design — the per-field diff itself lives on `/updates` and `api/v1/history.json` (git-mined, regenerated on deploy), since a git-mined inline list would be self-referential and could never pass the drift gate.
- **Auto-tag on dataset version bump.** `tag-release.yml` creates the annotated `vX.Y.Z` tag when `data/providers.json` advances (idempotent no-op if the tag already exists), so "pin a snapshot" for programmatic consumers stops depending on a human remembering to tag.
- **`scripts/generate-gfis.mjs`.** Recomputes the tri-state umbrella issues (#7 phone_required, #8 commercial_ok) from the data and refreshes their titles/checklists, so the unverified counts can never go stale again.
- **Contributor on-ramps diversified.** The good-first-issue pool now spans "write a test", "improve the explorer UI" and "document the re-verification process" (previously all "confirm a field"); the existing `new-provider` and `inaccuracy` templates cover adding a provider and reporting drift; every good-first issue carries the `hacktoberfest` label.
- **Auto-generated README Contributors section.** The list of external contributors (name + contribution + PR link) is now rendered from git history instead of hand-maintained, so it can never go stale again (it had silently dropped two contributors: Victoria Odalo #112 and MikeGatsby #117).
- **`/api/v1/best.json`.** The editorial top 20 is now served as static, machine-readable JSON (rank + the "why" per pick + each pick's full verified profile), alongside the existing `/best/` page.

### Docs
- **Contributor guide for Hacktoberfest.** How to claim an issue, what gets merged, a PR template that fits code and data, and the real first-time-contributor CI approval policy. [#203](https://github.com/pacocartones/free-llm-api-hub/pull/203), [#204](https://github.com/pacocartones/free-llm-api-hub/pull/204)
- **SECURITY.md automation table** now lists the five workflows — including the weekly `backfill.yml` (`contents: write` / `pull-requests: write` over an `automated-backfill/*` branch + PR) — instead of claiming "no write-capable automation". [#152](https://github.com/pacocartones/free-llm-api-hub/pull/152)
- **README restructured around the editorial top 20.** The two full provider tables (all 69) are replaced by a single top-20 table driven by [`data/best.json`](data/best.json), extended from 10 to 20 picks. The full dataset stays one link away through the explorer and JSON API; the README drops from ~50 KB to ~28 KB.

## [2.9.0] — 2026-08-14

### Data
- **W&B Inference added** — $100/month of Serverless Inference credits on the Free plan (default spending cap, limited-time offer), OpenAI-compatible at `api.inference.wandb.ai/v1`. Verified against the usage-limits docs (2026-08-14).
- **Typhoon (SCB 10X) added** — the FAQ describes the API as "a research showcase and free to use"; Thai-language models incl. `typhoon-v2.1-12b-instruct` and `typhoon-ocr`, OpenAI-compatible at `api.opentyphoon.ai/v1`. Verified 2026-08-14. [#149](https://github.com/pacocartones/free-llm-api-hub/pull/149)
- **Typhoon — modalities extended to audio.** Re-verified 2026-08-14: the ASR docs page documents Typhoon ASR Real-Time on the hosted OpenAI-compatible API (`typhoon-asr-realtime`, 100 reqs/min), alongside the LLM and OCR catalog.

### Added
- **`/best` — the editorial top 10.** [`data/best.json`](data/best.json) holds the hand-picked ranking and a "why" per pick; the build validates every slug against `data/providers.json` (duplicate or unknown slugs fail the build) and renders the page with live verified data. Sitemap and robots flow through the normal pipeline.
- **Weekly model-catalog backfill.** `backfill.yml` (deleted 2026-08-14) refreshes `models_free` from the providers' live public `/models` endpoints every Monday (03:00 UTC) and opens a PR via `GITHUB_TOKEN` — never a direct push to `main`. It regenerates every derived artifact, runs the full test suite and the drift gate on the branch, then dispatches `verify.yml` so the PR's content gets the same check as a human PR.
- **Generated outputs are fingerprinted.** Every gitignored build output is gated by a sha256 `derived-fingerprints.json`, so a regenerated-but-uncommitted payload cannot silently diverge.

### Changed
- **Re-verification is local and on demand; model samples are scheduled.** `regenerate.yml`, `maintenance.yml`, `probe.yml` and `og-regenerate.yml` are deleted. Derived files are regenerated and committed in the same PR (`npm run build`, `npm run og`), and the weekly re-verification pass runs on demand via `scripts/reverify.mjs` (agentic Layer 3 of the [update playbook](docs/update-playbook.md)). `verify.yml` (the required "Dataset integrity" check) now fails a PR whose generated files are out of sync, and `badge-freshness.json` is excluded from the diff-gates because it is date-relative by design. The one scheduled Actions job is the model-catalog backfill above, which ships through a PR and never writes to `main` directly.
- **`fetch-models` guards its own registry.** A public extractor that vanishes from the `PUBLIC_REQUIRED` registry (the ollama-cloud incident) now fails CI instead of silently skipping the provider; the ollama-cloud extractor was restored.
- **Honest sorting.** The "What's free" column sorts by the `free_type` taxonomy (not prose text), and the Verified column sorts by `last_verified` date, not the boolean.
- **Deploys are verified live.** `pages.yml` now runs a `verify-live` job after each deploy: the committed sitemap must byte-match the deployed one (with retries for edge propagation) and every URL of the published sitemap must answer HTTP 200.
- **The site's freshness card reports the 90-day SLA, not a 7-day window.**
- **Site polish.** Navbar Home link removed (the logo is the home link); the quick-pick filters (Starter / OpenAI drop-in / Speech) are gone; the trust line above the table was dropped and the live verified badge moved into the hero; the Verified column stacks the check and the date, centered; the footer was trimmed (Updates moved to Project; Changelog, Guides & Collections and Notably NOT free removed) with a bigger, brighter brand block; the README header now shows the (animated) logo without the title text or the generated stats line; legal pages now use the project email admin@freellmapihub.com everywhere. The hero stat read "verified in last 7 days" and was permanently near zero at the project's real cadence; it now shows the oldest verification against the 90-day SLA (green < 60d, amber 60–90d, red > 90d), with the thresholds shared from `scripts/lib/rules.mjs`. The trust line no longer claims a weekly re-check that nothing enforces.

## [2.8.0] — 2026-08-11

First external contribution, and the plumbing that lets the project live past one person: Novita AI's commercial-use terms resolved by the first outside pull request, a computed contributor count on the README, and a CI pipeline that regenerates derived files without a maintainer in the loop.

### Data
- **Novita AI — `commercial_ok: false` (first external contribution).** The Novita Terms of Service clause covering commercial exploitation was found, quoted in `notes` and dated (verified 2026-08-10): the free tier is not commercial-use allowed. Sourced and submitted by the project's first external contributor, [@JhansiOruganti-43](https://github.com/JhansiOruganti-43) — see [#27](https://github.com/pacocartones/free-llm-api-hub/pull/27).

### Fixed
- **The freshness badge can now actually decay.** It was graded on the share of entries inside the 90-day SLA. Because the list is re-verified in sweeps, that share could not leave bright green until ~21 of 67 entries had gone overdue — roughly four months of total silence. It reported whether the project was alive, not whether the data was fresh. The badge is now graded on the **oldest verification in the list**, in the same three buckets the re-verification worklist already prints: green under 60 days, amber past 60 (due soon), red past 90 (SLA breached). One forgotten row moves it. Message goes from `67/67 verified <90d` to `67/67 verified · oldest 27d`, so the coverage number is still there.
- **The per-provider embed badges (`/badges/<slug>.json`) decay too.** They were bright green for any verified entry regardless of age — an embed placed in someone else's README stayed green forever. Same colour rule as the repo badge now.
- **The README stopped hiding confirmed card walls.** `card_required: true` rendered no pill in the README tables while the provider pages and the explorer both showed one, so on the project's most-read surface a confirmed payment gate looked identical to an unconfirmed one. Affected Cerebras, IBM watsonx.ai, Nebius, NLP Cloud and OVHcloud AI Endpoints — four of the five otherwise showing an all-positive flag row. Now rendered as `💳 card required`.
- **`null` no longer ranks as a confirmed "no" in the "Recommended" order.** `card_required: true` and `phone_required: true` scored zero, exactly like `null`, so a provider *confirmed* to gate signup behind a card sorted level with one nobody had checked. Both flags are now symmetric (`false` +n, `true` −n, `null` 0) like `commercial_ok` already was, and `null` sits between the two.

### Changed
- **One definition of the freshness SLA.** `SLA_DAYS`/`DUE_SOON_DAYS` moved into [`scripts/lib/rules.mjs`](scripts/lib/rules.mjs); `build.mjs` and `staleness.mjs` import them instead of each carrying a copy. The badge and the worklist can no longer disagree about what "overdue" means.
- **Nine new pipeline tests** covering the badge's three colour states, its decay over time, the coverage floor, the internal consistency of the shipped badge file, the README card pill, and the tri-state ranking rule.
- **The external-contributor count has one home and is covered by tests.** The counter moved into `scripts/lib/contributors.mjs` (since removed) (same single-source pattern as `lib/history.mjs`); three new pipeline tests pin the rule (maintainer + bots excluded, dedupe by email) and that the README stats line matches the real, stable count — [#107](https://github.com/pacocartones/free-llm-api-hub/pull/107).

### Docs
- **README: `## Contributors` + a computed contributor count.** The generated stats line now ends with `**1** external contributor`, mined from the git history of `data/providers.json` (humans other than the maintainer and bots) — social proof computed, not claimed — plus a Contributors section crediting the first PR. [#102](https://github.com/pacocartones/free-llm-api-hub/pull/102)
- **CONTRIBUTING: "Your first PR from a fork: the checks may wait".** First-time contributors now know their workflow runs are held for maintainer approval and that a comment on the PR unblocks them — the exact friction the first external PR hit. [#102](https://github.com/pacocartones/free-llm-api-hub/pull/102)

### Project
- **OG images auto-heal on data pull requests.** A new workflow regenerates `site/og/` from the PR's `data/providers.json` and pushes it back to the PR branch, so the "Dataset integrity" check passes without a maintainer in the loop. Scripts run from the base branch, never the PR head — a data PR can't execute its own code with write permissions. [#103](https://github.com/pacocartones/free-llm-api-hub/pull/103)
- **The regenerate bot delivers via PR instead of a direct push.** `main` requires the "Dataset integrity" status check, which a bot commit can't report before the push it would trigger — branch protection silently rejected its direct pushes and `main`'s derived files drifted. The bot now opens `bot/regenerate` → `main`, running the same checks as every other change. [#103](https://github.com/pacocartones/free-llm-api-hub/pull/103), [#104](https://github.com/pacocartones/free-llm-api-hub/pull/104), [#106](https://github.com/pacocartones/free-llm-api-hub/pull/106)
- **CodeRabbit quiet on issues.** Issue enrichment (auto "Related PRs" / plan comments on new issues) disabled; PR reviews stay on. [#103](https://github.com/pacocartones/free-llm-api-hub/pull/103)

### Contributors
- **First external contribution** — [@JhansiOruganti-43](https://github.com/JhansiOruganti-43) confirmed Novita AI's free tier is not commercial-use allowed (`commercial_ok: false`, source clause quoted in `notes`; [#27](https://github.com/pacocartones/free-llm-api-hub/pull/27)). The README Contributors section and the computed contributor count above exist because of it.

### Versioning
- **`data/providers.json#version` tracks the dataset snapshot in lockstep with the release tag** (2.6.0 → 2.7.0 → 2.8.0) — it is NOT the schema version (the provider field set has been unchanged since 2.6.0). v2.8.0 was tagged without the bump, so the API, `llms.txt` and the deployed site reported "Schema v2.7.0" under the new tag; corrected in `95f1c8a`. Rule: bump the field in the release PR, before tagging (plan #12).

## [2.7.0] — 2026-08-02

First paced re-verification cycle: the oldest six entries re-checked against their providers' own docs — and it caught a retirement.

### Data
- **GitHub Models removed → 67 providers.** GitHub fully retired the service on 2026-07-30 (playground, catalog, inference API and BYOK shut down for all customers). Recorded in the README's "Notably NOT free" section.
- **Cerebras moved to trial credits.** The ongoing free tier is gone for new accounts: it's now a $5 credit that requires a verified payment method to activate and expires 30 days after grant. `card_required: true`, `commercial_ok: true` (per its ToS) — two long-standing `null`s resolved.
- **Google Gemini** — rate-limit ranges corrected to the current docs (5-30 RPM, 15-1,000 RPD depending on model); the 2026-03-23 terms clause restricting free-tier API clients with EEA/CH/UK end users added to the catch.
- **Groq** — the `qwen3-32b` example replaced by its successor `qwen/qwen3.6-27b` (30 RPM / 1K RPD / 8K TPM / 200K TPD).
- **OpenRouter** — the "20+ free models" claim corrected: 14 `:free` variants today (volatile by nature); ToS reference updated to the 2026-07-27 revision (resale/competing-service ban is platform-wide).
- **Cloudflare Workers AI** — re-confirmed unchanged; catch now notes the few models that require a Workers Paid plan (Kimi K2.6/K2.7-code, GLM-5.2).

### Project
- **`probe.yml` — the live probe runs in CI.** Weekly `--auth-only` pass over every provider whose key exists as a repo secret (any subset works; missing keys are skipped), committing `last_probed`/`probe_status`. No VPS or external secrets manager needed.
- **Paced re-verification.** `staleness.mjs` now emits a **weekly batch** — the oldest verifications, sized to keep the 90-day SLA green without an end-of-quarter cliff — on top of the overdue/due-soon lists.
- **[docs/architecture.md](docs/architecture.md) published** — the pipeline map for code contributors, linked from CONTRIBUTING.
- **CI gap closed:** pull requests touching `site/**` now trigger `verify.yml` (previously deployable with no checks).
- **Release tags backfilled:** `v2.3.0`, `v2.4.0`.

## [2.6.0] — 2026-07-31

Custom domain, a machine-readable API surface, per-provider provenance, and a UI pass driven by user feedback.

### Data
- **7 more verified providers → 68.** poolside (coding LLMs, OpenAI-compatible), Upstage (Solar LLM + document OCR, $10 no-card credit), Veryfi (free-forever document OCR), Voicegain ($50 no-card STT), Smallest.ai ($10 TTS + voice cloning), Retell AI ($10 voice agents), Datalab/Marker-Surya ($5 OCR). Held for lack of a citable/quantifiable free tier: MiniMax, Replicate.
- **Per-provider change history** mined from the git log of `providers.json`, on each `/p/` page and at `/api/v1/history.json`.

### Site
- **Custom domain — [freellmapihub.com](https://freellmapihub.com/).** All absolute URLs (canonical, OG, sitemap, JSON-LD, RSS) now point at the apex domain; `site/CNAME` added for GitHub Pages.
- **Static JSON API** ([`/api/v1/`](https://freellmapihub.com/api/)) — the dataset as versioned, machine-readable JSON at stable URLs: full providers + programs, plus pre-filtered slices by category, constraint and modality. No server, no auth, no rate limits, CORS-open.
- **`llms.txt` + `llms-full.txt`** ([llmstxt.org](https://llmstxt.org/)) so AI agents can consume the hub directly — a concise index and the full provider list expanded as markdown.
- **UI redesign (from user feedback).** Navbar: "Home" + a per-tab icon. Home explorer **table rebuilt** — name-only left column linking to each provider's card, access flags as compact icons, no external docs links or base-URL clutter, no Export buttons, filters + quick-picks merged into one row, bigger headers, wider table. **Footer** redesigned with the contact email under Privacy · Terms. **Provider cards**: centered header + a "Visit website" button (distinct green) alongside "Official docs". A terminal-style animated hero was tried and reverted — the plain heading with a blinking caret reads better.
- **Animated terminal-demo SVG** in the README (`assets/demo.svg`) — types a live `curl` to `/api/v1`.
- **Per-provider social images** (61) — `/p/` pages no longer fall back to the generic `og.png`.

## [2.5.0] — 2026-07-31

### Added
- **`added` provenance field.** Optional `YYYY-MM-DD` date recording when a provider first entered the dataset; drives the client-side "new" marker on the explorer and an "Added to the hub" line on provider pages. Backfilled for the 10 providers added this cycle.

## [2.4.0] — 2026-07-31

### Data
- **10 new verified providers → 61.** Net-new free tiers, each cited to the provider's own docs and confirmed activatable without a credit card blocking access: **Voyage AI** (embeddings + rerank, 200M free tokens), **Contextual AI** ($25 credits, reranker), **Cartesia** / **LMNT** / **Fish Audio** / **Camb.ai** (TTS/STT free tiers), **Rev AI** (5h free speech-to-text), **Unstructured** & **Nutrient** (document parsing / OCR, renewing monthly), **Photoroom** (background removal / image editing). Commercial/card catches recorded honestly via flags (e.g. the Cartesia/LMNT/Fish free tiers are non-commercial). Balanced across modalities to broaden adjacent coverage without diluting the LLM-first scope.
- **5 new apply-to-get credit programs → 28.** Startups: Perplexity for Startups ($5k Sonar credits), DigitalOcean Hatch, Pinecone Startup, Weaviate Startup Deal. Students: Perplexity for Students. Vector-DB programs flagged `funds: no` (RAG infra, not model inference).
- **Discovery source map** ([docs/sources.md](docs/sources.md)) — the annotated competitive/mining catalog (incumbent, live-probed twins, proxy-heavy lists to avoid, OpenRouter `/models` as the automatable diff) plus the researched-but-held provider leads recorded in the [backlog](docs/backlog.md).

### Site
- **Mobile navigation** — the primary nav was `display:none` on phones with no replacement; added an accessible hamburger menu (in the shared `site.js`, identical on every page) that closes on link-follow / Escape / outside-click. **Guides** surfaced in the primary nav.
- **Two new modality guides** — `free-image-generation-apis` and `free-ocr-document-ai-apis` (7 guides total), with `FAQPage` structured data, mapping onto the newly-added image/OCR providers.
- **Collection ↔ guide cross-links and FAQ blocks** (with `FAQPage` JSON-LD) on the higher-traffic collections.
- **Per-page social images** for every guide and the model index (previously the generic `og.png`).
- **Explorer table polish** — desktop zebra striping, a sortable-column affordance, a width cap on the widest column; and a client-side **NEW** marker on recently-added providers.

## [2.3.0] — 2026-07-30

A second axis of trust (live probing), real model IDs pulled from providers' own endpoints, and the site's first large SEO surface.

### Data
- **`models_free`** — a new optional, nullable attribute field with a *sampled* list of free model IDs per provider, shown on provider pages and searchable in the explorer.
- **Automated model-sample refresh** — [`scripts/fetch-models.mjs`](scripts/fetch-models.mjs) (`npm run models`) pulls `models_free` straight from each provider's **own `/models` endpoint**: public ones (OpenRouter, GitHub Models, Pollinations) with no key, plus key-gated OpenAI-compatible ones (Groq, Cerebras, SambaNova, Scaleway) when a secret is set. Real IDs only, publisher-diverse sample, deterministic; a fetch failure leaves the field untouched. Wired into the weekly maintenance job. This replaces hand-curation for the volatile lists — OpenRouter, for instance, had rotated its *entire* free line-up since the manual pass. Providers without a reachable endpoint keep a conservative hand-picked sample or `null`.
- **Live testing (probe) — a second axis of trust.** New `scripts/probe.mjs` (`npm run probe`) actually calls each provider's free tier with a real key and records `last_probed` + `probe_status` (`live` / `auth-failed` / `tier-ended` / `rate-limited` / `error`), independent of the docs-based `verified`. It captures the real `/models` list, a 1-token inference, measured latency/tokens-sec, and rate-limit headers. Keys are read from `process.env[env_key]` (new `env_key` field per provider) — transport-agnostic (built for a self-hosted Infisical), used only in auth headers, never logged or committed. `live` results earn a **live-tested** badge on the provider page. Harness built + verified against public endpoints; first real run pending secrets. See [docs/live-testing.md](docs/live-testing.md). Canonical serializer extracted to `scripts/_serialize.mjs` (shared, skips absent keys so new fields stay optional).
- **Verified top-up (4 providers → 51):** Sarvam AI (Indic chat + speech, OpenAI-compatible), Gladia (€50 STT), Rime (3,000 free TTS min), and Tencent Hunyuan (1M tokens/1yr, OpenAI-compatible, real-name-ID caveat). All re-verified against official docs.
- **Credit-programs data source** (`data/programs.json`) driving the new `/programs/` pages and the companion doc; credit programs are now linked from the primary site nav.

### Site
- **Free model index** (`/models/`) — a searchable model → provider table built from every `models_free` entry, answering "which free API serves model X". Server-rendered (works without JS).
- **Guides** (`/guides/`) — five intent-matched, data-generated landing pages (no credit card, OpenAI-compatible, no phone/no signup, embeddings, speech) with an editorial top pick and a live comparison table, for long-tail search.
- **Server-rendered homepage** — the explorer table (51 rows) and the dataset are now inlined into the landing page at build time, so it's fully indexable, paints instantly, and works without JS (previously the flagship page was an empty client-rendered shell).
- **Richer provider pages** (`/p/<slug>`) — a prominent **Free models** block (real sampled IDs + how to pull the live `/models` list), a **modality-aware quickstart** (chat or embeddings) that uses the provider's real base URL and an actual free model instead of a placeholder, a curl variant alongside Python, and a freshness read-out (`verified <date> · N days ago`, with a re-verification-due flag past the 90-day SLA).
- **Recommended default order** (no-card + no-phone + commercial + ongoing + OpenAI-compatible first) and **one-click filter presets** (Side-project starter, OpenAI drop-in, Speech, Embeddings/RAG, Zero signup, Ship commercial), all shareable via the URL.
- **Updates page + RSS feed** (`/updates.html`, `/feed.xml`) generated from git history, plus an **embeddable widget** (`widget.js`) for other sites to show a live top-list that links back.
- **Credit programs split into two standalone pages** — "Startup credits" and "Student credits" are now separate top-nav destinations; the umbrella `/programs/` hub that enumerated both is gone.
- **Consistent sticky header** — bumped the header background to ~97% opacity so the navbar reads identically on every page (it previously picked up the tint of the content behind its translucent blur). Added `Models` to the primary nav; `Guides` and the model index to the footer.
- **Per-page social images** for collections.
- Freshness summary line above the explorer.

### Docs & SEO
- **New companion doc — [credit programs](docs/credit-programs.md):** startup and student/research credit programs you *apply* for (AWS Activate, Microsoft/Google for Startups, Anthropic/OpenAI/Together/Baseten startup credits; Azure for Students, Cohere Labs, Google TPU Research Cloud, etc.). Kept deliberately **out** of the self-serve dataset — different access model, high volatility — with a "funds LLM API?" legend and per-program eligibility.
- README gains a data-generated **"What's covered"** table (modality breakdown) and links to per-provider pages, surfacing the multimodal coverage while keeping "free LLM API" primary.
- New **[docs index](docs/README.md)** and a consistent nav footer on every doc, so the documentation is properly interlinked.
- Updated inclusion-criteria, comparison-dimensions (`ocr` modality) and CONTRIBUTING (full list of generated artifacts) to match the multimodal dataset.
- New **internal-link checker** (`scripts/check-links.mjs`, in CI + `npm test`) so doc cross-links can't silently rot.
- Repo topics expanded with `image-generation`, `speech-to-text`, `embeddings`.

## [2.2.0] — 2026-07-30

Schema minor bump (added the `ocr` modality) and a big multimodal expansion — the dataset now spans free LLM **and adjacent AI-model** APIs (image, speech, embeddings, rerank, OCR, vision) while text/LLM stays the core.

### Added
- **Round 2 discovery (15 new verified providers), by category:**
  - Image: **Pollinations.ai** (no-signup), **Runware** ($2, no card).
  - Embeddings/rerank: **Pinecone Inference** (5M tokens/mo), **Twelve Labs** (multimodal embeddings).
  - OCR/document: **OCR.space** (25k/mo), **LlamaParse** (~10k pages/mo), **Nanonets** ($50).
  - Vision: **Moondream** (OpenAI-compatible).
  - Speech: **Speechmatics** (50 hrs/mo STT), **Speechify**, **Hume AI**, **Unreal Speech**, **ElevenLabs**.
  - Plus **Ollama Cloud** and **AI Horde** (from aggregator mining). 47 providers, 100% verified.
- New `ocr` modality in the schema/validator.

### Data (Phase 1 backfill)
- Filled `best_for` for every entry; confirmed more tri-states against official docs (Cohere & IBM watsonx `openai_compatible`, HuggingFace & Alibaba `card_required: false`, NLP Cloud & Nebius policies). Unpublished fields left `null` rather than guessed.
- **SambaNova** corrected to a rate-limited ongoing free tier (its "$5 / 3-month" trial is no longer documented).
- **Cliff mitigation:** re-verified entries to stagger the 2026-07-11 cluster; `staleness.mjs` now warns when a same-date cluster nears the 90-day SLA.
- Held for review (not added): Chinese real-name-ID LLMs (iFlytek, Tencent Hunyuan, Baidu, ByteDance, StepFun), plus medium-confidence or card-gated-cloud offers (Google/Azure/IBM cloud tiers, Civitai, Roboflow, Cartesia, LMNT, etc.).

### Site
- **Full visual redesign** into one cohesive system (shared `styles.css`) across the landing page and every generated page: sticky header with logo + nav, a redesigned hero (hub logo + a live GitHub star count right below it), and a structured footer. Light/dark theme toggle (persisted).
- **Per-provider detail pages** (`/p/<slug>.html`) generated from the data — free tier, limits, the catch, modalities, a copy-ready quickstart, and links — a large, indexable SEO surface. Linked from the explorer and the sitemap.
- **Copy-ready OpenAI snippet** button per provider in the explorer; **click-to-copy** base URLs.
- **Shareable filter state** — the explorer reflects search/category/flags in the URL (`?cat=ongoing&nocard=1`), so a filtered view is a link.
- **Embeddable per-provider badges** (`/badges/<slug>.json`, shields endpoint) with a copy-paste snippet on each detail page.
- **Social preview image** (`og.svg`) plus OG/Twitter tags; sitemap now covers provider pages.

## [2.1.0] — 2026-07-30

Dataset schema minor bump (added `openai_base_url`), a verification sweep, and broader adjacent coverage.

### Added
- **`openai_base_url`** field — the drop-in OpenAI-compatible base URL, confirmed against official docs for **18** providers (via a parallel research + spot-check pass).
- **Runnable quickstart** on the OpenAI-compatible collection (Python + curl, using a real base URL and free model), plus an "OpenAI base URL" column on that page.
- **Six new verified providers**, broadening adjacent coverage: **Jina AI** and **Mixedbread** (embeddings/rerank), **Deepgram** ($200, speech) and **AssemblyAI** ($50, speech + OpenAI-compatible LLM gateway), **Clarifai**, and **Arli AI**.
- SEO: generated **`sitemap.xml`**, a static **`robots.txt`**, and **JSON-LD `Dataset`** structured data on the site.
- Interactive explorer now shows each provider's **modalities** and a **click-to-copy OpenAI base URL**; search matches base URLs and modalities.
- Validator enforces `openai_base_url` shape and that it's only set when `openai_compatible` isn't `false`.

### Removed
- **Upstage**, **Inference.net**, **Hyperbolic** — a deep re-verification confirmed none offer genuinely free *API* access (Solar API is pay-as-you-go; Inference.net's free tier is gateway-only, not model tokens; Hyperbolic requires a $5 minimum deposit). Removing them makes the list **100% verified** — trust over coverage.

### Changed
- TL;DR decision table gains embeddings, rerank and speech rows; the "biggest credit" row now reflects Deepgram's $200.

## [2.0.1] — 2026-07-30

### Added
- Weekly maintenance automation (`maintenance.yml` + `scripts/staleness.mjs`): badge refresh, link re-check, and a self-updating re-verification worklist issue, Mondays ~10:00 Madrid. Documented in [docs/update-playbook.md](docs/update-playbook.md).
- Six data-driven [collections](collections/README.md) (no-card, no-phone, commercial-use, OpenAI-compatible, always-free, multimodal) as repo markdown + live SEO pages.
- [docs/self-hosting-on-free-compute.md](docs/self-hosting-on-free-compute.md): an adjacent, clearly-separated companion reference salvaging the verified free-GPU/compute research from the retired `free-gpu-cloud-credits` project — kept out of the core dataset to protect focus.

### Data
- Re-verified against official docs. **Vercel AI Gateway** is now confirmed (a free tier with a monthly credit; the "$5/month" figure circulating in community posts is *not* in Vercel's own docs, so it's stated honestly instead). 25/28 entries now verified.
- **Upstage** and **Inference.net** corrected: the trial credits previously attributed to them couldn't be found on the providers' current pricing pages. Both remain flagged ⚠️ with exactly what was found instead.
- **Hyperbolic** remains ⚠️ — pricing not confirmable on public pages.

### Changed
- Link-checker no longer flags `401/403/405/429` as broken — those mean the server is alive but refusing the bot (fixes a recurring NLP Cloud false positive).

## [2.0.0] — 2026-07-30

Ground-up redesign into a data-first, continuously-verified open dataset.

### Added
- **Canonical dataset** at `data/providers.json`, validated against `data/schema.json` in CI.
- **Build pipeline** (`scripts/build.mjs`): README tables and the freshness badge are generated from the data — no more hand-mirroring.
- **Dataset validator** (`scripts/validate.mjs`): rejects any `verified: true` entry missing a date or a real source link.
- New builder-first fields: `slug`, `free_type`, `openai_compatible`, `modalities`, `expires`, `best_for`.
- Redesigned interactive site (landing + explorer) with live stats and an OpenAI-compatible filter.
- Credibility docs: methodology, inclusion criteria, comparison dimensions, roadmap, governance, security, code of conduct, and a `CITATION.cff`.
- New-provider issue form and a pull-request template.

### Changed
- Split CI into `verify.yml` (validate + link-check + weekly badge refresh) and `pages.yml` (site deploy via GitHub Actions).
- Link-checking now reads `docs_url` straight from the dataset instead of scraping the README.
- README rebuilt around the trust story, with a "pick by what you actually need" decision table.
- Resolved a prior inconsistency: Groq is marked `phone_required: true`, matching its signup flow.

### Migration
- `providers.json` moved from the repo root to `data/providers.json`; the site moved to `site/`.
- The freshness badge stays at `badge-freshness.json` (root), so existing embed URLs keep working.

## [1.0.0]

- Initial curated list: README tables, a root `providers.json`, an interactive explorer, a freshness badge, and a weekly link-check workflow.

[Unreleased]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.14.2...HEAD
[2.14.2]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.14.1...v2.14.2
[2.14.1]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.14.0...v2.14.1
[2.14.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.13.0...v2.14.0
[2.8.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.7.0...v2.8.0
[2.7.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.6.0...v2.7.0

[2.13.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/pacocartones/free-llm-api-hub/compare/v2.9.1...v2.10.0
