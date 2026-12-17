#!/usr/bin/env node
// community-health.mjs — keeps the "Community health" tracker issue up to date (.github/workflows/community-health.yml).
//
// Once a week it counts the good first issues free to take and works out, as totals only, the stars and how many
// outside contributors starred or came back (scripts/lib/community-health.mjs). It rewrites the body of one open issue
// (created the first time, found again by its marker), and comments there only when the supply of good first issues
// has just gone low. It never labels, assigns or closes anything else. Every GitHub call goes through `api`, injected,
// so the tests run offline.
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubApi } from './issue-assign.mjs';
import { BOT, maintainers } from './lib/take-reminder.mjs';
import {
  MARKER, TITLE, communityTotals, freeGoodFirst, issueBody, lowComment, lowSupply, wasLow,
} from './lib/community-health.mjs';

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

const STARS_QUERY = 'query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){stargazers(first:100,after:$after){edges{starredAt node{login}} pageInfo{hasNextPage endCursor}}}}';

/**
 * The stargazers as [{ user: { login }, starred_at }]: the REST list first, else GraphQL (a workflow token may be refused
 * one and not the other), else null, with a warning. The people are only counted, never shown.
 */
export async function readStargazers(api, repo, warn = () => {}) {
  try { return await all(api, `/repos/${repo}/stargazers`); } catch (err) { warn(`::warning::REST stargazers: ${describe(err)}; trying GraphQL.`); }
  try {
    const [owner, name] = repo.split('/');
    const out = [];
    for (let after = null; ;) {
      const res = await api('POST', '/graphql', { query: STARS_QUERY, variables: { owner, name, after } });
      const page = res?.data?.repository?.stargazers;
      if (!page) throw new Error('no stargazers in the answer');
      out.push(...page.edges.map((e) => ({ user: { login: e.node?.login }, starred_at: e.starredAt })));
      if (!page.pageInfo.hasNextPage) return out;
      after = page.pageInfo.endCursor;
    }
  } catch (err) {
    warn(`::warning::GraphQL stargazers: ${describe(err)}; the star rows say not available.`);
    return null;
  }
}

const describe = (err) => (err?.status ? `HTTP ${err.status}` : 'no answer');

/**
 * Runs once. Returns the exit code.
 * @param {object} o
 * @param {Record<string,string|undefined>} o.env  GITHUB_REPOSITORY, GITHUB_STEP_SUMMARY
 * @param {(method: string, path: string, body?: object) => Promise<any>} o.api  stargazers must come with starred_at (star+json)
 */
export async function run({
  env, api, now = Date.now(), readFile = (p) => readFileSync(p, 'utf8'),
  summary = (text) => { if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`); },
  log = console.log, error = console.error,
}) {
  const repo = env.GITHUB_REPOSITORY;
  const team = maintainers(readFile(join(ROOT, 'MAINTAINERS.md')));
  if (!team.length) { error('::error::No maintainer found in MAINTAINERS.md.'); return 1; }
  let pulls; let goodFirst; let stargazers; let trackers;
  let reading = 'the pull requests';
  try {
    pulls = await all(api, `/repos/${repo}/pulls?state=closed`);
    reading = 'the good first issues';
    goodFirst = await all(api, `/repos/${repo}/issues?state=open&labels=${encodeURIComponent('good first issue')}`);
    reading = 'the tracker issues';
    trackers = await all(api, `/repos/${repo}/issues?state=open&labels=tracker`);
  } catch (err) {
    error(`::error::Could not read ${reading} (${describe(err)}).`);
    return 1;
  }
  const supply = freeGoodFirst(goodFirst);
  stargazers = await readStargazers(api, repo, error);
  let starCount = null;
  if (!stargazers) {
    try { starCount = (await api('GET', `/repos/${repo}`))?.stargazers_count ?? null; } catch { /* the row then says not available */ }
  }
  const totals = communityTotals({ pulls, stargazers, starCount, team, now });
  const body = issueBody({ date: new Date(now).toISOString().slice(0, 10), supply, totals });
  const existing = trackers.find((i) => !i.pull_request && i.user?.login === BOT && String(i.body ?? '').includes(MARKER));
  try {
    if (existing) {
      await api('PATCH', `/repos/${repo}/issues/${existing.number}`, { body });
      if (lowSupply(supply) && !wasLow(existing.body)) await api('POST', `/repos/${repo}/issues/${existing.number}/comments`, { body: lowComment(supply) });
    } else {
      const created = await api('POST', `/repos/${repo}/issues`, { title: TITLE, body, labels: ['tracker'] });
      if (lowSupply(supply)) await api('POST', `/repos/${repo}/issues/${created.number}/comments`, { body: lowComment(supply) });
    }
  } catch (err) {
    error(`::error::Could not update the ${TITLE} issue (${describe(err)}).`);
    return 1;
  }
  summary(`## ${TITLE}\n\n${body}\n`);
  log(`${TITLE}: ${supply.task} free good first issues to take; ${totals.starred ?? 'n/a'} of ${totals.contributors} contributors starred.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const base = githubApi();
  // Stargazers carry starred_at only with the star+json media type.
  const api = (method, path, body) => (path.includes('/stargazers') ? starApi(path) : base(method, path, body));
  const starApi = async (path) => {
    const res = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}${path}`, {
      headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github.star+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'community-health' },
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  };
  run({ env: process.env, api }).then((code) => { process.exitCode = code; }, () => {
    console.error('::error::The community health run stopped on an unexpected error.');
    process.exitCode = 1;
  });
}
