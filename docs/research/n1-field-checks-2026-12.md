# N1: `field_checks` for `data_policy` and `free_limits` (design, 2026-12)

Design note for a change proposed for dataset v2.17. It extends `field_checks` from the tri-state flags to two object fields,
`data_policy` and `free_limits`, so that a missing value can say *why* it is missing. It changes no data, schema, script or test,
and it is not a changelog entry (research notes, [RELEASING.md](../../RELEASING.md) rule 9).

It is written on top of `main` at `8acd554b` and of draft PR [#933](https://github.com/pacocartones/free-llm-api-hub/pull/933) (dataset v2.16), which splits `FIELD_CHECK_FIELDS` into
`PRODUCTION_FLAG_FIELDS` (the four production flags) and `TERMS_FLAG_FIELDS` (`multi_account_forbidden`,
`limit_circumvention_forbidden`). Names below use #933's split; if #933 changes before it merges, the design follows it.
No provider page was read for this note. Every expected status in the backfill plan is a guess from the data and is marked "to verify".

## The problem

Today an absent (or `null`) `data_policy` or `free_limits` has one reading for a machine: nobody recorded it. The docs give two:

- `free_limits`: [docs/api.md](../api.md) (dataset 2.10.0 entry) and [docs/methodology.md](../methodology.md) say `null` or absent
  means "the provider publishes no numeric free limits", while `/coverage/` counts the same `null` as an open gap.
- `data_policy`: the schema says "Absent or null means nobody has recorded it, never that the answer is no".

So "we read the pricing page and it gives no figure" and "nobody looked" are the same bytes. For the flags, `field_checks` already
separates them (`source_silent`, `needs_account`, `sources_disagree`, derived `not_checked`). N1 reuses that machinery.

## 1. Shape

`field_checks` gains two keys, `data_policy` and `free_limits`, each a `$defs/field_check`: the same `status`, `checked`, `sources`,
`quote`, `note`, with the same lengths and the same rules as for a flag. No new key in the entry.

| Status | `free_limits` | `data_policy` |
|---|---|---|
| `stated` | allowed: the object is set and `quote` backs its main claim | **not written**: derived from the object itself (see below) |
| `source_silent` | the pages that should give the figures (pricing, rate-limit or quota docs) were read and give none in a unit `free_limits` has | the privacy policy, terms or data-usage docs were read and say nothing about prompts (training or retention) |
| `needs_account` | the public pages say the limits are shown only in the console or dashboard | the policy that covers the free access is shown only after sign-up |
| `sources_disagree` | two official pages give different figures for the same unit (two `sources` and a `note`) | two official pages contradict each other on training or retention |

**The null rule.** With a null reason (`source_silent`, `needs_account`, `sources_disagree`), the field stays absent or `null`.
Both are accepted, unlike the flags, because the two objects are optional today and absent is the common case (64 of 95 verified
providers have no `free_limits`). A reason never turns into a value: no `requests_per_day: 0`, no `trains_on_prompts: false`.

**What "stated" means for an object.** An object holds several values but the receipt is one sentence, so `quote` backs the object's
**main claim**, not every key:

- `free_limits`: the sentence that gives the headline figure (the first non-null unit in the order requests per day, minute,
  second, month, then tokens per day, month). Other units read on the same page are covered by `checked` and `sources`, as today.
  `sources[0]` is `free_limits.source`; `checked` is `free_limits.checked`.
- `data_policy`: the object already carries its receipt, `data_policy.quote` (registered as a `sentence` entry in
  `data/quotes.json`), with `data_policy.source` and `data_policy.checked`. Writing `field_checks.data_policy` with `stated` would put
  the same quote in two homes. So the status is **derived**: `stated` when `data_policy` is set and has a `quote`;
  a `field_checks.data_policy` entry is written only for a null reason. The quote has one home, `data_policy.quote`.

A page that cannot be read (JavaScript shell, HTTP 403, blocked host) is not a reason: the field stays `not_checked`, as for the
flags. "Could not read" is never `source_silent`.

### JSON Schema fragment (`data/schema.json`)

```json
"field_checks": {
  "type": "object",
  "additionalProperties": false,
  "minProperties": 1,
  "properties": {
    "phone_required": { "$ref": "#/$defs/field_check" },
    "card_required": { "$ref": "#/$defs/field_check" },
    "commercial_ok": { "$ref": "#/$defs/field_check" },
    "openai_compatible": { "$ref": "#/$defs/field_check" },
    "multi_account_forbidden": { "$ref": "#/$defs/field_check" },
    "limit_circumvention_forbidden": { "$ref": "#/$defs/field_check" },
    "free_limits": { "$ref": "#/$defs/field_check" },
    "data_policy": {
      "allOf": [
        { "$ref": "#/$defs/field_check" },
        { "properties": { "status": { "enum": ["source_silent", "needs_account", "sources_disagree"] }, "quote": { "type": "null" } } }
      ]
    }
  }
}
```

The pairing rules (a null reason goes with an absent or null object; `stated` goes with a set object) stay in the validator, as
for the flags: JSON Schema cannot compare a key of `field_checks` with a sibling property without a long `if`/`then` per field.

**`additionalProperties` impact.** Canonical `data/schema.json` keeps `field_checks` closed, so a misspelt key still fails. The
published `/api/v1/schema.json` is opened by `openAdditionalProperties` in `scripts/lib/api-v1.mjs`, so the two keys are
additive within API v1: no existing key changes type or meaning, `null` still means "not stated". As with #933 and dataset 2.15.0,
a client that validates with a copy of the closed canonical schema would reject the new keys; docs/api.md already tells clients
to fetch the published schema or parse leniently.

## 2. Validator changes

**Constants** (`scripts/lib/field-checks.mjs`):

- New `OBJECT_CHECK_FIELDS = ['free_limits', 'data_policy']`.
- New `CHECKABLE_FIELDS = [...FIELD_CHECK_FIELDS, ...OBJECT_CHECK_FIELDS]`: every key `field_checks` accepts.
- `FIELD_CHECK_FIELDS` keeps its meaning ("flags", six after #933). The receipts rule (`unsourcedFlagErrors`), the allowlist
  (`unsourcedAllowlistErrors`, `UNSOURCED_ALLOWLIST`) and `quotes:add --field` stay on flags in this step.

**`fieldCheckErrors(p, { today })`**, per entry:

1. Unknown key: `${id}: field_checks.${field} is not a field with checks (one of ${CHECKABLE_FIELDS.join(', ')})`
   (replaces "is not a tri-state flag").
2. Null reason with an object: the flag test `value !== null` becomes `value != null` for objects, so absent is accepted.
   Message: `${id}: field_checks.${field} is ${status}, so ${field} must be absent or null (a reason never goes with a recorded value)`.
3. `free_limits` stated with no object: the existing message applies (`… is null, so its check cannot be stated …`).
4. `free_limits` stated without a quote: `${id}: field_checks.free_limits is stated, so it needs the provider's sentence of the main figure in quote`.
5. `free_limits` stated, source mismatch: `${id}: field_checks.free_limits.sources[0] must be free_limits.source`.
6. `free_limits` stated, date mismatch: `${id}: field_checks.free_limits.checked must be free_limits.checked (one reading)`.
7. `data_policy` stated: `${id}: field_checks.data_policy is never stated: the sentence goes in data_policy.quote`.
8. Trial credits: `${id}: a one-time trial credit carries no free_limits, so it has no field_checks.free_limits` (the field is out
   of population, so a reason would be noise).
9. Unchanged and shared: `checked` date not after today, `sources` public HTTPS pages without hidden characters, `quote` and `note`
   lengths, no « » in `note`, `sources_disagree` with two sources and a note, no `quote` with a null reason.

**`fieldCheckStatus(p, 'data_policy')`** returns `stated` when `data_policy` is set with a `quote`, else the recorded reason, else
`not_checked`. A set `data_policy` with no quote (2 today: `pinecone-inference`, `tencent-hunyuan`) counts as `unsourced`, as a flag
value with no receipt does.

**`hasReceipt(p, field)`**: for `data_policy`, `typeof p.data_policy?.quote === 'string' && p.data_policy.quote.trim() !== ''`; for
`free_limits`, the flag rule (stated check with a quote). Used by counts only in v2.17, not by a failing rule.

**`scripts/lib/quotes.mjs`**: no code change for `free_limits`. `quoteErrors` already maps every `field_checks` entry with a
`quote` to a `field_sentence` id `<slug>.<field>.sentence` and checks it byte for byte against `sources[0]`, so
`<slug>.free_limits.sentence` works as is. `data_policy` keeps its `sentence` entry; rule 7 above keeps a second home from appearing.

**`scripts/validate.mjs`**: no new call; `fieldCheckErrors` is already called per provider. #933's "a recorded value must have
its check" pairing stays limited to `TERMS_FLAG_FIELDS`: an object without a check is allowed (`not_checked`).

**Out of scope for v2.17:**

- A receipts rule for objects (failing a set `free_limits` without a stated check). 31 providers have `free_limits` today and none
  has a quote; this would be a separate change with its own time-boxed allowlist.
- New `free_limits` units (`requests_per_hour`, concurrency, credits). A figure in such a unit gives `source_silent` with a `note`
  naming it (see question 2).
- Checks per sub-key (`field_checks["data_policy.retention"]`). `trains_on_prompts: null` inside a set object keeps its meaning
  ("not stated by the provider").
- `quotes:add --field free_limits` (it accepts `FIELD_CHECK_FIELDS` only). Until it does, a stated `free_limits` entry is written
  by hand with `page_sha256: null`, as #933 did.

## 3. Backfill plan, per provider (measured on `main` `8acd554b`, not verified)

```bash
node -e 'const P=require("./data/providers.json").providers, v=P.filter(p=>p.verified===true);
const fl=v.filter(p=>p.free_limits==null), dp=v.filter(p=>p.is_text_llm===true&&p.data_policy==null);
console.log(`verified ${v.length}; no free_limits ${fl.length} (trial-credit ${fl.filter(p=>p.free_type==="trial-credit").length})`);
console.log("free_limits, not trial-credit (* = text LLM):", fl.filter(p=>p.free_type!=="trial-credit").map(p=>p.slug+(p.is_text_llm?"*":"")).join(" "));
console.log(`text LLMs with no data_policy ${dp.length}:`, dp.map(p=>p.slug).join(" "));'
```

```text
verified 95; no free_limits 64 (trial-credit 47)
free_limits, not trial-credit (* = text LLM): huggingface siliconflow* zai-glm* modal vercel-ai-gateway* modelscope* llamaparse unreal-speech elevenlabs rime cartesia fish-audio netlify-ai-gateway* kilo-gateway* google-cloud-tts google-cloud-stt google-cloud-vision
text LLMs with no data_policy 12: ai-horde modelscope contextual-ai meganova sea-lion bytez public-ai lightning-ai gonka-broker moark morph byteplus-modelark
```

The 47 trial credits carry no `free_limits` by rule (validator), so they get no check. That leaves 17. The `/coverage/` population
(verified text LLMs, not trial credits) is the six marked `*`. The "hint" column quotes `rate_limits` or `notes` as recorded.

### `free_limits` (17)

| Provider | Hint in the data | Likely status (to verify) |
|---|---|---|
| `siliconflow` * | "exact limits shown in-account" | `needs_account` |
| `zai-glm` * | "Not specified with concrete RPM/TPM figures in public docs" | `source_silent` |
| `vercel-ai-gateway` * | "No numeric free-tier limit published … Vercel documents behavior, not numbers" | `source_silent` |
| `modelscope` * | daily Magicubes, "~125-500 calls depending on model tier" | `source_silent` (a credit, not a request figure) |
| `netlify-ai-gateway` * | "90 credits per minute" | `source_silent`, note: credits only |
| `kilo-gateway` * | "200 requests/hour per IP address" | `source_silent`, note: hourly unit (question 2) |
| `unreal-speech` | "Free: 2 requests per second" | `stated` (`requests_per_second: 2`); a backfill of the value, not only a reason |
| `huggingface` | "No RPM/TPM published, only credit amounts" | `source_silent` |
| `modal` | containers and GPU concurrency | `source_silent`, note: concurrency only |
| `llamaparse` | "5 concurrent parse jobs" | `source_silent`, note: concurrency only |
| `elevenlabs` | concurrency per model | `source_silent`, note: concurrency only |
| `rime` | "the numeric limit for the current Free plan is unconfirmed" | `source_silent` or `needs_account` |
| `cartesia` | concurrency; "20,000 credits/month" | `source_silent`, note: credits and concurrency |
| `fish-audio` | concurrency; characters per generation; credits | `source_silent`, note: no unit `free_limits` has |
| `google-cloud-tts` | "Not published on the pricing page" | `source_silent` |
| `google-cloud-stt` | "Not published on the pricing page" | `source_silent` |
| `google-cloud-vision` | "Not published on the pricing page" | `source_silent` |

### `data_policy` (12 verified text LLMs)

| Provider | Hint in the data | Likely status (to verify) |
|---|---|---|
| `bytez` | "No public terms of service or privacy policy were found on bytez.com or docs.bytez.com" | `source_silent` |
| `public-ai` | terms say prompts may go to partners that "decide their own retention and training"; technical logs ≤ 90 days | a set `data_policy` (derived `stated`) if the terms sentence covers prompts; else `source_silent` |
| `meganova` | site terms and privacy policy read; a broad licence to submitted content | read for a training sentence; `source_silent` if none |
| `gonka-broker` | "The terms and privacy pages … could not be read" | stays `not_checked` (unreadable is not a reason); browser pending |
| `ai-horde` | none (volunteer workers) | to read; `source_silent` or `sources_disagree` likely |
| `modelscope` | none | to read; `needs_account` possible (real-name account) |
| `contextual-ai`, `sea-lion`, `lightning-ai`, `moark`, `morph`, `byteplus-modelark` | none | to read the privacy policy or terms |

Expected size: 17 `free_limits` entries (16 reasons, 1 value) and 12 `data_policy` entries or objects, each from a reading on a
stated day. Every row above is a plan; none is a verification.

## 4. Public impact

- **API v1** (`api/v1/providers.json`, the slices, `modality/*.json`, `schema.json`): `field_checks` objects may carry two more
  keys. Additive; the published schema is open. `oldest_field_check` in `status.json` will also count these dates (it reads every
  `field_checks` entry); say so in the docs/api.md entry.
- **`/coverage/`**: for `free_limits` and `data_policy`, a missing object with a recorded reason moves from "open" to "resolved
  without an answer", as for flags (`isFlag` in `coverage()` becomes "has checks": `PRODUCTION_FLAG_FIELDS` plus
  `OBJECT_CHECK_FIELDS`). The page then shows `byStatus` for both rows.
- **`/quality/`**: the flags table gains two rows with the same columns (stated, unsourced, by reason, not checked), or a second
  table titled "Object fields" (question 4). The existing `dataPolicy` block stays.
- **`llms-full.txt`**: `dataPolicyLine` prints nothing when there is no `data_policy`; it would print
  `- Prompt data policy: not stated in the provider's docs (checked 2026-12-…)` from `REASON_LABEL`. Free limits are not printed
  today beyond `rate_limits`; add nothing there in v2.17.
- **"Not stated" wording** (`scripts/lib/not-stated.mjs`, `REASON_LABEL` / `REASON_WHY`): no new words. The provider page line
  "Numeric limits: not stated in structured form for this provider." gains the reason and day; the data-policy slot, empty today,
  shows "Data policy: not stated …" only when a reason is recorded, so no page gains an empty block.
- **Docs**: the `free_limits` sentence in docs/api.md and docs/methodology.md that reads `null` as "publishes none" is replaced by
  "absent or `null` = not recorded; `field_checks.free_limits` says why when someone read the pages".

Files a later implementation would touch (not edited here): `data/schema.json`, `data/providers.json`, `data/quotes.json`,
`scripts/lib/field-checks.mjs`, `scripts/lib/coverage.mjs`, `scripts/lib/quality.mjs`, `scripts/lib/provider-sections.mjs`,
`scripts/lib/provider-markdown.mjs`, `scripts/lib/data-policy-page.mjs`, `scripts/build.mjs` (`dataPolicyLine`),
`scripts/field-checks.test.mjs`, `scripts/validate.test.mjs`, `scripts/quality.test.mjs`, `scripts/build.test.mjs`, `docs/api.md`,
`docs/methodology.md`, `docs/comparison-dimensions.md`, `docs/quotes.md`, `docs/schema.md` (regenerated), and a changelog fragment
in `changes/unreleased/`.

## 5. Open questions for the maintainer

1. **Should `data_policy` accept a written `stated` entry?** Recommended: no. The object is its own receipt (`quote`, `source`,
   `checked`); a second entry would be a second home for the same quote. The status is derived.
2. **Limits in units `free_limits` lacks (per hour, concurrency, credits): `source_silent` with a note, or new units?**
   Recommended: `source_silent` with a `note` naming the unit in v2.17, defined as "no figure in a unit `free_limits` has". Adding
   `requests_per_hour` (Kilo) is a separate, additive proposal.
3. **Accept both absent and `null` for the object with a reason?** Recommended: yes. Both already mean "not recorded"; requiring
   `null` would churn 64 records for no reader benefit.
4. **`/quality/`: same table as the flags, or a separate one?** Recommended: a separate "Object fields" table, so the flags'
   population ("all verified providers") and the objects' populations (text LLMs) are not mixed in one column.
5. **Receipts rule for `free_limits` (a quote for every set object) in v2.17?** Recommended: not in v2.17. Ship the shape and
   the reasons first; propose the rule with a time-boxed allowlist once `quotes:add --field free_limits` exists.
6. **Does #933 merge first?** Recommended: yes. N1 is written against its constants; if N1 lands first, `FIELD_CHECK_FIELDS`
   is the four flags and `PRODUCTION_FLAG_FIELDS` does not exist yet, so the coverage and quality edits change names only.
