#!/usr/bin/env node
// Preview repository metadata by default; only --write can replace issue #4's body and the generated status block of the trackers.
//
//   node scripts/refresh-worklist.mjs           print issue #4's body and the tracker status blocks (no GitHub access)
//   node scripts/refresh-worklist.mjs --write   replace issue #4's body, then the AUTOGEN:status block of issues #7, #8 and #455
//
// Issue #4 also shows the quote drift reported by the weekly source watch (scripts/source-watch.mjs), read from its one issue by its exact
// title. Only our own slugs, ids, numbers and URLs travel; never page text. A tracker is edited only between its AUTOGEN:status markers.
import { isoDay } from './lib/dates.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stalenessWorklist } from './staleness.mjs';
import { ISSUE_TITLE as SOURCE_WATCH_TITLE, driftSummary } from './lib/source-watch.mjs';
import { fieldCheckStatus, hasReceipt, NULL_REASONS } from './lib/field-checks.mjs';
import { plural } from './lib/text.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'pacocartones/free-llm-api-hub';
const ENDPOINT = `repos/${REPO}/issues/4`;
const PROCESS_OPTIONS = { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000, maxBuffer: 1024 * 1024 };
const issueUrl = (n) => `https://github.com/${REPO}/issues/${n}`;

export const STATUS_START = '<!-- AUTOGEN:status:start -->';
export const STATUS_END = '<!-- AUTOGEN:status:end -->';
/** The trackers whose status block is generated: a tri-state flag (#7, #8) or the models_free backfill (#455). */
export const TRACKERS = Object.freeze([
  Object.freeze({ number: 7, kind: 'flag', field: 'phone_required' }),
  Object.freeze({ number: 8, kind: 'flag', field: 'commercial_ok' }),
  Object.freeze({ number: 455, kind: 'models_free' }),
]);

/** The "Quote drift" section of issue #4, from driftSummary() (scripts/lib/source-watch.mjs). Pure. */
export function quoteDriftSection(drift) {
  const out = ['### 🔎 Quote drift'];
  if (drift?.state === 'unreadable') {
    out.push('_The source watch issue could not be read in this refresh._');
    return out.join('\n');
  }
  if (!drift || drift.state === 'absent' || !Number.isInteger(drift.number)) {
    out.push('_Source watch has not reported yet._');
    return out.join('\n');
  }
  const link = `[#${drift.number}](${issueUrl(drift.number)})`;
  const date = drift.ranOn || 'date unknown';
  if (drift.state === 'closed') {
    out.push(`No quote drift in the last source watch (${date}).`);
    return out.join('\n');
  }
  const missing = Array.isArray(drift.missing) ? drift.missing : [];
  const quotes = missing.reduce((n, m) => n + m.ids.length, 0);
  out.push(
    `_From the weekly [source watch](${issueUrl(drift.number)}) run of ${date}: it re-reads every page cited in \`data/quotes.json\`. A missing quote is a lead for a person, not a verdict; re-check it as [docs/update-playbook.md](https://github.com/${REPO}/blob/main/docs/update-playbook.md#source-watch) says._`,
    '',
    `**${plural(missing.length, 'provider')}** with **${plural(quotes, 'quote')}** no longer found · **${plural(drift.flaggedTwoRuns || 0, 'fetch error')}** lasting two runs in a row` +
      (drift.browserRead ? ` · ${plural(drift.browserRead, 'quote')} read in a browser, not checkable by the job` : '') + '.',
  );
  if (missing.length) out.push('', ...missing.map((m) => `- [ ] \`${m.slug}\` — ${plural(m.ids.length, 'quote')} (${link})`));
  return out.join('\n');
}

export function worklistIssueBody(providers, now, sourceSha, drift = { state: 'absent' }) {
  if (!(now instanceof Date) || !Number.isFinite(+now)) throw new Error('Invalid clock');
  if (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('Invalid source SHA');
  return [
    `Worklist refreshed: **${isoDay(now)} UTC**.`,
    `Dataset: [data/providers.json](https://github.com/pacocartones/free-llm-api-hub/blob/${sourceSha}/data/providers.json).`,
    '',
    '**Worklist refresh only; provider claims were not re-verified.**',
    '',
    'This entire issue body is generated and replaced on each refresh, resetting checkboxes. Keep discussion in comments; checked boxes are not evidence of completed provider verification.',
    '',
    quoteDriftSection(drift),
    '',
    stalenessWorklist(providers, now),
    '',
  ].join('\n');
}

export function updateWorklistIssue(body, runGh) {
  const current = JSON.parse(runGh(['api', ENDPOINT]));
  if (!current || current.number !== 4 || current.state !== 'open' || typeof current.body !== 'string' || Object.hasOwn(current, 'pull_request')) {
    throw new Error('Expected open issue #4 with a string body, not a pull request');
  }
  if (current.body === body) return false;
  const updated = JSON.parse(runGh(['api', '--method', 'PATCH', ENDPOINT, '--input', '-'], JSON.stringify({ body })));
  if (!updated || updated.number !== 4 || updated.body !== body) {
    throw new Error('Issue #4 PATCH response did not match the requested body');
  }
  return true;
}

/**
 * The source-watch issue, found by its exact title in one search call (open or closed), as driftSummary() reads it. Never throws: a
 * failed or odd search, or an incomplete one that did not find it, is "unreadable", so the worklist is still published and says so.
 */
export function readQuoteDrift(runGh) {
  try {
    const q = `repo:${REPO} is:issue in:title "${SOURCE_WATCH_TITLE}"`;
    const found = JSON.parse(runGh(['api', '--method', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'per_page=20']));
    const issue = found.items
      .filter((i) => i && i.title === SOURCE_WATCH_TITLE && !Object.hasOwn(i, 'pull_request') && Number.isInteger(i.number))
      .sort((a, b) => a.number - b.number)[0];
    if (!issue && found.incomplete_results) return { state: 'unreadable' };
    return driftSummary(issue || null);
  } catch {
    return { state: 'unreadable' };
  }
}

const code = (s) => `\`${s}\``;
const slugList = (slugs) => (slugs.length ? slugs.map(code).join(', ') : 'none');

/** The generated status block of one tracker (without the markers), from data/providers.json. Pure. */
export function trackerStatusBlock(tracker, providers, now, sourceSha) {
  if (!(now instanceof Date) || !Number.isFinite(+now)) throw new Error('Invalid clock');
  if (typeof sourceSha !== 'string' || !/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('Invalid source SHA');
  const head = `_Status at main [\`${sourceSha.slice(0, 7)}\`](https://github.com/${REPO}/commit/${sourceSha}) (${isoDay(now)} UTC), generated from \`data/providers.json\` by \`scripts/refresh-worklist.mjs\`. This block is replaced on each weekly refresh; write outside the markers._`;
  const bySlug = (a, b) => a.slug.localeCompare(b.slug, 'en');
  const sorted = [...providers].sort(bySlug);
  if (tracker.kind === 'flag') {
    const { field } = tracker;
    const values = field === 'commercial_ok' ? [true, false, 'conditional'] : [true, false];
    const isNull = (p) => p[field] === null || p[field] === undefined;
    const nulls = sorted.filter(isNull);
    const counts = values.map((v) => `**${sorted.filter((p) => p[field] === v).length}** ${code(JSON.stringify(v))}`);
    const reasons = NULL_REASONS.map((r) => `${nulls.filter((p) => fieldCheckStatus(p, field) === r).length} ${code(r)}`);
    const noReason = nulls.filter((p) => !NULL_REASONS.includes(fieldCheckStatus(p, field))).map((p) => p.slug);
    const noQuote = sorted.filter((p) => !isNull(p) && !hasReceipt(p, field)).map((p) => p.slug);
    return [
      head,
      '',
      `- **${sorted.length}** providers: ${counts.join(', ')}, **${nulls.length}** \`null\`.`,
      `- \`null\` by reason (\`field_checks.${field}\`): ${reasons.join(', ')}.`,
      `- \`null\` with no recorded reason (expected: none): ${slugList(noReason)}.`,
      `- A value with no registered quote: ${slugList(noQuote)}.`,
    ].join('\n');
  }
  if (tracker.kind === 'models_free') {
    const todo = sorted.filter((p) => p.is_text_llm === true && p.verified === true && !(Array.isArray(p.models_free) && p.models_free.length));
    return [
      head,
      '',
      `**${todo.length}** active text-LLM providers (\`is_text_llm\` and \`verified\`) have no \`models_free\` sample:`,
      '',
      ...(todo.length ? todo.map((p) => `- [ ] ${code(p.slug)}`) : ['_None._']),
    ].join('\n');
  }
  throw new Error('Unknown tracker kind');
}

/**
 * The body with its one status block replaced, or null when the body has no markers (or they are not exactly one start then one end):
 * then the issue is not edited. Everything outside the markers is kept byte for byte.
 */
export function replaceStatusBlock(body, block) {
  const starts = body.split(STATUS_START).length - 1;
  const ends = body.split(STATUS_END).length - 1;
  const from = body.indexOf(STATUS_START);
  const to = body.indexOf(STATUS_END);
  if (starts !== 1 || ends !== 1 || to < from) return null;
  return `${body.slice(0, from + STATUS_START.length)}\n${block}\n${body.slice(to)}`;
}

/**
 * Publication of one tracker, the same contract as issue #4: GET, check it is the open issue asked for (not a pull request), PATCH only
 * when the block changed, through stdin, and check the reply. @returns {'updated' | 'unchanged' | 'no-markers'}
 */
export function updateTrackerIssue(number, block, runGh) {
  const endpoint = `repos/${REPO}/issues/${number}`;
  const current = JSON.parse(runGh(['api', endpoint]));
  if (!current || current.number !== number || current.state !== 'open' || typeof current.body !== 'string' || Object.hasOwn(current, 'pull_request')) {
    throw new Error(`Expected open issue #${number} with a string body, not a pull request`);
  }
  const body = replaceStatusBlock(current.body, block);
  if (body === null) return 'no-markers';
  if (body === current.body) return 'unchanged';
  const updated = JSON.parse(runGh(['api', '--method', 'PATCH', endpoint, '--input', '-'], JSON.stringify({ body })));
  if (!updated || updated.number !== number || updated.body !== body) {
    throw new Error(`Issue #${number} PATCH response did not match the requested body`);
  }
  return 'updated';
}

/** What a maintainer pastes once into a tracker with no markers. */
export const markedBlock = (block) => `${STATUS_START}\n${block}\n${STATUS_END}`;

function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--write')) {
    console.error('Unknown argument; only --write is supported.');
    process.exitCode = 1;
    return;
  }
  const { providers } = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  const now = new Date();
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { ...PROCESS_OPTIONS, cwd: ROOT }).trim();
  const blocks = TRACKERS.map((t) => [t.number, trackerStatusBlock(t, providers, now, sourceSha)]);
  if (!args.includes('--write')) {
    process.stdout.write(worklistIssueBody(providers, now, sourceSha));
    for (const [number, block] of blocks) process.stdout.write(`\n---\nTracker #${number}, status block (preview):\n\n${markedBlock(block)}\n`);
    return;
  }
  const runGh = (ghArgs, input) => execFileSync('gh', ghArgs, { ...PROCESS_OPTIONS, input });
  const body = worklistIssueBody(providers, now, sourceSha, readQuoteDrift(runGh));
  const changed = updateWorklistIssue(body, runGh);
  console.log(changed ? 'Updated issue #4 worklist.' : 'Issue #4 worklist unchanged; skipped PATCH.');
  let failed = 0;
  for (const [number, block] of blocks) {
    let result;
    try { result = updateTrackerIssue(number, block, runGh); }
    catch {
      // Same rule as issue #4: no child diagnostics. The next tracker is still refreshed.
      console.error(`Tracker status refresh failed for issue #${number}. Check that it is an open issue.`);
      failed++;
      continue;
    }
    if (result === 'no-markers') console.log(`Issue #${number} has no AUTOGEN:status markers; not edited. A maintainer would place once:\n\n${markedBlock(block)}\n`);
    else console.log(result === 'updated' ? `Updated issue #${number} status block.` : `Issue #${number} status block unchanged; skipped PATCH.`);
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch {
    // Do not print child-process errors: they may include credentials or response bodies.
    console.error('Worklist refresh failed. Check arguments, git HEAD, and access to open issue #4.');
    process.exitCode = 1;
  }
}
