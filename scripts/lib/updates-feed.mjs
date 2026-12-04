// updates-feed.mjs — site/feed.xml, the RSS feed of published updates, built from the commit list that build.mjs
// reads from `git log --no-merges`. Pure functions only, shared by build.mjs and the fixture tests in
// updates-feed.test.mjs.
//
// The feed lists the commits that change the dataset or the site. Maintenance commits are left out: the regeneration
// bot's `chore(generated): …`, changelog fragments, tests, CI and other chores, and documentation. A commit's
// conventional-commit type decides it, scoped or not (`docs(changelog): …` and `docs: …` alike). A pull request merged
// by squash keeps its PR title as its subject, so the same rule applies to it. /updates/ still lists every commit.
//
// Item identity: the guid and link of an item are the commit URL with the full commit hash (%H), so an item's id
// never changes for the same commit. An abbreviated hash (%h) grows with the repository and would change the ids.
// A subject's leading `[Tag] ` (e.g. `[Muse] docs: …`) is ignored when reading its conventional-commit type.
import { escapeAttr } from './html.mjs';

export const FEED_ITEMS = 20;

/** The `git log` command build.mjs reads the commit list from: full hash, short date, subject. */
export const UPDATES_GIT_LOG = 'git log --no-merges --date=short --pretty=format:%H%x1f%ad%x1f%s';

/** Conventional-commit types whose commits are maintenance, not a change to the dataset or the site. */
export const MAINTENANCE_TYPES = Object.freeze(['chore', 'docs', 'test', 'ci']);
const MAINTENANCE_RE = new RegExp(`^(?:${MAINTENANCE_TYPES.join('|')})(?:\\([^)]*\\))?!?:`, 'i');

/** Whether a commit subject is a maintenance commit (chore(generated), docs(changelog), test, ci, …). */
export const isMaintenanceSubject = (subject) => MAINTENANCE_RE.test(String(subject ?? '').trim().replace(/^\[[^\]]+\] /, ''));

/** The commits feed.xml lists: the newest `limit` that are not maintenance, in the order given (newest first). */
export const feedCommits = (commits, { limit = FEED_ITEMS } = {}) =>
  (commits || []).filter((c) => c && c.subject && !isMaintenanceSubject(c.subject)).slice(0, limit);

/** RSS 2.0 for feed.xml. `commits` are { hash, date: 'YYYY-MM-DD', subject }, newest first. */
export const updatesRss = (commits, { site, repo, limit = FEED_ITEMS }) => {
  const items = feedCommits(commits, { limit })
    .map((c) => `    <item><title>${escapeAttr(c.subject)}</title><link>${repo}/commit/${c.hash}</link><guid isPermaLink="true">${repo}/commit/${c.hash}</guid><pubDate>${new Date(c.date + 'T00:00:00Z').toUTCString()}</pubDate></item>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>\n` +
    `    <title>Free LLM API Hub — updates</title>\n    <link>${site}/</link>\n    <atom:link href="${site}/feed.xml" rel="self" type="application/rss+xml"/>\n    <description>Changes to the continuously-verified free LLM &amp; AI-model API dataset.</description>\n` +
    `${items}\n</channel></rss>\n`;
};
