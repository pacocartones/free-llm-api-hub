# Tutorial: Add your first provider

You've found a free LLM API that isn't in the dataset yet, and you want it listed. This tutorial takes you from the check that it qualifies to an open pull request, with concrete free-tier numbers, the catch and a primary source.

No time for that? File the [new-provider form](https://github.com/pacocartones/free-llm-api-hub/issues/new?template=new-provider.yml) and someone else can pick it up.

## Before you start

Set up your fork and branch, and install the tools, as [Quick start](../CONTRIBUTING.md#quick-start) says: Node 24 or later, and a **full clone** (not `--depth 1`, not a tarball), because the tests read the git history.

## Step 1 — Check it qualifies and isn't already tracked

1. **Does it earn a spot?** Read [inclusion-criteria.md](inclusion-criteria.md). The usual rejects: consumer chat UIs, "free" that requires a charge before use, vaporware, and **gateways that resell other companies' models with nothing public showing they are authorised to**. If the provider serves models it did not make, find the page that says how before you write anything.
2. **Is it already there?** Search for its name, and check the open pull requests too:

```bash
grep -i "acme" data/providers.json data/not-free.json
```

If it is already tracked, the more valuable contribution is fixing a `null` flag or a stale number: see [Confirming a single field that is not stated](../CONTRIBUTING.md#confirming-a-single-field-that-is-not-stated).

You don't need to claim a new provider: the first correct, sourced pull request is merged. To avoid duplicate work, say you are on it in its issue or in the month's *New provider candidates* issue.

## Step 2 — Add the entry without its quotes

```bash
npm run add-provider -- acme-ai "Acme AI"
```

The first run writes a draft, `.freebuff/provider-drafts/acme-ai.json`, and lists the fields to complete. It ends with a validation error: that is expected. Fill the draft from the provider's own pages. Every field is defined in [comparison-dimensions.md](comparison-dimensions.md), and any entry of [`data/providers.json`](../data/providers.json) is a real example (`mixlayer` is a short one). The rules that matter here:

- **`slug` is a permanent identifier.** Kebab-case, unique, never renamed or reused.
- **Concrete numbers, not marketing.** `"$10 trial credit, valid 3 months"`, not `"generous credit"`. If the provider doesn't publish exact figures, say so.
- **Capture the catch** in `notes`: a card once the trial ends, evaluation only, region locks.
- **`verified: true` is a promise.** It means you confirmed the core facts against the provider's own docs *today* ([what that covers](update-playbook.md#layer-2--the-weekly-pass)), so it ships with a real `docs_url` and a `last_verified` date. Otherwise set `verified: false` and `last_verified: null`, and say in `notes` what is unconfirmed.
- **Leave out, for now, everything that needs a quote:** keep `card_required`, `phone_required`, `commercial_ok` and `openai_compatible` at `null`, and `data_policy` too. The command refuses a quote that is not in `data/quotes.json`, and a quote can only be registered once the entry exists. You add them in Step 3.
- **If you set both `env_key` and `openai_base_url`,** first add the key and its host to [`scripts/lib/key-hosts.mjs`](../scripts/lib/key-hosts.mjs), in alphabetical order.

Run the same command again. It appends the entry to `data/providers.json`, writes the changelog fragment `changes/unreleased/add-acme-ai.md`, and prints the next steps. Replace the fragment's placeholder with one line on what is free.

## Step 3 — Add the facts that need a quote

Now edit the entry in `data/providers.json`. Keep the order of the fields, and each object (`field_checks`, `data_policy`) on one line, or `npm test` fails with `serializer does not round-trip`; the order is `ORDER` in [`scripts/_serialize.mjs`](../scripts/_serialize.mjs).

**Flags.** `false` means *confirmed* no; `null` means nobody has confirmed it. A flag with a value needs a `stated` entry in `field_checks`, with the provider's sentence copied word for word:

```json
"field_checks": {"openai_compatible":{"status":"stated","checked":"2026-12-24","sources":["https://docs.acme.example/quickstart"],"quote":"Acme is OpenAI-compatible."}}
```

If the pages don't say, leave the flag `null` and record why, for example with `source_silent` ([the reasons](../CONTRIBUTING.md#confirming-a-single-field-that-is-not-stated)).

**Terms flags.** Read the provider's terms for `multi_account_forbidden` and `limit_circumvention_forbidden` ([what they mean](comparison-dimensions.md#terms-flags-multi_account_forbidden-and-limit_circumvention_forbidden)). `npm test` fails on a new provider until you do one of these in [`scripts/terms-flags.test.mjs`](../scripts/terms-flags.test.mjs):

- you recorded both flags, each with its `field_checks` entry: add 1 to the number of researched providers;
- you could not read the terms: leave both flags out and add the slug to `TERMS_PENDING`.

**Data policy.** `data_policy` records what the provider says about your prompts on the free access. [CONTRIBUTING](../CONTRIBUTING.md#confirming-a-single-field-that-is-not-stated) has the rules; if the page says nothing on training or retention, leave it `null`.

**Register each quote.** The commands read the page and write `data/quotes.json`; never write that file by hand:

```bash
npm run quotes:add -- acme-ai --field openai_compatible   # first, one run per stated flag
npm run quotes:add -- acme-ai                             # last, the data_policy quote
git diff -- data/quotes.json                              # only ids that start with acme-ai. may change
```

If a page cannot be read, [quotes.md](quotes.md#adding-or-changing-a-row-npm-run-quotesadd) says what to do: keep the quote in the entry, open the pull request and say so. The checks fail until a maintainer registers it, and that is fine.

## Step 4 — Check, commit and open the PR

```bash
npm run build && npm test
npm run verify-quotes -- --only acme-ai   # paste the result in the pull request
```

Fix data errors in the data, not by loosening a check. If a test also fails on an unchanged `main`, say so in the pull request.

Commit **only the files you edited**, not the ones the build rewrote:

```bash
git status --short
git add -- data/providers.json data/quotes.json changes/unreleased/add-acme-ai.md scripts/terms-flags.test.mjs scripts/lib/key-hosts.mjs
git status --short   # every file you edited must be staged: the last command discards the rest
git commit -m "feat: add Acme AI"
git restore .   # discards what the build rewrote
git push -u origin HEAD
```

Open the pull request with the source links, the day you read each page (UTC) and what you could not confirm. Right after, end the entry of your changelog fragment with its number, `(#1234)`, commit and push.

If this is your first pull request here, its checks [wait for a maintainer's approval](../CONTRIBUTING.md#your-first-pr-from-a-fork-the-checks-may-wait). That's normal and says nothing about your change. Before it is merged, your sources and your claims have to be checked against the provider's pages. After the merge, the bot regenerates the tables, the provider page appears, and the entry joins the [90-day re-verification system](freshness-sla.md).

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| `verified: true` with no `last_verified` or no real `docs_url` | Validator rejects | Confirm against the provider's own docs and date it, or set `verified: false` |
| `verified: false` with a date | Validator rejects (`unverified entry must have last_verified: null`) | Set `last_verified: null`, explain in `notes` |
| `<slug>: <flag> is false with no provider sentence` | Validator rejects | Add the `stated` check and its quote, or set the flag to `null` (Step 3) |
| `<KEY> is not pinned to a host` | Validator rejects | Add it to `scripts/lib/key-hosts.mjs` (Step 2) |
| Shallow clone | Test suite fails on history integrity | `git fetch --unshallow` |
| Changed `generated` or `version` | "Dataset integrity" fails | Put them back as on `main`: they change only in a release |
| Committed regenerated files (README tables, `collections/`, generated docs) | "Dataset integrity" fails if one does not match the build | `git checkout origin/main -- <file>` |
| PR falls behind `main` | Conflicts | See [Updating your branch from main](../CONTRIBUTING.md#updating-your-branch-from-main) |

---

_[← Docs index](README.md) · [Main README](../README.md)_
