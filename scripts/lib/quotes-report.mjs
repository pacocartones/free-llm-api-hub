// The weekly report of `npm run verify-quotes`: did each quoted passage still appear on its page when it was read again?
//
// It is a data file (data/quotes-report.json) written by a person's run on the server, committed through a normal pull request, and read by the
// build; nothing regenerates it by itself. The page shows the AGE of the report, because a report nobody renews says nothing.
import { timeHtml } from './dates.mjs';
import { escapeHtml } from './html.mjs';
// The report as data is a module of its own (lib/quotes-report-data.mjs); it is re-exported here so callers of this module
// keep working.
import { PERSISTENT_RUNS, reportCoverage, reportAge } from './quotes-report-data.mjs';

export { RESULTS, AMBER_DAYS, RED_DAYS, PERSISTENT_RUNS, verifyEntries, buildReport, buildJsonReport, humanReportLines, reportErrors, reportCoverage, reportAge } from './quotes-report-data.mjs';

const RESULT_TEXT = {
  expired: 'not found: the page was read in its recorded language and the passage is no longer in it. A person decides what changes',
  unreachable: 'not read from the server: no page came (an error, a block, or a page that needs scripts)',
  other_language: 'not compared: the page came in another language',
  person_only: 'not requested from the server: robots.txt does not let this reader request the page, so a person reads it in a browser',
};
const LEVEL_TEXT = { none: 'No report has been recorded yet.', ok: 'The report is up to date.', amber: 'The report has not been renewed for more than a week.', red: 'The report has not been renewed for more than two weeks.' };

/** The section of /data-policy/. `nowMs` is the build time; a small script on the page recomputes the age when it is opened. */
export function quotesReportHtml(report, registry, nowMs) {
  const age = reportAge(report, nowMs);
  const head = '<h2 id="quotes-check">Do the quoted pages still say it?</h2>' +
    '<p>Every quoted sentence and passage is read again on its page once a week, from the server, in its recorded language. Only what is listed below needs a person: a passage the page no longer carries, or a page that could not be read.</p>';
  if (!report || age.level === 'none') return `${head}<p class="dp-check" data-level="none" data-ran-at="">${LEVEL_TEXT.none}</p>`;
  const byId = new Map((registry.entries || []).map((e) => [e.id, e]));
  const cov = reportCoverage(report, registry);
  const bad = report.results.filter((r) => r.result !== 'ok' && byId.has(r.id));
  const s = report.summary;
  const rows = bad.map((r) => {
    const e = byId.get(r.id) || {};
    const persistent = r.result === 'unreachable' && r.runs_in_a_row >= PERSISTENT_RUNS;
    const text = RESULT_TEXT[r.result] + (r.result === 'unreachable' ? (persistent ? `. It has not been read for ${r.runs_in_a_row} runs in a row` : `. Run ${r.runs_in_a_row}: a block of the server is not yet a lasting problem`) : '');
    const what = e.kind === 'absence_check' ? 'the claim that the page has none of the four words' : `<blockquote class="dp-quote">&ldquo;${escapeHtml(String(e.text || '').slice(0, 90))}${(e.text || '').length > 90 ? '&hellip;' : ''}&rdquo;</blockquote>`;
    return `<tr><th scope="row">${escapeHtml(r.slug)}</th><td>${what}</td><td>${escapeHtml(text)}</td><td>read ${timeHtml(r.read_on, escapeHtml)}</td></tr>`;
  }).join('');
  const list = bad.length
    ? `<div class="table-scroll" role="region" aria-label="Table: quoted passages that need a person" tabindex="0"><table class="dp-table"><thead><tr><th scope="col">Provider</th><th scope="col">Passage</th><th scope="col">Result</th><th scope="col">Last read as found</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p>Every passage was found on its page.</p>';
  return `${head}<p class="dp-check" data-level="${age.level}" data-ran-at="${escapeHtml(report.ran_at)}"><strong>${s.ok} of ${s.total}</strong> found on their pages in the run of ${escapeHtml(report.ran_at.slice(0, 10))} ` +
    `(<span class="dp-age">${age.days} day${age.days === 1 ? '' : 's'} old</span>). <span class="dp-level">${LEVEL_TEXT[age.level]}</span></p>${list}` +
    (cov.notRead.length ? `<p>${cov.notRead.length} quoted passage${cov.notRead.length === 1 ? ' was' : 's were'} added after that run and ${cov.notRead.length === 1 ? 'has' : 'have'} not been read from the server yet.</p>` : '');
}
