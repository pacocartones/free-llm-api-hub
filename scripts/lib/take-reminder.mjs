// take-reminder.mjs — which assignees get a reminder after 7 days without a pull request, as pure functions.
// The runner, scripts/take-reminder.mjs, lists the issues and reads their timelines (.github/workflows/take-reminder.yml).
import { compareEvents, latestAssigned } from './issue-assign.mjs';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const AFTER_MS = 7 * DAY_MS;
export const MAX_COMMENTS = 10;
export const SKIP_LABELS = ['blocked', 'tracker'];
export const BOT = 'github-actions[bot]';

/** 'on' posts, 'shadow' only lists in the job summary, anything else does nothing. */
export function parseMode(value) {
  const mode = String(value ?? '').trim();
  return mode === 'on' || mode === 'shadow' ? mode : 'off';
}

/** The logins listed in MAINTAINERS.md (its table rows: | [@login](https://github.com/login) | role |), lower case. */
export function maintainers(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\|\s*\[@([A-Za-z0-9-]+)\]\(https:\/\/github\.com\/[A-Za-z0-9-]+\)\s*\|/);
    if (m) out.push(m[1].toLowerCase());
  }
  return out;
}

/** The hidden marker of one reminder: one per assignment, by the id of its `assigned` event. */
export const marker = (eventId) => `<!-- take-reminder assigned-event:${Number(eventId)} -->`;

/** The reminder comment: one paragraph, then the marker on its own line. */
export function reminderText(login, eventId) {
  return `@${login} this issue has been assigned to you for a week and we don't see a pull request for it yet. If you're working on it, a draft pull request or a short comment here is enough. If you can't continue, comment \`/release\` and it's free for someone else. Thanks!\n${marker(eventId)}`;
}

const labelNames = (issue) => (issue?.labels ?? []).map((l) => (typeof l === 'string' ? l : l?.name)).filter(Boolean);
const lower = (s) => String(s ?? '').toLowerCase();

/** Whether an issue from the list is worth reading the timeline of: open, not a pull request, no skip label, an assignee who is not a maintainer. */
export function worthReading(issue, team) {
  if (!issue || issue.pull_request || issue.state !== 'open') return false;
  if (labelNames(issue).some((l) => SKIP_LABELS.includes(l))) return false;
  return (issue.assignees ?? []).some((a) => a?.login && !team.includes(lower(a.login)));
}

/** Whether a pull request cross-referenced from the issue answers the assignment of `login` made at `since`. */
function answeringPr(item, login, since) {
  if (item?.event !== 'cross-referenced') return false;
  const pr = item.source?.issue;
  if (!pr?.pull_request || lower(pr.user?.login) !== lower(login)) return false;
  if (pr.state === 'open') return true; // an open one counts whenever it was opened
  const merged = pr.pull_request.merged_at;
  return Boolean(merged) && Date.parse(merged) >= since; // closed without merging: never
}

/**
 * The reminders an issue needs, from its timeline: [{ number, login, event }] (event: the latest `assigned` event of the
 * assignee). One per assignee who is not a maintainer, assigned at least 7 days before `now`, with no pull request of
 * theirs cross-referenced (see answeringPr), no comment of theirs since the assignment and no reminder for that assignment.
 */
export function remindersFor(issue, timeline, { now, team }) {
  if (!worthReading(issue, team)) return [];
  const items = Array.isArray(timeline) ? timeline : [];
  const out = [];
  for (const assignee of issue.assignees ?? []) {
    const login = assignee?.login;
    if (!login || team.includes(lower(login))) continue;
    const event = latestAssigned(items, login);
    if (!event) continue;
    const since = Date.parse(event.created_at);
    if (!(now - since >= AFTER_MS)) continue;
    const mark = marker(event.id);
    if (items.some((i) => i?.event === 'commented' && i.user?.login === BOT && String(i.body ?? '').includes(mark))) continue;
    if (items.some((i) => answeringPr(i, login, since))) continue;
    if (items.some((i) => i?.event === 'commented' && lower(i.user?.login) === lower(login) && Date.parse(i.created_at) > since)) continue;
    out.push({ number: issue.number, login, event });
  }
  return out;
}

/** The reminders of one run: oldest assignment first, at most `cap`. */
export function selectReminders(reminders, cap = MAX_COMMENTS) {
  return [...reminders].sort((a, b) => compareEvents(a.event, b.event) || a.number - b.number).slice(0, cap);
}
