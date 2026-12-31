#!/usr/bin/env node
// issue-assign.mjs — the runner of the /take and /release bot (.github/workflows/issue-assign.yml).
//
// It reads the comment from the event file (GITHUB_EVENT_PATH), never from the environment, and never prints any of it:
// GitHub prints a step's env in the public log. The decisions are pure functions in scripts/lib/issue-assign.mjs; every
// GitHub call goes through `api`, injected, so the tests run without the network. It imports only Node built-ins and
// scripts/lib, and the workflow installs nothing.
//
// The limit of MAX_OPEN open assigned issues per person is checked before assigning and again after: runs for different
// issues are parallel, so several /take in a row can all pass the first check. After assigning, the run lists the
// person's open assigned issues again; above the limit, it keeps the first MAX_OPEN by the time of their latest
// `assigned` event (ties by the event's id, then by issue number) and, if its own issue is not among them, unassigns it
// and replies with the limit message. Each run undoes only its own issue.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RELEASE, actionable, decideRelease, decideTake, keptIssues, latestAssigned, messages, missingEvents, parseCommand,
} from './lib/issue-assign.mjs';

export const RETRIES = 3; // reads again of missing `assigned` events
export const PAUSE_MS = 2000;

const EVENT_ERROR = '::error::Could not read the comment from the event file.';

/** The fields of the event this bot uses, or null when the file is missing or not an issue_comment event. */
export function readEvent(text) {
  let event;
  try { event = JSON.parse(text); } catch { return null; }
  const comment = event?.comment;
  if (!comment || typeof comment !== 'object') return null;
  const body = comment.body ?? '';
  if (typeof body !== 'string') return null;
  return {
    body,
    author: comment.user?.login ?? '',
    userType: comment.user?.type ?? '',
    createdAt: comment.created_at ?? '',
    issue: Number(event.issue?.number),
  };
}

/** Every page of a list endpoint (100 per page). */
export async function all(api, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const items = await api('GET', `${path}${sep}per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw Object.assign(new Error('not a list'), { path });
    out.push(...items);
    if (items.length < 100) return out;
  }
}

/** The person's open assigned issues (pull requests left out), as numbers. */
async function openAssigned(api, repo, login) {
  const items = await all(api, `/repos/${repo}/issues?state=open&assignee=${encodeURIComponent(login)}`);
  return items.filter((i) => !i.pull_request).map((i) => i.number);
}

/** A failed call in the words of the log: its HTTP status, never the answer. */
export const describe = (err) => (err?.status ? `HTTP ${err.status}` : 'no answer');

/**
 * Runs the bot once. Returns the exit code.
 * @param {object} o
 * @param {Record<string,string|undefined>} o.env  MAX_OPEN, RULES, GITHUB_REPOSITORY, GITHUB_EVENT_PATH
 * @param {(method: string, path: string, body?: object) => Promise<any>} o.api  a GitHub REST call; throws { status } on failure
 * @param {(path: string) => string} [o.readFile]
 * @param {(ms: number) => Promise<void>} [o.sleep]
 */
export async function run({ env, api, readFile = (p) => readFileSync(p, 'utf8'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, error = console.error }) {
  let event = null;
  try { if (env.GITHUB_EVENT_PATH) event = readEvent(readFile(env.GITHUB_EVENT_PATH)); } catch { event = null; }
  if (!event || !Number.isInteger(event.issue) || !event.author) { error(EVENT_ERROR); return 1; }

  const command = parseCommand(event.body);
  if (!command || event.userType !== 'User') return 0;
  const max = Number(env.MAX_OPEN);
  if (!Number.isInteger(max) || max < 1) { error('::error::MAX_OPEN is not a positive whole number.'); return 1; }
  const repo = env.GITHUB_REPOSITORY;
  const { author } = event;
  const n = event.issue;
  const issuePath = `/repos/${repo}/issues/${n}`;
  const say = (body) => api('POST', `${issuePath}/comments`, { body });

  let issue;
  try {
    issue = await api('GET', issuePath); // the live issue, not the event's copy: a run that waited may find it assigned
  } catch (err) {
    error(`::error::Could not read issue #${n} (${describe(err)}); nothing was changed.`);
    return 1;
  }
  if (!actionable(issue)) return 0;

  if (command === RELEASE) {
    const decision = decideRelease({ author, issue });
    if (decision.action === 'reply') {
      try { await say(decision.body); } catch (err) {
        error(`::error::Could not reply on #${n} (${describe(err)}); nothing was changed.`);
        return 1;
      }
      log(`Did not release #${n} for ${author}: not assigned to them.`);
      return 0;
    }
    try { await api('DELETE', `${issuePath}/assignees`, { assignees: [author] }); } catch (err) {
      error(`::error::Could not unassign ${author} from #${n} (${describe(err)}); nothing was changed.`);
      return 1;
    }
    try { await say(decision.body); } catch (err) {
      error(`::error::Unassigned ${author} from #${n}, but the reply failed (${describe(err)}).`);
      return 1;
    }
    log(`Released #${n} for ${author}.`);
    return 0;
  }

  // /take, before assigning
  let open = 0;
  try {
    // The list is read only when the issue itself would be assigned.
    if (decideTake({ author, issue, open: 0, max }).action === 'assign') open = (await openAssigned(api, repo, author)).length;
  } catch (err) {
    error(`::error::Could not list the open issues assigned to ${author} (${describe(err)}); nothing was changed.`);
    return 1;
  }
  const decision = decideTake({ author, issue, open, max });
  if (decision.action === 'reply') {
    try { await say(decision.body); } catch (err) {
      error(`::error::Could not reply on #${n} (${describe(err)}); nothing was assigned.`);
      return 1;
    }
    log(`Did not assign #${n} to ${author}.`);
    return 0;
  }

  try { await api('POST', `${issuePath}/assignees`, { assignees: [author] }); } catch (err) {
    error(`::error::Could not assign #${n} to ${author} (${describe(err)}); nothing was changed.`);
    return 1;
  }

  // /take, after assigning: count again, since other runs of the same person may have assigned meanwhile.
  const after = (what, err) => {
    error(`::error::Assigned #${n} to ${author}, but ${what} (${describe(err)}). The issue stays assigned and no reply was posted; check the limit by hand.`);
    return 1;
  };
  let numbers;
  try { numbers = await openAssigned(api, repo, author); } catch (err) { return after('could not count their open issues again', err); }
  if (!numbers.includes(n)) numbers.push(n); // the list may not show the new assignment yet
  if (numbers.length > max) {
    const issues = numbers.map((number) => ({ number, event: null }));
    const read = async (wanted) => {
      for (const i of issues) {
        if (!wanted.includes(i.number)) continue;
        i.event = latestAssigned(await all(api, `/repos/${repo}/issues/${i.number}/events`), author);
      }
    };
    try {
      let missing = numbers;
      for (let attempt = 0; ; attempt++) {
        await read(missing);
        missing = missingEvents(issues, { own: n, since: event.createdAt });
        if (!missing.length) break;
        if (attempt === RETRIES) {
          error(`::error::Assigned #${n} to ${author}, but GitHub does not return the assignment of #${missing.join(', #')} yet, so the order of the assignments is unknown. The issue stays assigned and no reply was posted; check the limit by hand.`);
          return 1;
        }
        await sleep(PAUSE_MS);
      }
    } catch (err) { return after('could not read the assignment events', err); }
    if (!keptIssues(issues, max).includes(n)) {
      try { await api('DELETE', `${issuePath}/assignees`, { assignees: [author] }); } catch (err) {
        error(`::error::${author} is over the limit with #${n}, but unassigning failed (${describe(err)}): #${n} is still assigned to them and no reply was posted.`);
        return 1;
      }
      try { await say(messages.limit(author, numbers.length - 1, max)); } catch (err) {
        error(`::error::Unassigned #${n} from ${author} (over the limit), but the reply failed (${describe(err)}).`);
        return 1;
      }
      log(`Unassigned #${n} from ${author}: over the limit after a recount.`);
      return 0;
    }
  }
  try { await say(messages.assigned(author, env.RULES)); } catch (err) {
    error(`::error::Assigned #${n} to ${author}, but the reply failed (${describe(err)}).`);
    return 1;
  }
  log(`Assigned #${n} to ${author}.`);
  return 0;
}

/** A GitHub REST call with the workflow's token. Throws { status } on a failure; never prints the answer. */
export function githubApi(env = process.env) {
  const base = env.GITHUB_API_URL || 'https://api.github.com';
  return async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
        'user-agent': 'issue-assign', ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return text ? JSON.parse(text) : null;
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run({ env: process.env, api: githubApi() }).then((code) => { process.exitCode = code; }, () => {
    console.error('::error::The issue assignment bot stopped on an unexpected error.');
    process.exitCode = 1;
  });
}
