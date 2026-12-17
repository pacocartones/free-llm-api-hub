// community-health.mjs — the weekly community figures, as pure functions: how many good first issues are free to take,
// and, as totals only, how stars and returning contributors move. The runner, scripts/community-health.mjs, reads the
// pull requests, issues and stargazers and keeps one tracker issue up to date (.github/workflows/community-health.yml).
// No function here returns a list of people: only counts and shares.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const LOW_SUPPLY = 10;
export const RETURN_DAYS = 60;
export const TITLE = 'Community health';
export const MARKER = '<!-- community-health:v1 -->';
export const LOW_MARKER = '<!-- community-health:low-supply -->';

const lower = (s) => String(s ?? '').toLowerCase();
const labelNames = (issue) => (issue?.labels ?? []).map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean);

/**
 * The open good first issues anyone can start, as counts: not a pull request, unassigned, not blocked or a tracker.
 * `task`: the ones that are claimed with /take (each is done once); `data`: type Data (one provider at a time, never used up).
 */
export function freeGoodFirst(issues) {
  const free = (Array.isArray(issues) ? issues : [])
    .filter((i) => i && !i.pull_request && i.state === 'open' && !(i.assignees ?? []).length)
    .filter((i) => labelNames(i).includes('good first issue') && !labelNames(i).some((l) => l === 'blocked' || l === 'tracker'));
  const data = free.filter((i) => i.type?.name === 'Data').length;
  return { task: free.length - data, data };
}

/** Whether the supply of good first issues that are done once is low. */
export const lowSupply = (supply, threshold = LOW_SUPPLY) => supply.task < threshold;

/** Per outside person (lower-case login), the merge times of their merged pull requests, ascending. */
export function mergesByPerson(pulls, team) {
  const out = new Map();
  for (const pr of Array.isArray(pulls) ? pulls : []) {
    if (!pr?.merged_at || pr.user?.type !== 'User' || !pr.user.login) continue;
    const key = lower(pr.user.login);
    if (team.includes(key)) continue;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(Date.parse(pr.merged_at));
  }
  for (const list of out.values()) list.sort((a, b) => a - b);
  return out;
}

/**
 * Totals from the merged pull requests and the stargazers ([{ user: { login }, starred_at }], the star+json media type):
 *   contributors     outside people with a merged pull request
 *   starred          how many of them have starred (a count; the people are not kept)
 *   eligible         contributors whose first merge is at least RETURN_DAYS old
 *   returned         how many of those merged again within RETURN_DAYS of their first merge
 *   stars            all stargazers; starsLast30: how many starred in the 30 days before `now`
 * With `stargazers` null (they could not be listed), `stars` is `starCount` and starred and starsLast30 are null.
 */
export function communityTotals({ pulls, stargazers, starCount = null, team, now }) {
  const listed = Array.isArray(stargazers);
  const merges = mergesByPerson(pulls, team);
  const starredBy = new Set((Array.isArray(stargazers) ? stargazers : []).map((s) => lower(s?.user?.login)).filter(Boolean));
  let starred = 0; let eligible = 0; let returned = 0;
  for (const [login, times] of merges) {
    if (listed && starredBy.has(login)) starred++;
    if (now - times[0] < RETURN_DAYS * DAY_MS) continue;
    eligible++;
    if (times.some((t) => t > times[0] && t - times[0] <= RETURN_DAYS * DAY_MS)) returned++;
  }
  if (!listed) return { contributors: merges.size, starred: null, eligible, returned, stars: starCount, starsLast30: null };
  const starsLast30 = stargazers.filter((s) => now - Date.parse(s?.starred_at) <= 30 * DAY_MS).length;
  return { contributors: merges.size, starred, eligible, returned, stars: stargazers.length, starsLast30 };
}

const NA = 'not available this run (the stargazers could not be listed)';
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');

/** The body of the tracker issue: the figures of `date` (YYYY-MM-DD), then the marker. */
export function issueBody({ date, supply, totals, threshold = LOW_SUPPLY }) {
  const low = lowSupply(supply, threshold);
  return [
    `Updated every Monday by \`.github/workflows/community-health.yml\` (last run: ${date}). Totals only: no list of people is kept or shown.`,
    '',
    '| Figure | Value |',
    '|---|---|',
    `| Free good first issues claimed with \`/take\` | ${supply.task}${low ? ` (below ${threshold}: add more)` : ''} |`,
    `| Free good first issues of type Data (never used up) | ${supply.data} |`,
    `| Stars | ${totals.stars ?? NA}${totals.starsLast30 === null ? '' : ` (${totals.starsLast30} in the last 30 days)`} |`,
    `| Outside contributors with a merged pull request | ${totals.contributors} |`,
    `| … of them who starred the repository | ${totals.starred === null ? NA : `${totals.starred} (${pct(totals.starred, totals.contributors)})`} |`,
    `| … who merged again within ${RETURN_DAYS} days of their first merge | ${totals.returned} of ${totals.eligible} (${pct(totals.returned, totals.eligible)}) |`,
    '',
    low
      ? `**Good first issues are running low.** Fewer than ${threshold} are free to take; the thank-you after a first merge has little to point at. Write a few more (see #1358 for the shape).`
      : 'Good first issues: enough are free to take.',
    MARKER,
  ].join('\n');
}

/** The comment that tells maintainers the supply went low; posted only when it was not low on the previous run. */
export const lowComment = (supply, threshold = LOW_SUPPLY) =>
  `Good first issues are running low: ${supply.task} free to take with \`/take\` (threshold ${threshold}). Please add a few.\n${LOW_MARKER}`;

/** Whether the previous body said the supply was low. */
export const wasLow = (body) => /\*\*Good first issues are running low\.\*\*/.test(String(body ?? ''));
