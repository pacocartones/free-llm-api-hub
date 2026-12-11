// issue-assign.mjs — the decisions of the /take and /release bot (.github/workflows/issue-assign.yml), as pure functions.
// The runner, scripts/issue-assign.mjs, reads the event file and makes the GitHub calls; nothing here does I/O.

export const TAKE = '/take';
export const RELEASE = '/release';

// A command alone on its line: at most three spaces before it, spaces or tabs after it, any letter case.
const LONE = /^ {0,3}(\/take|\/release)[ \t]*$/i;
// The opening line of a fenced code block: at most three spaces, then ``` or ~~~ (or longer).
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The command of a comment, '/take', '/release' or null.
 * The first word of the first line wins, as it always has. Otherwise a command alone on a line of its own counts, outside a
 * fenced code block (also one never closed), an HTML comment (also one never closed) and an indented line (four spaces or
 * a tab); a quoted line (it starts with `>`) is not a command, nor is a command inside a sentence. If the rest of the
 * comment holds both commands, there is none. One pass over the lines, each read once: linear in the size of the comment.
 */
export function parseCommand(body) {
  if (typeof body !== 'string' || body === '') return null;
  const lines = body.split('\n');
  const first = lines[0].replace(/\r$/, '').trim().split(/\s+/)[0].toLowerCase();
  if (first === TAKE || first === RELEASE) return first;

  const found = new Set();
  let fence = null; // { char, length } of the open fenced block
  let inHtml = false;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (fence) {
      const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = null;
      continue;
    }
    if (!inHtml) {
      const open = line.match(FENCE_OPEN);
      if (open) { fence = { char: open[1][0], length: open[1].length }; continue; }
    }
    // HTML comments: walk the line once, from marker to marker. A line that holds one is never a command alone.
    let touched = inHtml;
    for (let pos = 0; ;) {
      if (inHtml) {
        const end = line.indexOf('-->', pos);
        if (end < 0) break;
        inHtml = false;
        pos = end + 3;
      } else {
        const start = line.indexOf('<!--', pos);
        if (start < 0) break;
        inHtml = true;
        touched = true;
        pos = start + 4;
      }
    }
    if (touched) continue;
    const lone = line.match(LONE);
    if (lone) found.add(lone[1].toLowerCase());
  }
  return found.size === 1 ? [...found][0] : null;
}

// --- replies: the words of the bot ---------------------------------------------------------------------------------

export const messages = {
  data: (author) => `@${author} no need to claim this one: open a pull request when it's ready. The first correct, sourced PR is merged.`,
  taken: (author, holder) => `@${author} this issue is already assigned to @${holder}. Any other open issue without an assignee is free.`,
  limit: (author, open, max) => `@${author} you already have ${open} open issues assigned, and the limit is ${max} per person. Finish or /release one of them first.`,
  assigned: (author, rules) => `@${author} assigned to you. If you can't continue, comment \`/release\`. An assigned issue with no activity may be offered to someone else after a ping: two weeks, or 7 days during a program such as Social Winter of Code (${rules}).`,
  tracker: (author) => `@${author} trackers aren't claimed: comment here with what you found, or take one of the tasks it links to.`,
  released: (author) => `@${author} released, thanks for saying so. The issue is free again.`,
  alreadyYours: (author) => `@${author} this issue is already assigned to you. If you can't continue, comment \`/release\`.`,
  notYours: (author) => `@${author} this issue isn't assigned to you, so there was nothing to release.`,
};

const names = (list) => (Array.isArray(list) ? list : []).map((x) => (typeof x === 'string' ? x : x?.name ?? x?.login)).filter(Boolean);

/**
 * Whether an issue (as the REST API returns it) is of type Data and labelled `good first issue` or `help wanted`: each
 * asks for one provider at a time, so nobody claims it (CONTRIBUTING.md, Claiming an issue).
 */
export function isUnclaimedData(issue) {
  const labels = names(issue?.labels);
  return issue?.type?.name === 'Data' && (labels.includes('good first issue') || labels.includes('help wanted'));
}

/** Whether the bot acts on this issue at all: open, and not a pull request. */
export function actionable(issue) {
  return Boolean(issue) && issue.state === 'open' && !issue.pull_request;
}

/**
 * What /take does before assigning, from the live issue and the author's open assigned issues (`open`, a count).
 * Every case but `assign` is a reply, so the author always hears back: a tracker, an unclaimed Data issue, an issue
 * the author already holds, one someone else holds, or an author at the limit.
 * Returns { action: 'reply', body } | { action: 'assign' }.
 */
export function decideTake({ author, issue, open, max }) {
  // A tracker is commented on, not claimed (CONTRIBUTING.md); a holder assigned by hand can still /release it.
  // It comes first: the monthly trackers are of type Data and labelled `help wanted`.
  if (names(issue.labels).includes('tracker')) return { action: 'reply', body: messages.tracker(author) };
  if (isUnclaimedData(issue)) return { action: 'reply', body: messages.data(author) };
  const assignees = names(issue.assignees);
  if (assignees.includes(author)) return { action: 'reply', body: messages.alreadyYours(author) };
  if (assignees.length > 0) return { action: 'reply', body: messages.taken(author, assignees[0]) };
  if (open >= max) return { action: 'reply', body: messages.limit(author, open, max) };
  return { action: 'assign' };
}

/**
 * What /release does: unassign the author if the issue is theirs, else reply that there was nothing to release.
 * Returns { action: 'unassign', body } | { action: 'reply', body }.
 */
export function decideRelease({ author, issue }) {
  return names(issue.assignees).includes(author)
    ? { action: 'unassign', body: messages.released(author) }
    : { action: 'reply', body: messages.notYours(author) };
}

/** The latest `assigned` event of `login` in a list of issue events (or timeline items), or null. */
export function latestAssigned(events, login) {
  let best = null;
  for (const e of Array.isArray(events) ? events : []) {
    if (e?.event !== 'assigned' || e.assignee?.login !== login || typeof e.created_at !== 'string') continue;
    if (!best || compareEvents(e, best) > 0) best = e;
  }
  return best;
}

/** Orders two events by their time, then by their numeric id (GitHub's ids grow with time). */
export function compareEvents(a, b) {
  const t = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (t) return t;
  return Number(a.id) - Number(b.id);
}

/**
 * After assigning, which issues a person keeps: the first `max` of `issues` ([{ number, event }], event their latest
 * `assigned` event) by the time of that event, ties by its numeric id, then by issue number. The issue number alone is
 * not enough: with three assignments in the same second, an early recount sees two and keeps its own, and a lower
 * number assigned later would sort before it.
 */
export function keptIssues(issues, max) {
  return [...issues]
    .sort((a, b) => compareEvents(a.event, b.event) || a.number - b.number)
    .slice(0, max)
    .map((i) => i.number);
}

/**
 * The events still missing for a recount: an issue with no `assigned` event of the person, and the issue of this run if
 * its event is older than the comment that started the run (the API may still return the assignment before a /release).
 */
export function missingEvents(issues, { own, since }) {
  const floor = Date.parse(since);
  return issues.filter((i) => !i.event || (i.number === own && Number.isFinite(floor) && Date.parse(i.event.created_at) < floor)).map((i) => i.number);
}
