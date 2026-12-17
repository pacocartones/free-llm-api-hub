#!/usr/bin/env node
// thank-past-contributors.mjs — the one-off thank-you to past contributors (.github/workflows/thank-past-contributors.yml).
//
// MODE: `on` posts, `shadow` only lists in the job summary, anything else does nothing. LIMIT: how many comments one run
// posts (default 15, at most 30). One comment per outside person with a merged pull request, on their latest merged one:
// thanks, up to three open good first issues, and an optional star line. A hidden marker per login, read back from the
// bot's comments since SINCE, makes every run skip the people already thanked, so the round can go in small batches.
// It never labels, assigns, closes or edits anything. The decisions are pure functions in
// scripts/lib/thank-past-contributors.mjs; every GitHub call goes through `api`, injected, so the tests run offline.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubApi } from './issue-assign.mjs';
import { maintainers } from './lib/take-reminder.mjs';
import {
  SINCE, listedIn, openGoodFirst, parseLimit, parseMode, recipients, suggestionsFor, thankedLogins, thanksText,
} from './lib/thank-past-contributors.mjs';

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
 * Runs one batch. Returns the exit code.
 * @param {object} o
 * @param {Record<string,string|undefined>} o.env  MODE, LIMIT, GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY
 * @param {(method: string, path: string, body?: object) => Promise<any>} o.api
 */
export async function run({
  env, api, readFile = (p) => readFileSync(p, 'utf8'),
  summary = (text) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`); },
  log = console.log, error = console.error,
}) {
  const mode = parseMode(env.MODE);
  if (mode === 'off') { log('MODE is neither on nor shadow: nothing to do.'); return 0; }
  const limit = parseLimit(env.LIMIT);
  const repo = env.GITHUB_REPOSITORY;
  const team = maintainers(readFile(join(ROOT, 'MAINTAINERS.md')));
  if (!team.length) { error('::error::No maintainer found in MAINTAINERS.md.'); return 1; }
  const contributorsMd = readFile(join(ROOT, 'CONTRIBUTORS.md'));

  let pulls; let comments; let issues;
  try {
    pulls = await all(api, `/repos/${repo}/pulls?state=closed`);
    comments = await all(api, `/repos/${repo}/issues/comments?since=${SINCE}`);
    issues = await all(api, `/repos/${repo}/issues?state=open&labels=${encodeURIComponent('good first issue')}`);
  } catch (err) {
    error(`::error::Could not read the pull requests, comments or issues (${describe(err)}).`);
    return 1;
  }
  const pending = recipients(pulls, { team, thanked: thankedLogins(comments) });
  const chosen = pending.slice(0, limit);
  const pool = openGoodFirst(issues);
  const list = `https://github.com/${repo}/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22+no%3Aassignee`;
  const contributors = `https://github.com/${repo}/blob/main/CONTRIBUTORS.md`;
  const planned = chosen.map((r, i) => ({
    ...r,
    listed: listedIn(contributorsMd, r.login),
    body: thanksText({ ...r, listed: listedIn(contributorsMd, r.login), contributors, picks: suggestionsFor(pool, i), list }),
  }));
  const rows = planned.map((r) => `| #${r.number} | @${r.login} | ${r.mergedAt.slice(0, 10)} | ${r.listed ? 'yes' : 'no'} |`);
  const table = rows.length ? ['| Pull request | Contributor | Merged | In CONTRIBUTORS.md |', '|---|---|---|---|', ...rows].join('\n') : 'Nobody left to thank.';
  const head = `${pending.length} people not thanked yet; this run: ${planned.length} (limit ${limit}).`;
  if (mode === 'shadow') {
    const sample = planned.length ? `\n\n### The first comment, as it would be posted\n\n\`\`\`\`markdown\n${planned[0].body}\n\`\`\`\`\n` : '';
    summary(`## Thank past contributors (shadow: nothing posted)\n\n${head}\n\n${table}${sample}`);
    log(`Shadow mode: ${head} Nothing posted.`);
    return 0;
  }
  let posted = 0; let failures = 0;
  for (const r of planned) {
    try {
      await api('POST', `/repos/${repo}/issues/${r.number}/comments`, { body: r.body });
      posted++;
    } catch (err) {
      failures++;
      error(`::error::Could not post the thank-you on #${r.number} (${describe(err)}).`);
    }
  }
  summary(`## Thank past contributors\n\n${head} Posted: ${posted}.\n\n${table}\n`);
  log(`${posted} thank-you comment(s) posted; ${pending.length - posted} left.`);
  return failures ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run({ env: process.env, api: githubApi() }).then((code) => { process.exitCode = code; }, () => {
    console.error('::error::The thank-you run stopped on an unexpected error.');
    process.exitCode = 1;
  });
}
