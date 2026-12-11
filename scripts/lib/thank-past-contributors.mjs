// thank-past-contributors.mjs — who gets the one-off thank-you of past contributors, and its text, as pure functions.
// The runner, scripts/thank-past-contributors.mjs, lists the pull requests, issues and comments
// (.github/workflows/thank-past-contributors.yml).
import { BOT, parseMode } from './take-reminder.mjs';

export { parseMode };
export const DEFAULT_LIMIT = 15;
export const MAX_LIMIT = 30;
export const SUGGESTIONS = 3;
export const SKIP_LABELS = ['blocked', 'tracker'];
// The first day of the round: earlier comments cannot carry the marker, so only comments since then are read.
export const SINCE = '2026-12-11T00:00:00Z';

/** How many comments one run posts: a whole number from 1 to MAX_LIMIT, else DEFAULT_LIMIT. */
export function parseLimit(value) {
  const n = Number(String(value ?? '').trim());
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
}

const lower = (s) => String(s ?? '').toLowerCase();

/** The hidden marker of one thank-you: one per person, by login (lower case). */
export const marker = (login) => `<!-- past-contributor-thanks:v1 login:${lower(login)} -->`;

/** The logins (lower case) that already have a thank-you, from comments of the repository: the bot's, with the marker. */
export function thankedLogins(comments) {
  const out = new Set();
  for (const c of Array.isArray(comments) ? comments : []) {
    if (c?.user?.login !== BOT) continue;
    for (const m of String(c.body ?? '').matchAll(/<!-- past-contributor-thanks:v1 login:([a-z0-9-]+) -->/g)) out.add(m[1]);
  }
  return out;
}

/**
 * The people to thank, from the closed pull requests (as the REST API lists them): one entry per outside person with a
 * merged pull request, { login, number, mergedAt } of their latest merged one. Maintainers (`team`, lower case), bots,
 * people already thanked and people whose latest merged pull request is locked are left out. Oldest latest merge first,
 * so the people who have waited longest come first; ties by number.
 */
export function recipients(pulls, { team, thanked }) {
  const latest = new Map();
  for (const pr of Array.isArray(pulls) ? pulls : []) {
    if (!pr?.merged_at || pr.user?.type !== 'User' || !pr.user.login) continue;
    const key = lower(pr.user.login);
    if (team.includes(key) || thanked.has(key)) continue;
    const seen = latest.get(key);
    if (!seen || Date.parse(pr.merged_at) > Date.parse(seen.merged_at)) latest.set(key, pr);
  }
  return [...latest.values()]
    .filter((pr) => !pr.locked)
    .map((pr) => ({ login: pr.user.login, number: pr.number, mergedAt: pr.merged_at }))
    .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt) || a.number - b.number);
}

const labelNames = (issue) => (issue?.labels ?? []).map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean);

/** The open good first issues anyone can start: not a pull request, unassigned, no skip label. { number, data } in list order. */
export function openGoodFirst(issues) {
  return (Array.isArray(issues) ? issues : [])
    .filter((i) => i && !i.pull_request && i.state === 'open' && !(i.assignees ?? []).length)
    .filter((i) => labelNames(i).includes('good first issue') && !labelNames(i).some((l) => SKIP_LABELS.includes(l)))
    .map((i) => ({ number: i.number, data: i.type?.name === 'Data' }));
}

/** Up to SUGGESTIONS issues for the `index`-th person of a run, rotated so that people do not all get the same ones. */
export function suggestionsFor(pool, index) {
  if (!pool.length) return [];
  const n = Math.min(SUGGESTIONS, pool.length);
  return Array.from({ length: n }, (_, k) => pool[(index * SUGGESTIONS + k) % pool.length]);
}

/** The claim sentence for the issues listed, as CONTRIBUTING.md says: a Data issue is not claimed, the others are, with /take. */
export function claimSentence(picks) {
  const data = picks.filter((p) => p.data).map((p) => `#${p.number}`);
  const other = picks.filter((p) => !p.data).map((p) => `#${p.number}`);
  if (!data.length) return 'Comment `/take` on one to claim it.';
  if (!other.length) return 'Data issues are not claimed: open a pull request, and the first correct one is merged.';
  return `Comment \`/take\` to claim ${other.join(' or ')}; ${data.join(' and ')} ${data.length === 1 ? 'is a data issue' : 'are data issues'}, not claimed: the first correct pull request is merged.`;
}

/**
 * The thank-you comment. `listed`: whether the person is in CONTRIBUTORS.md, at `contributors` (a URL). `list`: the URL of
 * all open good first issues.
 */
export function thanksText({ login, number, listed, contributors, picks, list }) {
  const credit = listed ? `, and you're listed in [CONTRIBUTORS.md](${contributors})` : '';
  const back = picks.length
    ? `We'd love to have you back. These good first issues are open and unassigned:\n\n${picks.map((p) => `- #${p.number}`).join('\n')}\n\n${claimSentence(picks)} Or pick any from the [full list](${list}).`
    : `We'd love to have you back: the [open good first issues](${list}) are a good place to start.`;
  return [
    `Hi @${login}, thank you again for #${number}. Work like yours is what keeps this hub accurate${credit}.`,
    back,
    'If the project is useful to you and you haven\'t already, a ⭐ helps other people find it. We appreciate you.',
  ].join('\n\n') + `\n${marker(login)}`;
}

/** Whether CONTRIBUTORS.md lists `login` (its table rows link https://github.com/<login>). */
export function listedIn(contributorsMd, login) {
  const want = lower(login);
  for (const m of String(contributorsMd).matchAll(/\[@([A-Za-z0-9-]+)\]\(https:\/\/github\.com\/[A-Za-z0-9-]+\)/g)) if (lower(m[1]) === want) return true;
  return false;
}
