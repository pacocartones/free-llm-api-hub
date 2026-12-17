// quotes-report-data.mjs — the weekly report of `npm run verify-quotes`: did each quoted passage still appear on its page
// when it was read again?
//
// It is a data file (data/quotes-report.json) written by a person's run on the server, committed through a normal pull request, and checked by
// validate.mjs; nothing regenerates it by itself.
//
// This module holds the report as data: reading each quoted passage again, the report file, its checks, its coverage
// and its age. verify-quotes, source-watch and validate.mjs read it from here.

import { judgeReading, readingText, absenceHits, sha256, METHOD } from './page-text.mjs';
import { totalHits } from './quotes.mjs';
import { STRICT } from './robots-gate.mjs';

// person_only: robots.txt does not let this reader request the page (scripts/lib/robots-gate.mjs); a person reads it. Never a missing quote.
export const RESULTS = ['ok', 'expired', 'unreachable', 'other_language', 'person_only'];
export const AMBER_DAYS = 8;
export const RED_DAYS = 15;
export const PERSISTENT_RUNS = 3;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Reads every source once (many entries share a page) and judges each entry against it.
 * @param {Array} entries the entries of data/quotes.json
 * @param {(url: string, lang: string) => Promise<{status?: number, html?: string, contentLanguage?: string, error?: string, person_only?: string}>} readPage
 *   a reading with person_only (the rule that applies) was not requested: robots.txt does not let this reader read the page
 * @returns {Promise<Array<{id: string, result: string, page_changed: boolean|null, observed_page_sha256: string|null, detail?: string}>>} */
export async function verifyEntries(entries, readPage) {
  const pages = new Map();
  const read = async (url, lang) => { const key = `${lang}\0${url}`; if (!pages.has(key)) pages.set(key, await readPage(url, lang)); return pages.get(key); };
  const out = [];
  for (const e of entries) {
    const reading = await read(e.source_url, e.lang);
    if (reading && typeof reading.person_only === 'string') { out.push({ id: e.id, result: 'person_only', page_changed: null, observed_page_sha256: null, detail: reading.person_only }); continue; }
    if (e.kind === 'absence_check') {
      // the claim "the page has none of the four words" holds only while the count is zero in a page that was really read
      const judged = judgeReading(reading, '', e.lang);
      let result = judged === 'expired' || judged === 'ok' ? 'ok' : judged; // an empty passage is always "in" the page: only readability and language matter
      if (result === 'ok' && totalHits(absenceHits(readingText(reading))) > 0) result = 'expired';
      const observedPageSha256 = result === 'unreachable' ? null : sha256(readingText(reading));
      out.push({ id: e.id, result, page_changed: result === 'unreachable' || result === 'other_language' || !e.page_sha256 ? null : observedPageSha256 !== e.page_sha256, observed_page_sha256: observedPageSha256 });
      continue;
    }
    const result = judgeReading(reading, e.text, e.lang);
    const observedPageSha256 = result === 'unreachable' ? null : sha256(readingText(reading));
    out.push({ id: e.id, result, page_changed: result === 'unreachable' || result === 'other_language' || !e.page_sha256 ? null : observedPageSha256 !== e.page_sha256, observed_page_sha256: observedPageSha256 });
  }
  return out;
}

/** The report: the results of this run, with how many runs in a row each entry has had the same non-ok result. */
export function buildReport({ ranAt, runner = 'server', results, entries, previous = null }) {
  const prev = new Map(((previous && previous.results) || []).map((r) => [r.id, r]));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const rows = results.map((r) => {
    const e = byId.get(r.id); const before = prev.get(r.id);
    const runs = r.result === 'ok' ? 0 : (before && before.result === r.result ? (before.runs_in_a_row || 0) + 1 : 1);
    return { id: r.id, slug: e.slug, kind: e.kind, source_url: e.source_url, read_on: e.read_on, result: r.result, runs_in_a_row: runs, page_changed: r.page_changed, ...(r.result === 'person_only' ? { detail: r.detail } : {}) };
  });
  const summary = Object.fromEntries(RESULTS.map((k) => [k, rows.filter((r) => r.result === k).length])); summary.total = rows.length;
  return { version: 1, ran_at: ranAt, runner, summary, results: rows };
}

/** A machine-readable view of one run, including the page hash observed now. */
export function buildJsonReport({ report, results, entries }) {
  const resultById = new Map(results.map((r) => [r.id, r]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  return {
    version: report.version,
    ran_at: report.ran_at,
    runner: report.runner,
    summary: report.summary,
    results: report.results.map((r) => {
      const entry = entryById.get(r.id);
      const result = resultById.get(r.id);
      if (!entry || !result) throw new Error(`Cannot build JSON report for missing quote ${r.id}`);
      return {
        id: r.id,
        provider: entry.slug,
        field: entry.field ?? null,
        source_url: entry.source_url,
        result: r.result,
        read_on: entry.read_on,
        observed_page_sha256: result.observed_page_sha256,
        ...(r.result === 'person_only' ? { detail: r.detail } : {}),
      };
    }),
  };
}

/** The lines printed by the default human-readable output.
 * @param {string} [robotsMode=STRICT] the robots.txt mode of the run (scripts/lib/robots-gate.mjs), said with the person-only count; STRICT when not given */
export function humanReportLines(report, robotsMode = STRICT) {
  const lines = report.results
    .filter((r) => r.result !== 'ok')
    .map((r) => `${r.result.toUpperCase().padEnd(15)} ${r.id}  ${r.source_url}${r.detail ? `  (${r.detail})` : ''}${r.runs_in_a_row > 1 ? `  (${r.runs_in_a_row} runs in a row)` : ''}`);
  lines.push(`${report.summary.ok} of ${report.summary.total} found; expired ${report.summary.expired}, unreachable ${report.summary.unreachable}, other language ${report.summary.other_language}, person only ${report.summary.person_only} (robots.txt, ${robotsMode} mode: a person reads these pages)`);
  const changed = report.results.filter((r) => r.page_changed).length;
  if (changed) lines.push(`${changed} page(s) have a different text from the one in the register (the hash changed): this is not an error, it only says the page moved`);
  return lines;
}

/** @returns {string[]} one line per problem with the shape of a report, against the register */
export function reportErrors(report, registry) {
  const errors = []; const fail = (m) => errors.push(`quotes-report.json: ${m}`);
  if (!report || report.version !== 1) return ['quotes-report.json: needs version 1'];
  if (!STAMP_RE.test(report.ran_at || '')) fail('ran_at must be a UTC time like 2026-10-19T12:10:00Z');
  if (typeof report.runner !== 'string' || !report.runner) fail('runner must say where the run happened');
  if (!Array.isArray(report.results)) return [...errors, 'quotes-report.json: results must be a list'];
  // A report is a dated photograph of a run: the register may have gained entries since (a new row) or lost some (a row removed). That is not an
  // error: reportCoverage lists them (notRead, stale); in this repository only scripts/quotes-report.test.mjs calls it. What must hold is that the report agrees with itself.
  const seen = new Set();
  for (const r of report.results) {
    if (seen.has(r.id)) fail(`${r.id}: twice`); seen.add(r.id);
    if (!RESULTS.includes(r.result)) fail(`${r.id}: unknown result ${JSON.stringify(r.result)}`);
    if (!Number.isInteger(r.runs_in_a_row) || r.runs_in_a_row < 0 || (r.result === 'ok') !== (r.runs_in_a_row === 0)) fail(`${r.id}: runs_in_a_row is 0 exactly when the result is ok`);
    if (!/^https:\/\//.test(r.source_url || '')) fail(`${r.id}: source_url must be https`);
    if (!DATE_RE.test(r.read_on || '')) fail(`${r.id}: read_on must be a date`);
    if (r.result === 'person_only' ? !(typeof r.detail === 'string' && r.detail) : r.detail !== undefined) fail(`${r.id}: a detail (the robots.txt rule that applies) is given exactly when the result is person_only`);
  }
  const s = report.summary || {};
  // A report written before person_only existed has no count for it: that is a count of zero.
  for (const k of RESULTS) if ((k === 'person_only' ? s[k] ?? 0 : s[k]) !== report.results.filter((r) => r.result === k).length) fail(`summary.${k} does not match the results`);
  if (s.total !== report.results.length) fail('summary.total does not match the results');
  return errors;
}

/** What the register has gained or lost since the run of the report: new entries are not read yet, and results of removed ones are stale. */
export function reportCoverage(report, registry) {
  const inRegister = new Set((registry.entries || []).map((e) => e.id)); const inReport = new Set(((report && report.results) || []).map((r) => r.id));
  return { notRead: [...inRegister].filter((id) => !inReport.has(id)), stale: [...inReport].filter((id) => !inRegister.has(id)) };
}

/** How old the report is, in whole days, and the level this returns for that age: none (no report or no valid ran_at), ok, amber (from AMBER_DAYS), red (from RED_DAYS). */
export function reportAge(report, nowMs) {
  if (!report || !STAMP_RE.test(report.ran_at || '')) return { days: null, level: 'none' };
  const days = Math.max(0, Math.floor((nowMs - Date.parse(report.ran_at)) / 86400000));
  return { days, level: days >= RED_DAYS ? 'red' : days >= AMBER_DAYS ? 'amber' : 'ok' };
}
