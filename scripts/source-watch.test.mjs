// The weekly source-watch, with fixture pages and no network: statuses, the two-run rule for fetch errors, the issue body and what is
// done with the one tracking issue. The workflow itself is checked here too (schedule, permissions, no pull request code).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToText, sha256, METHOD, PDF_METHOD } from './lib/page-text.mjs';
import { ISSUE_TITLE, FLAG_AFTER_RUNS, VOLATILE_PAGES, readAll, judge, parseState, buildReport, renderIssue, plan, publishIssue, fetchReason, driftSummary } from './lib/source-watch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILLER = ' This paragraph is padding so that the page has enough text to count as a real page that was read.'.repeat(4);
const page = (body, lang = 'en') => `<!doctype html><html lang="${lang}"><head><title>T</title><script>var x = 1;</script></head><body><p>${body}</p><p>${FILLER}</p></body></html>`;

const A_HTML = page('Free tier: 1,000 requests per day. We do not train on your prompts.');
const B_HTML = page('Free tier: 500 requests per day.'); // the sentence quoted from B is gone
const C_HTML_OLD = page('Prompts are kept for 30 days.');
const C_HTML_NEW = page('Prompts are kept for 30 days. A new paragraph appeared.');
const entry = (id, url, text, html, extra = {}) => ({ id, slug: id.split('.')[0], kind: 'sentence', text, source_url: url, read_on: '2026-11-01', lang: 'en', method: 'html-text-v1', page_sha256: html ? sha256(htmlToText(html)) : undefined, ...extra });

const ENTRIES = [
  entry('alpha.sentence', 'https://a.example/terms', 'We do not train on your prompts.', A_HTML),
  entry('alpha.note_passage.1', 'https://a.example/terms', '1,000 requests per day', A_HTML, { kind: 'note_passage' }),
  entry('beta.sentence', 'https://b.example/limits', 'Free tier: 1,000 requests per day.', B_HTML),
  entry('gamma.sentence', 'https://c.example/privacy', 'Prompts are kept for 30 days.', C_HTML_OLD),
  entry('delta.sentence', 'https://d.example/policy', 'Anything.', null),
  entry('epsilon.sentence', 'https://e.example/gone', 'Anything.', null),
];
const READINGS = {
  'https://a.example/terms': { status: 200, html: A_HTML },
  'https://b.example/limits': { status: 200, html: B_HTML },
  'https://c.example/privacy': { status: 200, html: C_HTML_NEW },
  'https://d.example/policy': { status: 403 },
  'https://e.example/gone': { status: 404 },
};

async function run(entries = ENTRIES, readings = READINGS) {
  const calls = [];
  const pages = await readAll(entries, async (url, lang) => { calls.push({ url, lang }); return readings[url]; }, { delayMs: 0 });
  return { calls, rows: await judge(entries, pages) };
}

test('each page is read once, and every quote gets one of the four statuses', async () => {
  const { calls, rows } = await run();
  assert.equal(calls.length, 5, 'two quotes share a.example/terms: one request');
  const status = Object.fromEntries(rows.map((r) => [r.id, r.status]));
  assert.deepEqual(status, {
    'alpha.sentence': 'present', 'alpha.note_passage.1': 'present', 'beta.sentence': 'missing',
    'gamma.sentence': 'changed', 'delta.sentence': 'fetch_error', 'epsilon.sentence': 'fetch_error',
  });
  const d = rows.find((r) => r.id === 'delta.sentence');
  assert.equal(d.http, 403); assert.equal(d.reason, 'HTTP 403');
});

test('a page in another language, a page with no text and a network error are fetch errors with our own reason', async () => {
  const entries = [entry('x.sentence', 'https://x.example/', 'Hello.', null), entry('y.sentence', 'https://y.example/', 'Hello.', null), entry('z.sentence', 'https://z.example/', 'Hello.', null)];
  const { rows } = await run(entries, {
    'https://x.example/': { status: 200, html: page('Bonjour.', 'fr') },
    'https://y.example/': { status: 200, html: '<html><body><div id="app"></div></body></html>' },
    'https://z.example/': { error: 'connect ETIMEDOUT' },
  });
  assert.deepEqual(rows.map((r) => [r.status, r.reason]), [
    ['fetch_error', 'page came in another language'],
    ['fetch_error', 'too little text (a page that needs scripts, or a scanned PDF)'],
    ['fetch_error', 'error: connect ETIMEDOUT'],
  ]);
  assert.equal(fetchReason(undefined), 'not read');
});

test('requests are capped in concurrency and never run two at a time on the same host', async () => {
  const entries = [];
  for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) for (const p of ['a', 'b', 'c']) entries.push(entry(`${h}.${p}`, `https://${h}.example/${p}`, 'x', null));
  let active = 0; let peak = 0; const perHost = new Map(); let hostClash = false;
  await readAll(entries, async (url) => {
    const host = new URL(url).host;
    active++; peak = Math.max(peak, active);
    if (perHost.get(host)) hostClash = true;
    perHost.set(host, true);
    await new Promise((r) => setTimeout(r, 2));
    perHost.set(host, false); active--;
    return { status: 200 };
  }, { concurrency: 3, delayMs: 0 });
  assert.ok(peak <= 3, `peak ${peak}`);
  assert.equal(hostClash, false);
  const waits = [];
  await readAll(entries.slice(0, 2), async () => ({ status: 200 }), { delayMs: 700, wait: async (ms) => { waits.push(ms); } });
  assert.deepEqual(waits, [700, 700], 'a pause before every request');
});

test('a 403 or 5xx is only flagged on the second run in a row; a 404 at once; a page read again drops out of the state', async () => {
  const { rows } = await run();
  const first = buildReport(rows, parseState(''), { ranAt: '2026-11-30T06:00:00Z' });
  assert.deepEqual(first.state.fetch_errors, { 'https://d.example/policy': 1, 'https://e.example/gone': 1 });
  assert.equal(first.results.find((r) => r.id === 'delta.sentence').flagged, false, 'first 403: a lead, not yet flagged');
  assert.equal(first.results.find((r) => r.id === 'epsilon.sentence').flagged, true, '404: the page is gone');
  assert.equal(first.summary.flagged_fetch_errors, 1);

  const second = buildReport(rows, parseState(renderIssue(first)), { ranAt: '2026-12-07T06:00:00Z' });
  const d = second.results.find((r) => r.id === 'delta.sentence');
  assert.equal(d.runs_in_a_row, FLAG_AFTER_RUNS); assert.equal(d.flagged, true);

  const recovered = { ...READINGS, 'https://d.example/policy': { status: 200, html: page('Anything.') } };
  const third = buildReport((await run(ENTRIES, recovered)).rows, second.state, { ranAt: '2026-12-14T06:00:00Z' });
  assert.deepEqual(third.state.fetch_errors, { 'https://e.example/gone': 3 });
});

test('the summary counts and "clean" means no missing quote and no flagged fetch error', async () => {
  const { rows } = await run();
  const report = buildReport(rows, null, { ranAt: '2026-11-30T06:00:00Z' });
  assert.deepEqual(report.summary, { present: 2, changed: 1, missing: 1, browser_read: 0, fetch_error: 2, person_only: 0, total: 6, flagged_fetch_errors: 1, urls: 5 });
  assert.equal(report.clean, false);
  const onlyFirstRun403 = buildReport(rows.filter((r) => r.status !== 'missing' && r.id !== 'epsilon.sentence'), null, { ranAt: '2026-11-30T06:00:00Z' });
  assert.equal(onlyFirstRun403.clean, true, 'a first-run 403 alone does not keep the issue open');
});

test('the issue lists missing quotes per provider and flagged errors, with ids and URLs only, never page text', async () => {
  const { rows } = await run();
  const body = renderIssue(buildReport(rows, null, { ranAt: '2026-11-30T06:00:00Z', runUrl: 'https://github.com/o/r/actions/runs/1' }));
  assert.match(body, /## Missing quotes, per provider\n[\s\S]*### beta\n\n\| Quote id \| Kind \| Source \| Read on \|\n\|---\|---\|---\|---\|\n\| `beta\.sentence` \| sentence \| https:\/\/b\.example\/limits \| 2026-11-01 \|/);
  assert.match(body, /## Fetch errors to re-check[\s\S]*\| epsilon \| `epsilon\.sentence` \| https:\/\/e\.example\/gone \| HTTP 404 \| 1 \|/);
  assert.match(body, /1 fetch error on the first run \(not flagged yet\)<\/summary>\n\n- https:\/\/d\.example\/policy/);
  assert.match(body, /1 quote still present on a changed page[\s\S]*- gamma: `gamma\.sentence`/);
  assert.match(body, /\[workflow run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/1\)/);
  for (const text of ['500 requests', 'padding', 'A new paragraph', 'Free tier: 1,000']) assert.ok(!body.includes(text), `no page or quote text: ${text}`);
  assert.deepEqual(parseState(body).fetch_errors, { 'https://d.example/policy': 1, 'https://e.example/gone': 1 });
});

test('a clean run says so', async () => {
  const entries = ENTRIES.slice(0, 2);
  const body = renderIssue(buildReport((await run(entries)).rows, null, { ranAt: '2026-11-30T06:00:00Z' }));
  assert.match(body, /\*\*Everything is clean/);
  assert.doesNotMatch(body, /## Missing|## Fetch errors/);
});

test('a volatile page never reports "changed", but a missing quote on it is still missing', async () => {
  const url = [...VOLATILE_PAGES][0];
  const html = page('All you need is a phone number. token 0123abcd');
  const entries = [entry('v.sentence', url, 'All you need is a phone number.', page('All you need is a phone number. token ffff0000')), entry('v.other', url, 'Not on the page.', html)];
  const { rows } = await run(entries, { [url]: { status: 200, html } });
  assert.deepEqual(rows.map((r) => r.status), ['present', 'missing']);
});

test('a quote read in a browser (page_sha256: null) is never "missing": it is its own group, and real drift stays missing', async () => {
  const js = page('<div id="faq"></div>'); // the answer is rendered by scripts, so a plain fetch never has it
  const entries = [
    entry('horde.commercial_ok.sentence', 'https://h.example/faq', 'Commercial use is allowed.', null, { page_sha256: null }),
    entry('horde.phone_required.sentence', 'https://h.example/faq', 'This paragraph is padding', null, { page_sha256: null }),
    entry('berget.card_required.sentence', 'https://b.example/limits', 'No card needed.', B_HTML),
  ];
  const { rows } = await run(entries, { 'https://h.example/faq': { status: 200, html: js }, 'https://b.example/limits': { status: 200, html: B_HTML } });
  assert.deepEqual(rows.map((r) => r.status), ['browser_read', 'present', 'missing'], 'found on the page: present, even when read in a browser');
  const report = buildReport(rows, null, { ranAt: '2026-12-07T06:41:00Z' });
  assert.equal(report.summary.browser_read, 1);
  assert.equal(report.summary.missing, 1);
  assert.equal(report.clean, false, 'the real missing quote still needs a person');
  const body = renderIssue(report);
  assert.match(body, /\*\*1 quote missing and 0 flagged/);
  assert.match(body, /### berget\n/);
  assert.doesNotMatch(body, /### horde/);
  assert.match(body, /<details><summary>1 quote read in a browser, not checkable by this job<\/summary>[\s\S]*- horde: `horde\.commercial_ok\.sentence`\n/);
  const onlyBrowser = buildReport(rows.slice(0, 2), null, { ranAt: '2026-12-07T06:41:00Z' });
  assert.equal(onlyBrowser.clean, true, 'a browser-read quote alone does not keep the issue open');
});

test('a script shell with almost no text is browser_read only for a quote read in a browser; any other unreadable page is a fetch error', async () => {
  const url = 'https://s.example/terms';
  const shell = { status: 200, html: '<html lang="en"><head><title>Terms</title><SCRIPT src="/app.js"></SCRIPT></head><body><div id="root"></div></body></html>' };
  const judged = async (reading, extra = {}) => (await run([entry('s.sentence', url, 'No resale.', null, { method: METHOD, page_sha256: null, ...extra })], { [url]: reading })).rows;
  const rows = await judged(shell);
  assert.equal(rows[0].status, 'browser_read');
  const again = buildReport(rows, { fetch_errors: { [url]: 7 } }, { ranAt: '2026-12-28T06:41:00Z' });
  assert.equal(again.clean, true, 'it no longer keeps the issue open');
  assert.deepEqual(again.state.fetch_errors, {});
  for (const [why, reading, extra] of [
    ['a page hash was recorded', shell, { page_sha256: 'a'.repeat(64) }],
    ['a PDF quote', shell, { method: PDF_METHOD }],
    ['no scripts', { status: 200, html: '<html lang="en"><body>Access denied</body></html>' }],
    ['an empty body', { status: 200, html: '' }],
    ['read as Markdown', { ...shell, markdown: 'Terms' }],
    ['another language', { status: 200, html: page('Bonjour.', 'fr') }],
    ['an HTTP error', { status: 503 }],
    ['a network error', { error: 'connect ETIMEDOUT' }],
  ]) assert.equal((await judged(reading, extra))[0].status, 'fetch_error', why);
});

test('a PDF quote with no page hash that is no longer found is missing: a PDF needs no browser, an HTML page may', async () => {
  const url = 'https://p.example/terms';
  const judged = async (method, text, reading) => (await run([entry('p.sentence', url, text, null, { method, page_sha256: null })], { [url]: reading })).rows[0].status;
  const pdf = { status: 200, pdfText: `The terms.${FILLER}` };
  assert.equal(await judged(PDF_METHOD, 'Gone.', pdf), 'missing');
  assert.equal(await judged(PDF_METHOD, 'The terms.', pdf), 'present');
  assert.equal(await judged(METHOD, 'Gone.', { status: 200, html: page('The terms.') }), 'browser_read');
});

test('the "more rows" overflow line has as many cells as its table, for 4 and 5 columns', () => {
  const missing = Array.from({ length: 305 }, (_, i) => ({ id: `m.${i}`, slug: 'm', kind: 'sentence', source_url: `https://m.example/${i}`, read_on: '2026-11-01', status: 'missing' }));
  const missingBody = renderIssue(buildReport(missing, null, { ranAt: '2026-11-30T06:00:00Z' }));
  const missingLines = missingBody.split('\n');
  const missingHead = missingLines.find((l) => l.startsWith('| Quote id |'));
  const missingOverflow = missingLines.find((l) => l.includes('more rows in the run artifact'));
  const pipes = (l) => (l.match(/\|/g) || []).length;
  assert.ok(missingHead && missingOverflow);
  assert.equal(pipes(missingOverflow), pipes(missingHead), 'overflow line has the same cells as its 4-column header');
  assert.match(missingOverflow, /\| … \| 5 more rows in the run artifact \|/);
  const flagged = Array.from({ length: 305 }, (_, i) => ({ id: `f.${i}`, slug: 'f', kind: 'sentence', source_url: `https://f.example/${i}`, read_on: '2026-11-01', status: 'fetch_error', http: 404, reason: 'HTTP 404' }));
  const flaggedBody = renderIssue(buildReport(flagged, null, { ranAt: '2026-11-30T06:00:00Z' }));
  const flaggedLines = flaggedBody.split('\n');
  const flaggedHead = flaggedLines.find((l) => l.startsWith('| Provider | Quote id |'));
  const flaggedOverflow = flaggedLines.find((l) => l.includes('more rows in the run artifact'));
  assert.ok(flaggedHead && flaggedOverflow);
  assert.equal(pipes(flaggedOverflow), pipes(flaggedHead), 'overflow line has the same cells as its 5-column header');
  assert.match(flaggedOverflow, /\| … \| 5 more rows in the run artifact \|/);
});
  test('table cells escape backslashes before pipes, so a value cannot break out of its cell', () => {
  const rows = [{ id: 'q.sentence', slug: 'q', kind: 'sentence', source_url: 'https://q.example/', read_on: '2026-11-01', status: 'fetch_error', http: 404, reason: 'error: a\\|b\nc' }];
  const body = renderIssue(buildReport(rows, null, { ranAt: '2026-11-30T06:00:00Z' }));
  assert.ok(body.includes('| error: a\\\\\\|b c | 1 |'), body);
});

test('a broken or hostile state comment is ignored rather than trusted', () => {
  assert.deepEqual(parseState('<!-- source-watch-state: {not json} -->').fetch_errors, {});
  assert.deepEqual(parseState('<!-- source-watch-state: {"fetch_errors":{"http://x/":2,"https://ok.example/":"2","https://y.example/":3}} -->').fetch_errors, { 'https://y.example/': 3 });
  assert.deepEqual(parseState(null).fetch_errors, {});
});

test('one issue for ever: created on the first run, reopened when needed, closed when clean', () => {
  const dirty = { clean: false }; const clean = { clean: true };
  assert.deepEqual(plan(null, dirty), { create: true, close: false });
  assert.deepEqual(plan(null, clean), { create: true, close: true }, 'created even when clean, so the state survives');
  assert.deepEqual(plan({ number: 9, state: 'OPEN' }, dirty), { edit: 9, reopen: false, close: false });
  assert.deepEqual(plan({ number: 9, state: 'OPEN' }, clean), { edit: 9, reopen: false, close: true });
  assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, dirty), { edit: 9, reopen: true, close: false });
  assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, clean), { edit: 9, reopen: false, close: false });
  assert.equal(ISSUE_TITLE, 'Source watch: quotes to re-check');
});

// A fake gh: it records each call (arguments and stdin) and answers the REST create with an issue, with or without its type.
function fakeGh(type) {
  const calls = [];
  const runGh = (args, input) => {
    calls.push({ args, input });
    return args[0] === 'api' ? JSON.stringify({ number: 41, type }) : '';
  };
  return { runGh, calls };
}

test('the tracking issue is created through the REST API with the type Task; edit, reopen and close stay gh issue', () => {
  const created = fakeGh({ name: 'Task' });
  const warnings = [];
  const out = publishIssue(created.runGh, { issue: null, report: { clean: false }, body: 'BODY', repo: 'test/repo' }, (m) => warnings.push(m));
  assert.equal(out.number, 41);
  assert.deepEqual(created.calls, [{ args: ['api', '-X', 'POST', 'repos/test/repo/issues', '-f', `title=${ISSUE_TITLE}`, '-F', 'body=@-', '-f', 'type=Task'], input: 'BODY' }]);
  assert.deepEqual(warnings, []);

  const existing = fakeGh(null);
  publishIssue(existing.runGh, { issue: { number: 9, state: 'CLOSED' }, report: { clean: false }, body: 'B2', repo: 'test/repo' });
  publishIssue(existing.runGh, { issue: { number: 9, state: 'OPEN' }, report: { clean: true }, body: 'B3', repo: 'test/repo' });
  assert.deepEqual(existing.calls.map((c) => c.args), [
    ['issue', 'edit', '9', '--body-file', '-'], ['issue', 'reopen', '9'],
    ['issue', 'edit', '9', '--body-file', '-'], ['issue', 'close', '9', '--reason', 'completed'],
  ]);
});

test('a tracking issue created without its type is a warning naming the issue, not a failure', () => {
  const { runGh } = fakeGh(null);
  const warnings = [];
  assert.equal(publishIssue(runGh, { issue: null, report: { clean: true }, body: 'B', repo: 'test/repo' }, (m) => warnings.push(m)).number, 41);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], new RegExp(`#41 \\(${ISSUE_TITLE}\\) was opened without the type Task`));
});

test('the workflow is weekly and dispatchable, least-privilege, reads main only and publishes through the script', () => {
  const wf = readFileSync(join(ROOT, '.github/workflows/source-watch.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(wf, /\non:\n {2}schedule:\n {4}- cron: '[^']+ \* \* 1'/, 'weekly, on Monday');
  assert.match(wf, /\n {2}workflow_dispatch: \{\}\n/);
  assert.doesNotMatch(wf, /pull_request|workflow_run|secrets\./, 'no pull request trigger and no secret');
  assert.match(wf, /\npermissions: \{\}\n/);
  assert.match(wf, /\n {4}permissions:\n {6}contents: read\n {6}issues: write\n/);
  assert.match(wf, /ref: main\n {10}persist-credentials: false/);
  assert.match(wf, /github\.repository == 'pacocartones\/free-llm-api-hub' && github\.ref == 'refs\/heads\/main'/);
  assert.match(wf, /node --test scripts\/source-watch\.test\.mjs/);
  assert.match(wf, /node scripts\/source-watch\.mjs --publish --json /);
});

// ---- person_only: a page robots.txt does not let this job read ----
const PO_ENTRY = (id, url) => ({ id, slug: id.split('.')[0], kind: 'sentence', text: 'We keep nothing.', source_url: url, lang: 'en', read_on: '2026-11-01', page_sha256: 'x'.repeat(64) });

test('person_only: a page not requested because of robots.txt is neither drift nor clean, keeps the earlier state and opens nothing', async () => {
  const entries = [PO_ENTRY('zeta.sentence', 'https://z.example/policy')];
  const pages = new Map([['en\0https://z.example/policy', { person_only: 'robots.txt disallows this path for free-llm-api-hub-quote-reader' }]]);
  const rows = await judge(entries, pages);
  assert.deepEqual(rows.map((r) => [r.status, r.reason]), [['person_only', 'robots.txt disallows this path for free-llm-api-hub-quote-reader']]);
  const report = buildReport(rows, { version: 1, fetch_errors: { 'https://z.example/policy': 1 } }, { ranAt: '2026-12-07T06:00:00Z' });
  assert.equal(report.summary.person_only, 1);
  assert.equal(report.summary.missing, 0); assert.equal(report.summary.fetch_error, 0);
  assert.equal(report.clean, false); assert.equal(report.drift, false);
  assert.deepEqual(report.state.fetch_errors, {}, 'not a fetch error of this run');
  assert.deepEqual(report.state.person_only, { 'https://z.example/policy': 1 }, 'the count of earlier runs is kept apart, neither raised nor dropped');
  assert.deepEqual(plan({ number: 9, state: 'OPEN' }, report), { edit: 9, reopen: false, close: false }, 'an open issue is not closed');
  assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, report), { edit: 9, reopen: false, close: false }, 'a closed issue is not reopened');
  assert.deepEqual(plan(null, report), { create: true, close: true }, 'the first run keeps its state in an issue but leaves nothing open');
  const calls = [];
  publishIssue((args) => { calls.push(args); return ''; }, { issue: { number: 9, state: 'CLOSED' }, report, body: 'B', repo: 'o/r' });
  assert.deepEqual(calls.map((a) => a.slice(0, 2)), [['issue', 'edit']], 'only the body is replaced');
  const body = renderIssue(report);
  assert.match(body, /No drift found; 1 quote is on pages robots\.txt does not let this job read/);
  assert.match(body, /## Pages robots\.txt does not let this job read[\s\S]*\| zeta \| `zeta\.sentence` \| https:\/\/z\.example\/policy \| robots\.txt disallows this path for free-llm-api-hub-quote-reader \|/);
  assert.deepEqual(parseState(body), { version: 1, fetch_errors: {}, person_only: { 'https://z.example/policy': 1 } });
});

test('person_only next to drift: the drift still reopens the issue, and the robots list is shown too', async () => {
  const entries = [PO_ENTRY('zeta.sentence', 'https://z.example/policy'), PO_ENTRY('eta.sentence', 'https://h.example/policy')];
  const pages = new Map([
    ['en\0https://z.example/policy', { person_only: 'robots.txt has a group that names claudebot and disallows this path' }],
    ['en\0https://h.example/policy', { status: 200, html: `<html lang="en"><body><p>${'Other words entirely. '.repeat(20)}</p></body></html>` }],
  ]);
  const report = buildReport(await judge(entries, pages), null, { ranAt: '2026-12-07T06:00:00Z' });
  assert.equal(report.drift, true);
  assert.deepEqual(plan({ number: 9, state: 'CLOSED' }, report), { edit: 9, reopen: true, close: false });
  const body = renderIssue(report);
  assert.match(body, /1 quote missing/);
  assert.match(body, /names claudebot/);
});

test('person_only after fetch errors: the count is kept apart, issue #4 does not count it, and the next fetch error goes on from it', async () => {
  const url = 'https://z.example/policy';
  const entries = [PO_ENTRY('zeta.sentence', url)];
  const rowsFor = async (reading) => judge(entries, new Map([[`en\0${url}`, reading]]));
  const failed = await rowsFor({ error: 'robots.txt answered HTTP 503' });
  const blocked = await rowsFor({ person_only: 'robots.txt answered HTTP 403' });
  const read = await rowsFor({ status: 200, html: `<html lang="en"><body><p>We keep nothing. ${'Filler words for the page. '.repeat(20)}</p></body></html>` });
  const issueOf = (report) => ({ number: 7, state: 'open', body: renderIssue(report) });
  let state = null;
  const run = (rows) => { const report = buildReport(rows, state, { ranAt: '2026-12-07T06:00:00Z' }); state = parseState(renderIssue(report)); return report; };
  run(failed);
  const second = run(failed);
  assert.equal(second.results[0].flagged, true);
  assert.equal(driftSummary(issueOf(second)).flaggedTwoRuns, 1, 'two fetch errors in a row: counted in issue #4');
  const third = run(blocked);
  assert.deepEqual(third.state, { version: 1, fetch_errors: {}, person_only: { [url]: 2 } });
  assert.equal(third.summary.flagged_fetch_errors, 0);
  assert.equal(driftSummary(issueOf(third)).flaggedTwoRuns, 0, 'person_only: not counted in issue #4');
  const fourth = run(blocked);
  assert.deepEqual(fourth.state.person_only, { [url]: 2 }, 'person_only again: the count is still kept');
  assert.equal(driftSummary(issueOf(fourth)).flaggedTwoRuns, 0);
  const fifth = run(failed);
  assert.deepEqual([fifth.results[0].runs_in_a_row, fifth.results[0].flagged], [3, true], 'a fetch error goes on from the kept count and is flagged');
  assert.deepEqual(fifth.state, { version: 1, fetch_errors: { [url]: 3 }, person_only: {} });
  assert.equal(driftSummary(issueOf(fifth)).flaggedTwoRuns, 1);
  const sixth = run(read);
  assert.equal(sixth.results[0].status, 'changed', 'the page is read (its text hashes to another value than the fixture)');
  assert.deepEqual(sixth.state, { version: 1, fetch_errors: {}, person_only: {} }, 'a page that is read drops out');
});

test('a body with the state format of before person_only still reads', () => {
  const body = 'x\n<!-- source-watch-state: {"version":1,"fetch_errors":{"https://a.example/p":2,"https://b.example/q":1}} -->';
  assert.deepEqual(parseState(body), { version: 1, fetch_errors: { 'https://a.example/p': 2, 'https://b.example/q': 1 }, person_only: {} });
  assert.equal(driftSummary({ number: 7, state: 'open', body }).flaggedTwoRuns, 1);
  const next = buildReport([{ id: 'a.sentence', slug: 'a', kind: 'sentence', source_url: 'https://a.example/p', read_on: '2026-11-01', status: 'fetch_error', reason: 'HTTP 403', http: 403 }], parseState(body), { ranAt: '2026-12-07T06:00:00Z' });
  assert.deepEqual(next.state, { version: 1, fetch_errors: { 'https://a.example/p': 3 }, person_only: {} });
  assert.deepEqual(parseState('<!-- source-watch-state: {"fetch_errors":{},"person_only":{"http://x/":2,"https://y.example/":"2","https://z.example/":4}} -->').person_only, { 'https://z.example/': 4 }, 'the kept counts are checked as the others');
});
