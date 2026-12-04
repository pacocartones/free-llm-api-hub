### Changed and fixed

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
