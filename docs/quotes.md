# The register of quoted passages

`data/quotes.json` lists the passages that the dataset quotes from a provider's page (`data_policy` rows, stated `field_checks`, `published_speed` and `no_expiry`), so that no sentence enters the data without
its page, the day it was read and how the page text was made. It holds these kinds of entry:

| Kind | What it backs |
|---|---|
| `sentence` | the `quote` of a row: the provider's own sentence |
| `note_passage` | a phrase that a `note` puts between « » |
| `absence_check` | a note that says something about the **whole** page ("the page has no mention of ..."): a count, on the page as it was read, of the four words `free`, `trial`, `paid`, `plan` |
| `field_sentence` | the `quote` of a stated `field_checks` entry (id `<slug>.<field>.sentence`, with a `field` key), read on the first of its `sources`. Written with `npm run quotes:add -- <slug> --field <field>` (a flag or `free_limits`), which replaces only that entry, or removes it, without reading any page, when the field is no longer `stated`. The one of `free_limits` is read on `free_limits.source`. `data_policy` has no field sentence, so `--field data_policy` is refused: its quote stays the `sentence` of the row |
| `speed_quote` | the `quote` of a `published_speed` entry (id `<slug>.speed.<model>.<metric>`, with `model` and `metric` keys), read on its `source`. Written with `npm run quotes:add -- <slug> --speed`, which replaces the speed quotes of that provider only |
| `no_expiry_sentence` | the `quote` of a provider's `no_expiry` (id `<slug>.no_expiry.sentence`), read on its `source`. Written with `npm run quotes:add -- <slug> --no-expiry`, which replaces that entry only |

Each entry carries `source_url` (https), `read_on`, `lang` (the language of the passage and of the page it is read in), `method` (how the page
text was made, see `scripts/lib/page-text.mjs`) and `page_sha256` (the hash of that text, or `null` if the page could not be read). Only the
quoted fragment is stored, never a copy of the page. `npm run validate` warns, without failing, when a source is not on the provider's own site.

## What CI checks, and what it does not

CI (`npm test`, `npm run check`) checks **consistency, offline**:

- the `sentence` of a row is byte for byte its `quote`, with the same source;
- every phrase between « » in a note has a `note_passage` of the same provider, and every `note_passage` is used by its note, so a phrase of
  our own put between guillemets fails;
- a note may say that a whole page has none of the four words only if its `absence_check` counted zero in all four. A claim limited to the
  sentence or the clause ("the sentence names no plan") cannot be tested by a machine and is not tested;
- a `no_expiry_sentence` entry, when there is one, is byte for byte the `quote` of its provider's `no_expiry`, with the same source. A
  `no_expiry` quote with no entry yet is allowed;
- dates, https addresses, hashes and hidden characters are in order.
- the receipts rule: every `card_required`, `phone_required`, `commercial_ok`, `openai_compatible`, `multi_account_forbidden` and `limit_circumvention_forbidden` that holds a value (true, false or
  `"conditional"`) has a `stated` `field_checks` entry with its `quote`, and that quote has its `field_sentence`. A value that no official
  sentence supports goes back to `null` with the reason (`source_silent`, `needs_account` or `sources_disagree`). The few official pages
  that `quotes:add` cannot read (scripts only, or HTTP 403 to non-browser clients) may be listed in `UNSOURCED_ALLOWLIST` in
  `scripts/lib/field-checks.mjs`, each with its reason and an `until` day; an entry fails once its day has passed, or once the flag is
  sourced or null, so the list only shrinks.

CI does **not** check that the page says that today, or that it ever did. Nothing in this repository is "verified by CI" in that sense. That
needs a reading with the network, which is a separate job (`npm run verify-quotes`) with four results: `ok`, `expired` (the page was read, in
the right language, and the passage is no longer in it), `unreachable` (no page: a 403, a page that needs scripts, no network) and
`other_language` (the page declares a language other than `lang`; never "expired").

For machine-readable output, pass `--json`; the command writes one JSON object to stdout and leaves the default human-readable output
unchanged. The same shape is used for a full run and a partial run with `--only <slug>`:

```
npm run verify-quotes -- --json
npm run verify-quotes -- --only <slug> --json
```

The object contains `version`, `ran_at`, `runner`, `summary` and `results`. Each result carries `id`, `provider` (the slug), `field`
(`null` when it is not a field-specific quote), `source_url`, `result`, `read_on` and `observed_page_sha256` (the hash of the page text read
in this run, or `null` when the page could not be read or was not requested). A `person_only` result (robots.txt does not let the
script request the page) also carries `detail`, the rule that applies. `--json` cannot be combined with `--offline`, because that mode does not read pages
and therefore has no per-quote result.

A search that finds none of the four words does not prove the page says nothing about plans in other words. A note says "has no mention of a
free, trial, paid or other plan": what was measured, no more.

## Reading a page

Pages are requested with the language of the entry: English as `Accept-Language: en-US,en;q=0.9`, or the code given with `--lang` (for
example `zh-CN,zh;q=0.9`). At least one site (ai.google.dev) answers a Spanish copy to a request with no language, so the language is always asked for. The text is made as `scripts/lib/page-text.mjs` says: scripts and styles removed, tags replaced by a space, character
references decoded, white space collapsed. Curly quotes and apostrophes are kept as the page spells them.

**PDF sources.** Some providers publish their terms only as a PDF (NVIDIA's API Trial Terms, for example). When the answer is
`application/pdf`, or the address ends in `.pdf`, the text is extracted with `scripts/lib/pdf-text.mjs` (unpdf, a bundled build of
pdf.js, with script evaluation off): the text of all pages joined, white space collapsed, so a line break inside a sentence reads as
one space. The entry records the method `pdf-text-v1` instead of `html-text-v1`, and `verify-quotes` re-reads it the same way.
PDF entries are English-only for now, because a PDF declares no language the way a page does. A scanned PDF (an image with no text
layer) cannot be read and is reported as such.

### robots.txt

Before a page is requested, the scripts read the site's `robots.txt` (once per site and run, through the same transport and with the same
user-agent as the page) under their own name, and a redirect is followed only if the next page is allowed too. There are two modes, one
implementation (`scripts/lib/robots.mjs`). `source-watch` and the unattended monthly routine (which runs `verify-quotes` and
`check-sources` with `--robots=rfc9309`) follow RFC 9309 under their own names: they pass no page text to a model, so the rules for
their own user-agent, or for `*`, are what applies. The same scripts run by a person or an agent (`quotes:add` and `reverify` always,
`verify-quotes` and `check-sources` without the option) are stricter: a `robots.txt` that answers 401, 403, 429 or any other 4xx but 404
and 410, a challenge or an HTML page instead of rules, a group that names an AI assistant's or a generic client's user-agent and disallows
the page, or a `Content-Signal` with `ai-input=no` for it, means the page is not requested. In either mode, so does a `robots.txt` that
came and cannot be used (a body too large or with an unsupported encoding, a redirect with no location). Such a page is `person_only`:
what the scripts do not read is read by a person ([docs/update-playbook.md](update-playbook.md#person-only-sources)).

A `robots.txt` that does not answer (DNS, connection, timeout, any other network error) or answers 5xx, on the page's own site or on a
site a redirect leads to, means the page is not requested either, in both modes, but it is not `person_only`: each script reports the
page as one it could not read, with a reason that says `robots.txt` was not read (for example "robots.txt answered HTTP 503"), and tries
again on its next run. `source-watch` counts it as a fetch error, `verify-quotes` as unreachable, `quotes:add` says it could not read
the page and writes nothing, `check-sources` counts it as unreachable and fails, and `reverify` writes a fetch error in its dossier.

## Adding or changing a row: `npm run quotes:add`

A new provider needs none of this for the quotes of its draft: `npm run add-provider` registers them, reading the pages the same way.

Write the `data_policy` of the provider in `data/providers.json` (its `quote`, `source`, `checked` and, if you have one, a `note`), then run

```
npm run quotes:add -- <slug>
```

For a page in another language, give its language code:

```
npm run quotes:add -- <slug> --lang zh
```

The command reads the source page in that language and writes the entries of that provider in `data/quotes.json`: the sentence, each phrase of the note
between « », and the absence check if the note says something about the whole page. It writes the day, the hash and the method itself; you never
type them. If you changed several providers, run it for each one, one after another, in any order: only the errors of that provider stop it. Then run `npm test`,
which checks the whole register.

- If the quote or a phrase is **not literally on the page**, it says which one and writes nothing: fix the text, or copy it as the page spells it
  (curly quotes and apostrophes included).
- If a phrase comes from **another page** (for example a FAQ), say so: `npm run quotes:add -- <slug> --passage-url "<the phrase>=<its address>"`.
- If the note says something about the **whole page** ("the page has no mention of ..."), the command counts free, trial, paid and plan on the
  page; if any is there it refuses and tells you to say what the sentence or the clause names instead. That absence check is English-only for now:
  on a page in another language, narrow the note to what the sentence or clause says instead of registering a whole-page absence.
- A page that answers an error, needs scripts, or declares a different language cannot be read this way; the message says so. Do not paste the
  entry by hand: open the pull request and say that the page could not be read, and a maintainer will read it from the server.
- To change a row that already has entries, change the row and run the command again: it replaces the entries of that provider and touches no
  other. A run for one provider keeps the entries of every other provider as they are, `read_on` included, and writes the whole register in
  one order: the dataset order of the providers, then sentence, passages, absence check, field sentences, speed quotes and no_expiry
  sentence, then the id. The committed register is kept in that order, so a run never moves another provider's entries.
- When a `field_checks` flag or `free_limits` is no longer `stated` (it went back to `source_silent`, `needs_account` or `sources_disagree`, or its entry
  was removed), run `npm run quotes:add -- <slug> --field <field>`: it reads no page and removes `<slug>.<field>.sentence`. A `stated`
  field with no `quote` is still refused.
- When a provider's `data_policy`, `published_speed` or `no_expiry` is removed or set to `null`, run its command again (`npm run quotes:add -- <slug>`,
  with `--speed` or with `--no-expiry`): it reads no page and removes the entries of that field only.
- For a `no_expiry` statement, run `npm run quotes:add -- <slug> --no-expiry`: it reads the `source` and writes the
  `no_expiry_sentence` entry of that provider only.

### Retention needs a quoted backing

A `data_policy` that states its `retention` should have the provider's words in the register: either a `quote` (with its `sentence`
entry) or a phrase of the `note` between « » (with its `note_passage`). CI does not enforce this yet, because a row still lacks it;
such a row is a follow-up, not a reason to drop the value.
