// The weekly source-watch: read again every page that data/quotes.json cites and say, per quote, whether the quoted text is still there.
//
// It reads pages exactly the way `npm run verify-quotes` does, and the way `npm run quotes:add` does (same headers, same html-text-v1 /
// pdf-text-v1 normalisation, same judgement in page-text.mjs), so "present" here means what "ok" means there. One difference with
// quotes:add: a page with almost no text is asked for once more, as Markdown (read-page.mjs). It only REPORTS: it never edits the
// register or the data, and it never copies page text into its output — only our own ids, URLs, dates and HTTP statuses.
//
// Six statuses per quote:
//   present      the quoted text is on the page and the page text hashes to the recorded page_sha256;
//   changed      the quoted text is still on the page, but the page text changed (the hash differs): low priority, nothing to fix;
//   missing      a page came, in the recorded language, and the quoted text is no longer in it: a person re-checks the quote;
//   browser_read the quoted text was not found, or the page came as a script shell with almost no text, but the quote was read in a
//                browser (page_sha256: null) because the page renders it only with scripts: a plain fetch can never find it, so this
//                job cannot check it. Counted apart, never "missing". Not for a PDF quote (pdf-text-v1) or a page read as Markdown:
//                that text needs no scripts, so a quote not found is missing.
//   fetch_error  no usable page came (HTTP error, timeout, too little text and not browser_read, another language, or robots.txt did not answer or
//                answered 5xx, so the page was not requested: scripts/lib/robots-gate.mjs). From a GitHub runner many CDNs
//                answer 403, so a fetch error is a lead, not a verdict: it is only flagged after FLAG_AFTER_RUNS runs in a row
//                (404 and 410 are flagged at once: the page is gone).
//   person_only  the page was not requested: robots.txt, read as RFC 9309 says under this job's own name, does not let it read the
//                page (scripts/lib/robots-gate.mjs). It is neither drift nor clean: it never opens, reopens or closes the issue by
//                itself, its list is shown in the issue for a person to read in a browser, and the count of earlier runs is kept
//                apart (state.person_only), so it is not counted as a fetch error of this run.
//
// The run-to-run memory (how many runs in a row each URL has failed) lives in a hidden comment of the tracking issue, never in the repo.
import { PDF_METHOD } from './page-text.mjs';
import { verifyEntries } from './quotes-report-data.mjs';
import { openIssue } from './open-issue.mjs';

export const ISSUE_TITLE = 'Source watch: quotes to re-check';
export const STATUSES = ['present', 'changed', 'missing', 'browser_read', 'fetch_error', 'person_only'];
export const FLAG_AFTER_RUNS = 2;
export const GONE_STATUSES = new Set([404, 410]);
export const DEFAULT_CONCURRENCY = 4;
export const DEFAULT_DELAY_MS = 700;
/** Pages whose text differs on every request (a per-request token in the markup), so their hash says nothing: a present quote on one of
 * them is "present", never "changed". The quote itself is still checked. Digits and dates are deliberately NOT normalised away for every
 * page, because that would hide exactly the limit changes the watch is for. Add a page here only after two reads a minute apart differ. */
export const VOLATILE_PAGES = new Set([
  'https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account', // a 32-hex token changes on every request (2026-11-25)
]);
const STATE_RE = /<!-- source-watch-state: (\{.*?\}) -->/s;
export const BROWSER_READ_LABEL = 'read in a browser, not checkable by this job';
export const PERSON_ONLY_HEAD = '## Pages robots.txt does not let this job read';
const MAX_ROWS = 300; // an issue body is capped at 65,536 characters; far more rows than the register has today

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Unlike the exported hostOf of lib/provider-summaries-data.mjs (the lower-case hostname without www., or null): the URL's host with its
// port and www., or the input unchanged when it is not a URL. readAll groups its fetches by it, one request at a time per host.
const hostPortOf = (url) => { try { return new URL(url).host; } catch { return url; } };

/**
 * Reads every distinct (language, URL) pair once, at most `concurrency` hosts at a time and one request at a time per host, with a pause
 * before each request. @returns {Promise<Map<string, object>>} key `${lang}\0${url}` -> the reading (see verify-quotes' readPage)
 */
export async function readAll(entries, readPage, { concurrency = DEFAULT_CONCURRENCY, delayMs = DEFAULT_DELAY_MS, wait = sleep } = {}) {
  const byHost = new Map();
  for (const e of entries) {
    const key = `${e.lang}\0${e.source_url}`; const host = hostPortOf(e.source_url);
    if (!byHost.has(host)) byHost.set(host, new Map());
    byHost.get(host).set(key, { url: e.source_url, lang: e.lang });
  }
  const queue = [...byHost.values()];
  const pages = new Map();
  const worker = async () => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      for (const [key, { url, lang }] of group) {
        if (delayMs) await wait(delayMs);
        pages.set(key, await readPage(url, lang));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  return pages;
}

/** Why a reading is a fetch error, in our words (never page text). */
export function fetchReason(reading, result) {
  if (!reading) return 'not read';
  if (reading.error) return `error: ${String(reading.error).slice(0, 80)}`;
  if (!(reading.status >= 200 && reading.status < 300)) return `HTTP ${reading.status}`;
  if (result === 'other_language') return 'page came in another language';
  return 'too little text (a page that needs scripts, or a scanned PDF)';
}

/**
 * Judges every entry against the pages read (verifyEntries from quotes-report-data.mjs) and maps the result to a source-watch status.
 * @returns {Promise<Array<{id, slug, kind, source_url, read_on, status, http?: number, reason?: string}>>}
 */
export async function judge(entries, pages) {
  const read = async (url, lang) => pages.get(`${lang}\0${url}`);
  const results = await verifyEntries(entries, read);
  const byId = new Map(entries.map((e) => [e.id, e]));
  return results.map((r) => {
    const e = byId.get(r.id);
    const row = { id: e.id, slug: e.slug, kind: e.kind, source_url: e.source_url, read_on: e.read_on };
    if (r.result === 'person_only') return { ...row, status: 'person_only', reason: r.detail };
    if (r.result === 'ok') return { ...row, status: r.page_changed && !VOLATILE_PAGES.has(e.source_url) ? 'changed' : 'present' };
    // A quote read in a browser has no page hash (page_sha256: null): its text is not in the fetched page, which says nothing about drift.
    // A PDF has its whole text in the file, and a Markdown answer needs no scripts either, so there the same result is drift.
    const reading = pages.get(`${e.lang}\0${e.source_url}`);
    const browserRead = e.page_sha256 === null && e.method !== PDF_METHOD && typeof reading?.markdown !== 'string';
    if (r.result === 'expired') return { ...row, status: browserRead ? 'browser_read' : 'missing' };
    // Too little text: only a page with scripts can need them, so any other near-empty page is still an error. (readPage gives no html
    // for an HTTP error.) shortcut: a block page, an emptied page or a soft 404 that answers 200 with a script looks the same and is not
    // flagged for a quote with no page_sha256; record the hash wherever a plain fetch finds the quote.
    if (browserRead && r.result === 'unreachable' && /<script\b/i.test(reading?.html || '')) return { ...row, status: 'browser_read' };
    return { ...row, status: 'fetch_error', ...(Number.isInteger(reading?.status) ? { http: reading.status } : {}), reason: fetchReason(reading, r.result) };
  });
}

const counts = (value) => (value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).filter(([k, v]) => /^https:\/\//.test(k) && Number.isInteger(v) && v > 0))
  : {});

/**
 * The state hidden in an issue body, or an empty state. fetch_errors: the URLs that gave a fetch error in the last run, with the runs
 * in a row. person_only: the URLs that were person_only in the last run and had failed before, with the count kept for them; it is a
 * memory for the next run, not a fetch error of this one. A body written before person_only existed has only fetch_errors.
 */
export function parseState(body) {
  const m = STATE_RE.exec(String(body || ''));
  if (!m) return { version: 1, fetch_errors: {}, person_only: {} };
  try {
    const s = JSON.parse(m[1]);
    return { version: 1, fetch_errors: counts(s?.fetch_errors), person_only: counts(s?.person_only) };
  } catch { return { version: 1, fetch_errors: {}, person_only: {} }; }
}

/**
 * The next state and the report of this run. A URL's count grows by one for each run in a row in which it gave a fetch error, and drops
 * out as soon as it is read. A fetch error is flagged when its count reaches FLAG_AFTER_RUNS, or at once for 404/410. A URL that is
 * person_only keeps the count it had, under person_only, and goes on from it at its next fetch error.
 */
export function buildReport(rows, previousState, { ranAt, runUrl = '' } = {}) {
  const prev = { ...((previousState && previousState.person_only) || {}), ...((previousState && previousState.fetch_errors) || {}) };
  const failing = new Map();
  for (const r of rows) if (r.status === 'fetch_error') failing.set(r.source_url, r);
  const fetch_errors = {};
  for (const url of failing.keys()) fetch_errors[url] = (prev[url] || 0) + 1;
  // A page not requested because of robots.txt says nothing about whether it can be fetched: the count of earlier runs is kept as it
  // was, apart from this run's fetch errors, so that nobody reads it as a fetch error of this run.
  const person_only = {};
  for (const r of rows) if (r.status === 'person_only' && !failing.has(r.source_url) && prev[r.source_url]) person_only[r.source_url] = prev[r.source_url];
  const out = rows.map((r) => {
    if (r.status !== 'fetch_error') return r;
    const runs = fetch_errors[r.source_url];
    return { ...r, runs_in_a_row: runs, flagged: runs >= FLAG_AFTER_RUNS || GONE_STATUSES.has(r.http) };
  });
  const summary = Object.fromEntries(STATUSES.map((s) => [s, out.filter((r) => r.status === s).length]));
  summary.total = out.length;
  summary.flagged_fetch_errors = out.filter((r) => r.flagged).length;
  summary.urls = new Set(out.map((r) => r.source_url)).size;
  // drift: something a person re-checks. clean: no drift and nothing left unread because of robots.txt. A run with only person_only rows
  // is neither, so plan() leaves the issue as it is.
  const drift = summary.missing > 0 || summary.flagged_fetch_errors > 0;
  const clean = !drift && summary.person_only === 0;
  return { version: 1, ran_at: ranAt, run_url: runUrl, clean, drift, summary, state: { version: 1, fetch_errors, person_only }, results: out };
}

// A Markdown table cell: backslashes first, then pipes, so a value can neither end the cell nor un-escape our escape; line breaks become spaces.
const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const bySlug = (rows) => {
  const m = new Map();
  for (const r of rows) { if (!m.has(r.slug)) m.set(r.slug, []); m.get(r.slug).push(r); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'));
};

/** The Markdown body of the tracking issue: what a person re-checks, per provider, and the hidden state for the next run. */
export function renderIssue(report) {
  const s = report.summary;
  const missing = report.results.filter((r) => r.status === 'missing');
  const flagged = report.results.filter((r) => r.flagged);
  const pending = report.results.filter((r) => r.status === 'fetch_error' && !r.flagged);
  const changed = report.results.filter((r) => r.status === 'changed');
  const browser = report.results.filter((r) => r.status === 'browser_read');
  const personOnly = report.results.filter((r) => r.status === 'person_only');
  const drift = report.drift ?? !report.clean;
  const out = [
    `Automated weekly source watch, run of ${report.ran_at.slice(0, 10)}${report.run_url ? ` ([workflow run](${report.run_url}))` : ''}. ` +
      'It re-reads every page cited in `data/quotes.json` the way `npm run quotes:add` does and checks that each quoted text is still there. ' +
      'It reports only: it never edits data, and it lists our own ids and URLs, never page text.',
    '',
    report.clean ? '**Everything is clean: every quote was found, and no page has failed two runs in a row.**'
      : drift ? `**${missing.length} quote${missing.length === 1 ? '' : 's'} missing and ${flagged.length} flagged fetch error${flagged.length === 1 ? '' : 's'} to re-check.**`
      : `**No drift found; ${personOnly.length} quote${personOnly.length === 1 ? ' is' : 's are'} on pages robots.txt does not let this job read: a person reads them.**`,
    '',
    '| Present | Changed page, quote present | Missing | Fetch error (flagged / waiting) | Person only (robots.txt) | Quotes | Pages |',
    '|---|---|---|---|---|---|---|',
    `| ${s.present} | ${s.changed} | ${s.missing} | ${s.fetch_error} (${s.flagged_fetch_errors} / ${s.fetch_error - s.flagged_fetch_errors}) | ${s.person_only || 0} | ${s.total} | ${s.urls} |`,
  ];
  let budget = MAX_ROWS;
  const table = (rows, head, line) => {
    out.push('', head[0], head[1]);
    for (const r of rows.slice(0, budget)) out.push(line(r));
    if (rows.length > budget) {
      // The overflow line has as many cells as the table it closes: the header is head[0],
      // '| a | b |' splits into ', ' a ', ' b ', '', so cells = parts - 2.
      const cells = head[0].split('|').length - 2;
      const overflow = [' … ', ` ${rows.length - budget} more rows in the run artifact `, ...Array(Math.max(0, cells - 2)).fill(' ')];
      out.push(`|${overflow.join('|')}|`);
    }
    budget = Math.max(0, budget - rows.length);
  };
  if (missing.length) {
    out.push('', '## Missing quotes, per provider', '', 'The page came, in the recorded language, and the quoted text is no longer in it. Re-check the claim and the quote following [docs/update-playbook.md](https://github.com/pacocartones/free-llm-api-hub/blob/main/docs/update-playbook.md#source-watch); `npm run quotes:add -- <slug>` records a new quote once the data is right.');
    for (const [slug, rows] of bySlug(missing)) {
      out.push('', `### ${slug}`);
      table(rows, ['| Quote id | Kind | Source | Read on |', '|---|---|---|---|'], (r) => `| \`${cell(r.id)}\` | ${cell(r.kind)} | ${cell(r.source_url)} | ${r.read_on} |`);
    }
  }
  if (flagged.length) {
    out.push('', '## Fetch errors to re-check', '', `No usable page came for ${FLAG_AFTER_RUNS} runs in a row (or the page answered 404/410). GitHub runners are often blocked by CDNs: re-check from a normal connection before changing anything.`);
    table(flagged, ['| Provider | Quote id | Source | Why | Runs in a row |', '|---|---|---|---|---|'], (r) => `| ${cell(r.slug)} | \`${cell(r.id)}\` | ${cell(r.source_url)} | ${cell(r.reason)} | ${r.runs_in_a_row} |`);
  }
  if (personOnly.length) {
    out.push('', PERSON_ONLY_HEAD, '', 'These pages were not requested: robots.txt, read as RFC 9309 says under this job\'s own name, does not let it read them. This is not drift and it never opens or closes this issue by itself. A person reads each page in their own browser, or the source changes; nothing is removed because of this ([docs/update-playbook.md](https://github.com/pacocartones/free-llm-api-hub/blob/main/docs/update-playbook.md#person-only-sources)).');
    table(personOnly, ['| Provider | Quote id | Source | Rule |', '|---|---|---|---|'], (r) => `| ${cell(r.slug)} | \`${cell(r.id)}\` | ${cell(r.source_url)} | ${cell(r.reason)} |`);
  }
  if (pending.length) out.push('', `<details><summary>${pending.length} fetch error${pending.length === 1 ? '' : 's'} on the first run (not flagged yet)</summary>`, '', ...[...new Set(pending.map((r) => r.source_url))].sort().map((u) => `- ${u}`), '', '</details>');
  if (browser.length) out.push('', `<details><summary>${browser.length} quote${browser.length === 1 ? '' : 's'} ${BROWSER_READ_LABEL}</summary>`, '', 'Recorded from a browser (`page_sha256: null`) because the page shows the text only with scripts, so a plain fetch cannot find it. Re-check these in a browser when the claim is re-verified.', '', ...bySlug(browser).map(([slug, rows]) => `- ${slug}: ${rows.map((r) => `\`${r.id}\``).join(', ')}`), '', '</details>');
  if (changed.length) out.push('', `<details><summary>${changed.length} quote${changed.length === 1 ? '' : 's'} still present on a changed page (low priority, nothing to fix)</summary>`, '', ...bySlug(changed).map(([slug, rows]) => `- ${slug}: ${rows.map((r) => `\`${r.id}\``).join(', ')}`), '', '</details>');
  out.push('', '_This body is replaced on every run; keep discussion in comments. The hidden line below is the memory of the next run._', '', `<!-- source-watch-state: ${JSON.stringify(report.state)} -->`);
  return out.join('\n');
}

/**
 * What to do with the tracking issue. There is one issue for ever: it is created on the first run (so that its hidden state survives a
 * clean run), reopened when something needs a person, and closed when everything is clean. Its body is always replaced.
 * @param {{number: number, state: string, body?: string} | null} issue the existing issue, open or closed
 * @returns {{create?: boolean, edit?: number, reopen?: boolean, close?: boolean}}
 */
export function plan(issue, report) {
  const drift = report.drift ?? !report.clean;
  // The first run creates the issue to keep the state; it stays open only when there is drift.
  if (!issue) return { create: true, close: !drift };
  const open = String(issue.state).toUpperCase() === 'OPEN';
  return { edit: issue.number, reopen: !open && drift, close: open && report.clean };
}

/** Carries out plan() with runGh (gh's arguments, stdin → stdout). A new issue is opened through the REST API with the type Task
 * (openIssue); editing, reopening and closing go through `gh issue`. Returns the issue number. */
export function publishIssue(runGh, { issue, report, body, repo }, warn = console.warn) {
  const todo = plan(issue, report);
  let number = todo.edit;
  if (todo.create) number = openIssue(runGh, { repo, title: ISSUE_TITLE, body }, warn);
  else runGh(['issue', 'edit', String(number), '--body-file', '-'], body);
  if (!Number.isInteger(number)) throw new Error('could not read the number of the issue just created');
  if (todo.reopen) runGh(['issue', 'reopen', String(number)]);
  if (todo.close) runGh(['issue', 'close', String(number), '--reason', 'completed']);
  return { number, ...todo };
}

// What the weekly worklist (scripts/refresh-worklist.mjs) shows of this issue in issue #4. Only our own slugs, ids and counts are kept:
// every slug and id must look like one, so no page text can travel from this body into another issue.
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,160}$/;
const MISSING_HEAD = '## Missing quotes, per provider';

/**
 * The quote drift reported by the tracking issue, read back from its body.
 * @param {{number: number, state: string, body?: string, closed_at?: string} | null} issue the issue found by its exact title
 * @returns {{state: 'absent'} | {state: 'unreadable'} | {state: 'closed', number: number, ranOn: string|null}
 *   | {state: 'open', number: number, ranOn: string|null, missing: Array<{slug: string, ids: string[]}>, flaggedTwoRuns: number, browserRead: number}}
 */
export function driftSummary(issue) {
  if (!issue || typeof issue !== 'object' || !Number.isInteger(issue.number) || issue.number < 1) return { state: 'absent' };
  const state = String(issue.state || '').toLowerCase();
  const body = typeof issue.body === 'string' ? issue.body.replace(/\r\n/g, '\n') : '';
  const ranOn = /run of (\d{4}-\d{2}-\d{2})/.exec(body)?.[1] || (/^\d{4}-\d{2}-\d{2}/.exec(String(issue.closed_at || ''))?.[0] ?? null);
  if (state === 'closed') return { state: 'closed', number: issue.number, ranOn };
  if (state !== 'open') return { state: 'absent' };
  if (!body) return { state: 'unreadable' }; // the job always writes a body
  const missing = new Map();
  const lines = body.split('\n');
  const start = lines.indexOf(MISSING_HEAD);
  if (start >= 0) {
    let slug = null;
    for (const line of lines.slice(start + 1)) {
      if (/^## /.test(line) || /^<details>/.test(line) || /^_This body is replaced/.test(line)) break;
      if (line.startsWith('### ')) { const name = line.slice(4); slug = ID_RE.test(name) ? name : null; continue; }
      const row = /^\| `([^`]+)` \|/.exec(line);
      if (slug && row && ID_RE.test(row[1])) {
        if (!missing.has(slug)) missing.set(slug, []);
        missing.get(slug).push(row[1]);
      }
    }
  }
  // Only this run's fetch errors: the counts kept for person_only URLs are not fetch errors of this run.
  const flaggedTwoRuns = Object.values(parseState(body).fetch_errors).filter((n) => n >= FLAG_AFTER_RUNS).length;
  const browserRead = Number(new RegExp(`<summary>(\\d+) quotes? ${BROWSER_READ_LABEL}</summary>`).exec(body)?.[1] || 0);
  return {
    state: 'open', number: issue.number, ranOn, flaggedTwoRuns, browserRead,
    missing: [...missing.entries()].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([slug, ids]) => ({ slug, ids })),
  };
}
