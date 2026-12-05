#!/usr/bin/env node
// take-reminder.mjs — the daily reminder to people who claimed an issue a week ago (.github/workflows/take-reminder.yml).
//
// TAKE_REMINDER_MODE: `on` posts the reminders, `shadow` only lists them in the job summary, anything else does nothing.
// It reads one paginated list of the open assigned issues and, per issue worth it, its timeline; it posts at most
// MAX_COMMENTS comments per run, oldest assignment first, one per assignment (a hidden marker holds the id of the
// `assigned` event). It never unassigns, closes or labels anything. The decisions are pure functions in
// scripts/lib/take-reminder.mjs; every GitHub call goes through `api`, injected, so the tests run without the network.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubApi } from './issue-assign.mjs';
import { maintainers, parseMode, reminderText, remindersFor, selectReminders, worthReading } from './lib/take-reminder.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function all(api, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const items = await api('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw new Error('not a list');
    out.push(...items);
    if (items.length < 100) return out;
  }
}

const describe = (err) => (err?.status ? `HTTP ${err.status}` : 'no answer');

/**
 * Runs the reminder once. Returns the exit code.
 * @param {object} o
 * @param {Record<string,string|undefined>} o.env  TAKE_REMINDER_MODE, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY
 * @param {(method: string, path: string, body?: object) => Promise<any>} o.api
 */
export async function run({
  env, api, now = Date.now(), readFile = (p) => readFileSync(p, 'utf8'),
  summary = (text) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`); },
  log = console.log, error = console.error,
}) {
  const mode = parseMode(env.TAKE_REMINDER_MODE);
  if (mode === 'off') { log('TAKE_REMINDER_MODE is neither on nor shadow: nothing to do.'); return 0; }
  const repo = env.GITHUB_REPOSITORY;
  const team = maintainers(readFile(join(ROOT, 'MAINTAINERS.md')));
  if (!team.length) { error('::error::No maintainer found in MAINTAINERS.md.'); return 1; }

  let issues;
  try { issues = await all(api, `/repos/${repo}/issues?state=open&assignee=*&sort=created&direction=asc`); } catch (err) {
    error(`::error::Could not list the open assigned issues (${describe(err)}).`);
    return 1;
  }
  const found = [];
  let failures = 0;
  for (const issue of issues) {
    if (!worthReading(issue, team)) continue;
    try {
      found.push(...remindersFor(issue, await all(api, `/repos/${repo}/issues/${issue.number}/timeline`), { now, team }));
    } catch (err) {
      failures++;
      error(`::warning::Could not read the timeline of #${issue.number} (${describe(err)}); skipped.`);
    }
  }
  const chosen = selectReminders(found);
  const rows = chosen.map((r) => `| #${r.number} | @${r.login} | ${r.event.created_at} |`);
  const table = rows.length ? ['| Issue | Assignee | Assigned |', '|---|---|---|', ...rows].join('\n') : 'Nobody to remind.';
  if (mode === 'shadow') {
    summary(`## Take reminder (shadow: nothing posted)\n\n${table}\n`);
    log(`Shadow mode: ${chosen.length} reminder(s) listed in the job summary, none posted.`);
    return failures ? 1 : 0;
  }
  let posted = 0;
  for (const r of chosen) {
    try {
      await api('POST', `/repos/${repo}/issues/${r.number}/comments`, { body: reminderText(r.login, r.event.id) });
      posted++;
    } catch (err) {
      failures++;
      error(`::error::Could not post the reminder on #${r.number} (${describe(err)}).`);
    }
  }
  summary(`## Take reminder\n\n${posted} of ${chosen.length} reminder(s) posted.\n\n${table}\n`);
  log(`${posted} reminder(s) posted.`);
  return failures ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run({ env: process.env, api: githubApi() }).then((code) => { process.exitCode = code; }, () => {
    console.error('::error::The take reminder stopped on an unexpected error.');
    process.exitCode = 1;
  });
}
