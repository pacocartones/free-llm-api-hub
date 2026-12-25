// release-pr.mjs — the pure logic of a dataset release pull request (scripts/release-pr.mjs), the draft-release job of
// .github/workflows/tag-release.yml and scripts/release-publish.sh share the markers defined here.
//
// Nothing in this file runs a process, reads the network or the clock: the CLI passes in what it read (git output,
// GitHub answers, today's date), so every rule is unit-tested in scripts/release-pr.test.mjs. The preconditions are
// the one exception that takes runners, and those are injected as plain functions (`git(args)`, `gh(args)`), never a
// fake `gh` on PATH.
//
// The rules themselves are in RELEASING.md (rules 2, 5, 6, 9 and "What a release looks like"); the steps are P1–P8 of
// docs/releases/v2.15.0-checklist.md.
import { BREAKING_PREFIX, SECTIONS, fragmentErrors, issueOnlyEntries, uncitedEntries } from './changelog-fragments.mjs';
import { DEFAULT_EXCLUDE, isBotLogin, knownPrAuthors, newThisCycle } from './contributors.mjs';

export const REASONS = ['a', 'b', 'c'];
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ORIGIN_TAGS = 'refs/remotes/origin/tags/';
export const ORIGIN_MAIN = 'refs/remotes/origin/main';
/** The fetch of docs/release-preparation.md and the checklist: main and a pruned copy of origin's tags. */
export const FETCH_ARGS = ['fetch', '--no-tags', '--prune', 'origin',
  '+refs/heads/main:refs/remotes/origin/main', '+refs/tags/*:refs/remotes/origin/tags/*'];
/** GitHub's limit for a release body is 125000 characters; keep a margin. */
export const MAX_NOTES = 120000;
export const TRAIN_PREFIX = 'ci/merge-train-';
/** The four values the `snapshot`/`draft` jobs fill at the tag, each exactly once in `### Verify`. */
export const PLACEHOLDERS = ['commit', 'toolingCommit', 'nodeVersion', 'providersSha256'];
export const END_OF_NOTES = '<!-- end of release notes -->';
export const SNAPSHOT_FILES = ['SHA256SUMS', 'providers.canonical.json', 'providers.csv', 'providers.json', 'schema.json', 'snapshot.json'];
const REPO_URL = 'https://github.com/pacocartones/free-llm-api-hub';

export const semverParts = (v) => SEMVER_RE.exec(v || '')?.slice(1).map(Number) ?? null;
export function compareVersions(a, b) {
  const x = semverParts(a); const y = semverParts(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
/** 'major', 'minor' or 'patch': what `to` is compared with `from` (RELEASING.md rule 1). */
export function bumpKind(from, to) {
  const x = semverParts(from); const y = semverParts(to);
  if (y[0] !== x[0]) return 'major';
  return y[1] !== x[1] ? 'minor' : 'patch';
}
/** chore/release-2-15-1: the branch name of the release pull request (the commit-policy branch rule allows it). */
export const releaseBranch = (version) => `chore/release-${version.replace(/\./g, '-')}`;
/** The title of the release pull request: the subject of the release commit, which the commit policy accepts. */
export const releasePrTitle = (version) => `chore(release): v${version}`;

const USAGE = 'Usage: npm run release:pr -- X.Y.Z --reason <a|b|c> --ok-file <file> --title-file <file> --summary-file <file> [--date YYYY-MM-DD] [--dry-run [--keep-going]]';

/** The command line of scripts/release-pr.mjs. Throws with the usage line on anything unexpected. */
export function parseArgs(argv) {
  const out = { dryRun: false, keepGoing: false, date: null };
  const value = { '--reason': 'reason', '--ok-file': 'okFile', '--title-file': 'titleFile', '--summary-file': 'summaryFile', '--date': 'date' };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--keep-going') out.keepGoing = true;
    else if (value[a]) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value. ${USAGE}`);
      out[value[a]] = v; i += 1;
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}. ${USAGE}`);
    else rest.push(a);
  }
  if (rest.length !== 1 || !SEMVER_RE.test(rest[0])) throw new Error(USAGE);
  out.version = rest[0];
  if (!REASONS.includes(out.reason)) throw new Error(`--reason must be a, b or c (RELEASING.md rule 9). ${USAGE}`);
  for (const k of ['okFile', 'titleFile', 'summaryFile']) if (!out[k]) throw new Error(USAGE);
  if (out.date !== null && !DATE_RE.test(out.date)) throw new Error('--date must be YYYY-MM-DD');
  if (out.keepGoing && !out.dryRun) throw new Error('--keep-going is only for --dry-run: a real run stops at the first STOP');
  return out;
}

const lf = (text) => String(text ?? '').replace(/\r\n?/g, '\n');

/** The reasons an OK names, written as "(a)", "(b)" or "(c)" as RELEASING.md rule 9 lists them. */
export const okReasons = (text) => [...new Set([...lf(text).matchAll(/\(([abc])\)/g)].map((m) => m[1]))].sort();

/** The owner's OK: non-empty, and it names exactly the rule-9 reason given with --reason. */
export function checkOk(text, reason) {
  const body = lf(text).trim();
  if (!body) return { ok: false, detail: 'the OK file is empty' };
  const named = okReasons(body);
  if (!named.length) return { ok: false, detail: `the OK names no rule-9 reason; it must say (${reason})` };
  if (named.length > 1) return { ok: false, detail: `the OK names several rule-9 reasons (${named.map((r) => `(${r})`).join(', ')}); it must name one` };
  if (named[0] !== reason) return { ok: false, detail: `the OK names (${named[0]}) but --reason is (${reason})` };
  return { ok: true, detail: `names rule 9 (${reason}), ${body.split('\n').length} line(s)` };
}

/** The release title: one line, `vX.Y.Z — <one line>` (RELEASING.md, "What a release looks like"). */
export function checkTitle(text, version) {
  const title = lf(text).replace(/\n+$/, '');
  if (title.includes('\n')) return { ok: false, detail: 'the title must be one line' };
  const prefix = `v${version} — `;
  if (!title.startsWith(prefix) || !title.slice(prefix.length).trim()) return { ok: false, detail: `the title must read "${prefix}<one line>"` };
  if (title !== title.trim()) return { ok: false, detail: 'the title has leading or trailing spaces' };
  const ai = attributionProblems(title);
  if (ai.length) return { ok: false, detail: `the title has AI attribution (rule 6): ${ai.join(', ')}` };
  return { ok: true, detail: title, title };
}

/** The summary paragraph: one paragraph, no heading, no list. */
export function checkSummary(text) {
  const summary = lf(text).trim();
  if (!summary) return { ok: false, detail: 'the summary file is empty' };
  if (/\n\s*\n/.test(summary)) return { ok: false, detail: 'the summary must be one paragraph (no blank line)' };
  if (/^(#|- |\* |\d+\. )/m.test(summary)) return { ok: false, detail: 'the summary is a paragraph, not a heading or a list' };
  return { ok: true, detail: `${summary.split(/\s+/).length} words`, summary };
}

const DAY_MS = 86400000;
/** Whole UTC days from `a` to `b` (YYYY-MM-DD). */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/**
 * RELEASING.md rule 9, the part a date can decide. `releases` are the previous official tags with the release date
 * each carries (`generated` in data/providers.json at the tag, the date `check-release-stamp` and `release:prepare`
 * compare), counted in whole UTC days:
 * - never before the previous release;
 * - never two releases on the same day, except under (a);
 * - at most one minor (or major) release a week: 7 days from the previous one that was not a patch;
 * - (c) needs at least 30 days since the last release.
 */
export function rule9({ version, date, reason, releases }) {
  const previous = [...releases].filter((r) => compareVersions(r.version, version) < 0)
    .sort((x, y) => compareVersions(y.version, x.version));
  const last = previous[0];
  if (!last) return { ok: true, detail: `no previous release; ${date} (${reason})` };
  const days = daysBetween(last.date, date);
  const since = `${days} day(s) after v${last.version} (${last.date})`;
  if (days < 0) return { ok: false, detail: `${date} is before the previous release v${last.version} (${last.date})` };
  if (days === 0 && reason !== 'a') return { ok: false, detail: `${date} is the day of v${last.version}: a second release the same day needs reason (a)` };
  const kind = bumpKind(last.version, version);
  if (kind !== 'patch') {
    const lastMinor = previous.find((r) => semverParts(r.version)[2] === 0);
    if (lastMinor) {
      const d = daysBetween(lastMinor.date, date);
      if (d < 7) return { ok: false, detail: `a ${kind} release ${d} day(s) after the previous minor or major release v${lastMinor.version} (${lastMinor.date}): at most one minor release a week` };
    }
  }
  if (reason === 'c' && days < 30) return { ok: false, detail: `reason (c) needs 30 days since the last release; ${since}` };
  return { ok: true, detail: `${date}: ${since}, ${kind} release, reason (${reason})` };
}

/**
 * The commit whose checks say whether main is green: the newest first-parent commit that is not the regeneration
 * bot's own commit. A merge made by the merge queue is authored by the App but is a pull-request merge, so it counts.
 * `log` lines: "<sha>\x1f<author name>\x1f<subject>".
 */
export function latestNonBotCommit(log) {
  for (const line of lf(log).split('\n').filter(Boolean)) {
    const [sha, author, subject = ''] = line.split('\x1f');
    const bot = /\[bot\]$/.test(author) && !/^Merge pull request #\d+/.test(subject);
    if (!bot) return { sha, author, subject };
  }
  return null;
}

const GREEN = new Set(['success', 'neutral', 'skipped']);
/**
 * Whether the checks of one commit are green, with no count hard-coded: every check name must have finished, and a
 * name is green when one of its runs succeeded (a re-run, or a run a concurrency group cancelled next to one that
 * finished) or all of them were skipped or neutral. `status` is the combined commit status; with no status it is ignored.
 */
export function checksGreen(checkRuns, status = null) {
  const byName = new Map();
  for (const r of checkRuns) {
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name).push(r);
  }
  const pending = []; const failed = [];
  for (const [name, runs] of byName) {
    if (runs.some((r) => r.status !== 'completed')) { pending.push(name); continue; }
    if (runs.some((r) => r.conclusion === 'success')) continue;
    if (runs.every((r) => GREEN.has(r.conclusion))) continue;
    failed.push(`${name} (${[...new Set(runs.map((r) => r.conclusion))].join('/')})`);
  }
  if (status && status.total_count > 0 && status.state !== 'success') {
    (status.state === 'pending' ? pending : failed).push(`commit status ${status.state}`);
  }
  if (!byName.size) return { ok: false, detail: 'no check ran on this commit yet', pending, failed };
  if (failed.length) return { ok: false, detail: `failed: ${failed.join(', ')}`, pending, failed };
  if (pending.length) return { ok: false, detail: `still running: ${pending.join(', ')}`, pending, failed };
  return { ok: true, detail: `${byName.size} check(s) green${status?.total_count ? `, status ${status.state}` : ''}`, pending, failed };
}

/**
 * The merge queue is idle: no train branch, and no open pull request approved for it. Native auto-merge is the
 * queue's only approval (docs/maintenance/merge-train.md); the retired merge-train label no longer counts.
 */
export function queueState({ trainBranches, pulls }) {
  const approved = pulls.filter((p) => p.auto_merge);
  const problems = [];
  if (trainBranches.length) problems.push(`train branch(es) ${trainBranches.join(', ')}`);
  if (approved.length) problems.push(`approved pull request(s) ${approved.map((p) => `#${p.number} (auto-merge)`).join(', ')}`);
  if (problems.length) return { ok: false, detail: `the merge queue is not idle: ${problems.join('; ')}. Hold it (disable auto-merge) until the tag exists` };
  return { ok: true, detail: `no train branch; none of ${pulls.length} open pull request(s) is approved for the queue` };
}

// --- the CHANGELOG section ---------------------------------------------------------------------------------------

const escapeRegExp = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
function headingRe(version) {
  if (!SEMVER_RE.test(version)) throw new Error(`not a version: ${version}`);
  return new RegExp(`^## \\[${escapeRegExp(version)}\\] — (\\d{4}-\\d{2}-\\d{2})[ \\t]*$`, 'm');
}

/** The section of `version` in CHANGELOG.md: { start, end, heading, date, body } (body without its heading). */
export function changelogSection(changelog, version) {
  const text = lf(changelog);
  const m = headingRe(version).exec(text);
  if (!m) throw new Error(`CHANGELOG.md has no "## [${version}] — <date>" heading`);
  const bodyStart = m.index + m[0].length + 1;
  const next = text.indexOf('\n## [', bodyStart - 1);
  const end = next < 0 ? text.length : next + 1;
  return { start: m.index, bodyStart, end, heading: m[0], date: m[1], body: text.slice(bodyStart, end) };
}

/** CHANGELOG.md with `transform(body)` applied to the section of `version` only. */
export function editSection(changelog, version, transform) {
  const text = lf(changelog);
  const s = changelogSection(text, version);
  const body = transform(s.body.trim());
  return text.slice(0, s.bodyStart) + `\n${body}\n\n` + text.slice(s.end);
}

/** The summary paragraph as the first paragraph of the section (after anything already there it stays first). */
export const insertSummary = (changelog, version, summary) =>
  editSection(changelog, version, (body) => [lf(summary).trim(), body].filter(Boolean).join('\n\n'));

/**
 * The retired marker `agent-assisted`: "(agent-assisted, #N)" becomes "(#N)" (and "(agent-assisted; …" becomes "(…"),
 * " (agent-assisted)" disappears. Any other use is left for sectionProblems to stop on.
 */
export function removeAgentAssisted(text) {
  let count = 0;
  const out = lf(text)
    .replace(/\(agent-assisted[,;] +/g, () => { count += 1; return '('; })
    .replace(/ ?\(agent-assisted\)/g, () => { count += 1; return ''; });
  return { text: out, count };
}

/** Text outside fenced blocks and inline code spans, where a placeholder or an HTML comment would be literal text. */
export function proseOnly(text) {
  return lf(text).replace(/^```[\s\S]*?^```[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '``');
}

// AI attribution (rule 6). "generated by|with" alone also matches ordinary prose ("generated by the build"), so it
// counts only before the name of an assistant; a co-author trailer and an "Attribution" heading always count.
const AI_NAMES = 'claude|chatgpt|openai|gpt-?\\d|copilot|gemini|codex|cursor|an? (?:ai|llm|language model)\\b|ai\\b|llm\\b';
const ATTRIBUTION = [
  [new RegExp(`generated (?:by|with) \\[?(?:${AI_NAMES})`, 'i'), 'a "generated by/with" AI line'],
  [/co-authored-by/i, 'a Co-authored-by line'],
  [/^#+ *attribution\b/im, 'an Attribution heading'],
  [/^#+ *ai assistance\b/im, 'an AI assistance heading'],
];
export const attributionProblems = (text) => ATTRIBUTION.filter(([re]) => re.test(text)).map(([, what]) => what);

/**
 * What may not reach the notes: AI attribution, the retired `agent-assisted` marker, template placeholders
 * (`vX.Y.Z`, `<…>`, `[RECOUNT]`, any `{{…}}` but the four of ### Verify when `allow` lists them), HTML comments,
 * `#`/`##` headings, and more than MAX_NOTES characters.
 */
export function notesProblems(text, { allowPlaceholders = false } = {}) {
  const notes = lf(text);
  const prose = proseOnly(notes);
  const out = attributionProblems(notes).map((p) => `AI attribution (rule 6): ${p}`);
  if (/agent-assisted/i.test(notes)) out.push('the retired marker "agent-assisted" is still there');
  if (/\bvX\.Y\.Z\b/.test(prose)) out.push('a "vX.Y.Z" placeholder');
  if (/\[RECOUNT\]/.test(notes)) out.push('a "[RECOUNT]" placeholder');
  const angle = prose.match(/<…>|<[^<>\n!]*(?:\s|…|\.\.\.)[^<>\n]*>/g);
  if (angle) out.push(`a "<…>" placeholder: ${[...new Set(angle)].slice(0, 3).join(', ')}`);
  if (/<!--/.test(notes)) out.push('an HTML comment');
  const braces = [...notes.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]);
  const allowed = allowPlaceholders ? PLACEHOLDERS : [];
  const unknown = braces.filter((b) => !allowed.includes(b));
  if (unknown.length || (!allowPlaceholders && /\{\{/.test(notes))) out.push(`an unfilled placeholder: ${[...new Set(unknown.length ? unknown : ['{{'])].map((b) => (b === '{{' ? b : `{{${b}}}`)).join(', ')}`);
  if (/^#{1,2} /m.test(prose)) out.push('a "#" or "##" heading (the notes use "###")');
  if (notes.length > MAX_NOTES) out.push(`${notes.length} characters, more than ${MAX_NOTES}`);
  return out;
}

/**
 * Why the section of a release cannot be published as it is: an entry with no pull request number (rule 5, the
 * check `release:prepare` runs on fragments, `uncitedEntries`), an entry that cites only issue numbers when the
 * merged pull requests are known (`issueOnlyEntries`, a warning in `release:prepare`), loose text between entries
 * (`fragmentErrors`, #1192), and everything notesProblems refuses.
 */
export function sectionProblems(body, { prs = null } = {}) {
  const text = lf(body).trim();
  const firstHeading = text.search(/^### /m);
  const sections = firstHeading < 0 ? '' : text.slice(firstHeading);
  const out = [];
  if (firstHeading < 0) out.push('the section has no "### " heading and no entry');
  out.push(...uncitedEntries('CHANGELOG.md', sections).map((e) => `no pull request number (rule 5): ${e}`));
  out.push(...issueOnlyEntries('CHANGELOG.md', sections, prs).map((e) => `cites no merged pull request, only issue numbers (rule 5): ${e}`));
  if (sections) out.push(...fragmentErrors('changelog-section.md', sections).map((e) => e.replace('changes/unreleased/changelog-section.md', 'CHANGELOG.md section')));
  out.push(...notesProblems(text));
  return out;
}

// --- the notes ---------------------------------------------------------------------------------------------------

/** Split a section body into its summary (text before the first ### heading) and its ### sections, in order. */
export function splitSection(body) {
  const text = lf(body).trim();
  const parts = text.split(/^(?=### )/m);
  const summary = parts[0].startsWith('### ') ? '' : parts.shift().trim();
  const sections = parts.map((p) => {
    const nl = p.indexOf('\n');
    return { heading: p.slice(4, nl < 0 ? undefined : nl).trim(), body: nl < 0 ? '' : p.slice(nl + 1).trim() };
  });
  return { summary, sections };
}

/** The handles an entry thanks ("Thanks @a.", "Thanks alvaro (@b) and @c."), in order of appearance. */
export function thankedHandles(text) {
  const out = [];
  for (const m of lf(text).matchAll(/\bThank(?:s| you)\b([^.\n]*(?:\n {2,}[^.\n]*)*)/g)) {
    for (const h of m[1].matchAll(/@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/g)) if (!out.includes(h[1])) out.push(h[1]);
  }
  return out;
}

/** The `### Verify` section with its four placeholders; the `draft` job fills them from snapshot.json and SHA256SUMS. */
export function verifySection(version) {
  const tag = `v${version}`;
  const ref = `refs/remotes/origin/tags/${tag}`;
  return [
    '### Verify', '',
    'Data commit: `{{commit}}`.',
    'Tooling commit: `{{toolingCommit}}`; Node: `{{nodeVersion}}`.',
    'Canonical JSON SHA-256: `{{providersSha256}}`.', '',
    'The JSON, scalar CSV, schema and manifest are pinned snapshot assets. Verify all',
    'asset bytes and the official tag (never an arbitrary local tag):', '',
    '```bash',
    'sha256sum -c SHA256SUMS',
    `git fetch --no-tags origin "refs/tags/${tag}:${ref}"`,
    `git rev-parse '${ref}^{commit}' # must equal the data commit above`,
    `git show ${ref}:data/providers.json | sha256sum`,
    '```', '',
    'After that fetch, in a separate clean full checkout:', '',
    '```bash',
    `git switch --detach ${ref}`,
    'npm ci --ignore-scripts',
    'npm run check -- --strict && npm test',
    '```', '',
    `See [release preparation](${REPO_URL}/blob/main/docs/release-preparation.md) for reproduction from`,
    'the recorded tooling commit and Node version. Keep the data commit and tooling',
    'commit distinct; neither checksums nor a tag replace CI and owner approval.',
  ].join('\n');
}

/** Whether an entry of the "### Changed" section of a section body starts with "**BREAKING:** ". */
export function hasBreaking(body) {
  const changed = splitSection(body).sections.find((s) => s.heading === 'Changed');
  return Boolean(changed) && lf(changed.body).split('\n').some((l) => l.startsWith(`- ${BREAKING_PREFIX}`));
}

/**
 * The release notes, as RELEASING.md "What a release looks like" says: the section of CHANGELOG.md as it is (the
 * summary paragraph, which carries "No breaking changes." and the credits, then the groups), then "### Verify". It adds
 * nothing of its own before "### Verify"; it refuses a section with no summary, an unknown group, a major version
 * with no "**BREAKING:** " entry of "### Changed", or such an entry in a version that is not major.
 */
export function buildNotes({ version, from, body }) {
  const { summary, sections } = splitSection(body);
  if (!summary) throw new Error('the section has no summary paragraph');
  const major = bumpKind(from, version) === 'major';
  const breaking = hasBreaking(body);
  if (major && !breaking) throw new Error(`${from} → ${version} is a major version: the section needs a "### Changed" entry starting with "${BREAKING_PREFIX}" with the migration guide`);
  if (!major && breaking) throw new Error(`${from} → ${version} is not a major version but an entry of "### Changed" starts with "${BREAKING_PREFIX}"`);
  const known = new Set(SECTIONS);
  const unknown = sections.filter((s) => !known.has(s.heading));
  if (unknown.length) throw new Error(`unknown section(s) in the changelog section: ${unknown.map((s) => s.heading).join(', ')}`);
  return { notes: `${lf(body).trim()}\n\n${verifySection(version)}\n` };
}

// --- the credits of the summary paragraph -------------------------------------------------------------------------

export const NO_BREAKING = 'No breaking changes.';

const joinAnd = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/**
 * The credit sentences of a release: "First-time contributors: @a (#1, #2) and @b (#3). Returning contributors: @c (#4)."
 *   contributors  data/contributors.json's list (maintainers and bots are already left out there)
 *   cyclePrs      the pull requests merged since the previous release (prNumbersFromSubjects of changelog-fragments.mjs)
 *   body          the version's CHANGELOG section: a handle an entry thanks is credited with the pull requests the
 *                 entry cites, also when data/contributors.json does not know it
 *   thankedBefore the handles that earlier sections of the changelog thank
 * First-time means every pull request of theirs is in `cyclePrs` (newThisCycle), whatever the dates say. For a handle the
 * file does not know, only the pull requests its entries cite can be checked, so one in `thankedBefore` is returning.
 * Limit: when an entry cites pull requests of this cycle and of an earlier one, only those of this cycle are credited, so
 * the earlier one does not make an unknown handle returning.
 * Each sentence is sorted by first contribution, then handle, and left out when empty; '' when nobody is credited.
 */
export function creditSentences({ contributors, cyclePrs, body = '', thankedBefore = [], exclude = DEFAULT_EXCLUDE }) {
  const key = (login) => String(login).toLowerCase();
  const excluded = new Set(exclude.map(key));
  const known = new Map((contributors || []).map((c) => [key(c.login), c]));
  const isNew = new Set(newThisCycle(contributors || [], cyclePrs).map((c) => key(c.login)));
  const before = new Set([...thankedBefore].map(key));
  const people = new Map();
  const credit = (login, prs) => {
    const k = key(login);
    if (isBotLogin(login) || excluded.has(k)) return;
    const c = known.get(k);
    const p = people.get(k) || { login: c ? c.login : login, first: c ? c.first : null, prs: new Set() };
    for (const n of prs) p.prs.add(n);
    people.set(k, p);
  };
  for (const c of contributors || []) {
    const prs = (c.prs || []).filter((n) => cyclePrs.has(n));
    if (prs.length) credit(c.login, prs);
  }
  for (const entry of lf(body).split(/\n(?=- )/).filter((e) => e.startsWith('- '))) {
    const handles = thankedHandles(entry);
    if (!handles.length) continue;
    const cited = [...new Set([...entry.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))];
    const merged = cited.filter((n) => cyclePrs.has(n));
    for (const h of handles) credit(h, merged.length ? merged : cited);
  }
  const order = (a, b) => (a.first === b.first ? 0 : a.first === null ? 1 : b.first === null ? -1 : a.first < b.first ? -1 : 1)
    || (key(a.login) < key(b.login) ? -1 : key(a.login) > key(b.login) ? 1 : 0);
  const show = (p) => {
    const prs = [...p.prs].sort((a, b) => a - b);
    return prs.length ? `@${p.login} (${prs.map((n) => `#${n}`).join(', ')})` : `@${p.login}`;
  };
  const all = [...people.values()].sort(order);
  const firstTime = all.filter((p) => (known.has(key(p.login)) ? isNew.has(key(p.login))
    : !before.has(key(p.login)) && [...p.prs].every((n) => cyclePrs.has(n))));
  const returning = all.filter((p) => !firstTime.includes(p));
  return [
    firstTime.length ? `First-time contributors: ${joinAnd(firstTime.map(show))}.` : '',
    returning.length ? `Returning contributors: ${joinAnd(returning.map(show))}.` : '',
  ].filter(Boolean).join(' ');
}

/** The optional star line the release notes add after the credits: one sentence, no condition. */
export const STAR_LINE = 'Thank you all. If the project is useful to you, a ⭐ on the repository helps other people find it.';

/** The credits followed by STAR_LINE, or '' when nobody is credited (then the notes ask for nothing). */
export const creditsWithStar = (credits) => (credits ? `${credits} ${STAR_LINE}` : '');

/** The credits `release:pr` writes: `thankedBefore` comes from CHANGELOG.md on origin/main, which has only the earlier releases. */
export const releaseCredits = ({ git, contributors, cyclePrs, body }) => creditsWithStar(creditSentences({
  contributors, cyclePrs, body, thankedBefore: thankedHandles(git(['show', `${ORIGIN_MAIN}:CHANGELOG.md`])),
}));

/**
 * The fragment entries that cite a pull request by an outside contributor and do not thank its author (RELEASING.md
 * rule 5), as "<file>: <first words>… (#N by @author)", one per pull request. The authors come from
 * data/contributors.json's list (maintainers and bots are already left out there; `exclude` and the bot check are kept
 * for a list that has them), through knownPrAuthors: a pull request listed for two people has no known author.
 * A warning for the release pull request, never a STOP.
 */
export function missingThanks(fragments, contributors, { exclude = DEFAULT_EXCLUDE } = {}) {
  const key = (login) => String(login).toLowerCase();
  const excluded = new Set(exclude.map(key));
  const authors = knownPrAuthors({ contributors });
  return fragments.flatMap(({ name, text }) => lf(text).split(/\n(?=- )/).filter((e) => e.startsWith('- ')).flatMap((entry) => {
    const thanked = new Set(thankedHandles(entry).map(key));
    const cited = [...new Set([...entry.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))];
    return cited.filter((n) => {
      const author = authors.get(n);
      return author && !isBotLogin(author) && !excluded.has(key(author)) && !thanked.has(key(author));
    }).map((n) => `${name}: ${entry.slice(2).trim().split(/\s+/).slice(0, 8).join(' ')}… (#${n} by @${authors.get(n)})`);
  }));
}

/** The warning release:pr prints for missingThanks, in the format of release:prepare's warnings; '' when none. */
export const missingThanksWarning = (list) => (list.length
  ? `release:pr: warning: ${list.length} changelog entr${list.length > 1 ? 'ies cite pull requests' : 'y cites a pull request'} by an outside contributor without "Thanks @<author>" (RELEASING.md rule 5); add it in a normal pull request:\n${list.map((e) => `  - ${e}`).join('\n')}`
  : '');

/**
 * The checklist step of `npm run contributors` from its runs ({ status, out }): `gh`, the run with --gh, and `plain`,
 * the run without it when that one failed. The body of the pull request is public, so no output of either run goes
 * into `detail` (gh's error, local paths, git messages from the publisher's machine); it is in `log`, for the terminal
 * of whoever runs the release.
 */
export function contributorsStep({ gh, plain = null }) {
  const run = gh.status === 0 ? gh : plain;
  const people = /wrote data\/contributors\.json and CONTRIBUTORS\.md: (\d+) people/.exec(run.out);
  const mode = gh.status === 0 ? 'with --gh' : 'without --gh (GitHub data unavailable)';
  const indent = (out) => lf(out).trimEnd().split('\n').map((l) => `    ${l}`).join('\n');
  const log = [];
  if (gh.status !== 0) log.push(`  npm run contributors -- --gh failed, so it ran without --gh. Its output:\n${indent(gh.out)}`);
  if (run.status !== 0) log.push(`  npm run contributors failed. Its output:\n${indent(run.out)}`);
  return {
    ok: run.status === 0,
    detail: run.status === 0 ? `${mode}; ${people ? `${people[1]} people` : 'written'}` : 'failed; see the terminal',
    log: log.join('\n'),
  };
}

/**
 * The summary paragraph a release writes: the maintainer's summary, the credits, then "No breaking changes." once and
 * last, wherever the maintainer wrote it in the summary, or when no entry is breaking.
 */
export function summaryWithCredits({ summary, credits = '', breaking = false }) {
  const parts = lf(summary).trim().split(NO_BREAKING);
  const text = parts.map((p) => p.trim()).filter(Boolean).join(' ');
  return [text, credits, parts.length > 1 || !breaking ? NO_BREAKING : ''].filter(Boolean).join(' ');
}

/**
 * The notes with the four placeholders filled. Throws if a value is malformed, a placeholder is missing or appears
 * twice, or any `{{` remains.
 */
export function fillPlaceholders(notes, values) {
  const valid = {
    commit: /^[0-9a-f]{40}$/, toolingCommit: /^[0-9a-f]{40}$/, nodeVersion: /^\d+\.\d+\.\d+$/, providersSha256: /^[0-9a-f]{64}$/,
  };
  let out = lf(notes);
  for (const name of PLACEHOLDERS) {
    if (!valid[name].test(values[name] ?? '')) throw new Error(`${name}: "${values[name]}" is not a valid value`);
    const n = out.split(`{{${name}}}`).length - 1;
    if (n !== 1) throw new Error(`{{${name}}} appears ${n} time(s) in the notes; expected once`);
    out = out.replace(`{{${name}}}`, values[name]);
  }
  if (out.includes('{{')) throw new Error('an unknown {{…}} placeholder remains in the notes');
  return out;
}

// --- the pull request body ---------------------------------------------------------------------------------------

/** The markers the `draft` job and scripts/release-publish.sh parse, each a whole line, each exactly once. */
export const markers = (version) => ({
  reason: /^Release reason: \(([abc])\)$/,
  title: /^Release title: (.+)$/,
  notes: `## Release notes (v${version})`,
  end: END_OF_NOTES,
});

const quote = (text) => lf(text).trim().split('\n').map((l) => (l.trim() ? `> ${l}` : '>')).join('\n');

/** The body of the release pull request, in the order the task and RELEASING.md *Release with the scripts* give. */
export function prBody({ version, reason, ok, title, checklist, notes }) {
  const tag = `v${version}`;
  return [
    `Release reason: (${reason})`, '',
    quote(ok), '',
    `Release title: ${title}`, '',
    '## Checklist', '',
    ...checklist.map((c) => `- ${c.ok === false ? 'STOP' : c.ok === null ? 'NOTE' : 'OK'} ${c.label}: ${c.detail}`), '',
    `## Release notes (${tag})`, '',
    lf(notes).trim(), '',
    END_OF_NOTES, '',
    '## After merge', '',
    `1. \`Tag release\` creates the annotated tag \`${tag}\` on the merge commit (rule 2).`,
    `2. In the same run, \`snapshot\` builds the six snapshot assets at the tag and \`draft\` creates a **draft** release on \`${tag}\` with the title and notes above, the \`### Verify\` values filled. A draft is not public.`,
    `3. The maintainer runs \`scripts/release-publish.sh ${tag} check\`, then \`scripts/release-publish.sh ${tag} publish\`, then \`scripts/release-publish.sh ${tag} reread\` (RELEASING.md, *Release with the scripts*).`,
    '',
    `The merge queue stays held until the tag \`${tag}\` exists: anything merged before it would change the derived files or miss the release.`,
    '',
  ].join('\n');
}

const lines = (text) => lf(text).split('\n');
function only(found, what) {
  if (found.length === 0) throw new Error(`missing marker: ${what}`);
  if (found.length > 1) throw new Error(`marker appears ${found.length} times: ${what}`);
  return found[0];
}

/**
 * Parse a release pull request body: { reason, ok, title, notes }. Throws when a marker is missing or appears twice,
 * when the OK is empty, or when the notes are empty. The same rules as the `draft` job and release-publish.sh.
 */
export function parsePrBody(body, version) {
  const m = markers(version);
  const ls = lines(body);
  const reasonAt = only(ls.flatMap((l, i) => (m.reason.test(l) ? [i] : [])), 'Release reason: (a|b|c)');
  const reason = m.reason.exec(ls[reasonAt])[1];
  const ok = [];
  let i = reasonAt + 1;
  while (i < ls.length && !ls[i].trim()) i += 1;
  for (; i < ls.length && ls[i].startsWith('>'); i += 1) ok.push(ls[i].replace(/^> ?/, ''));
  const okText = ok.join('\n').trim();
  if (!okText) throw new Error('the quoted OK under "Release reason:" is empty');
  const titleAt = only(ls.flatMap((l, j) => (m.title.test(l) ? [j] : [])), 'Release title:');
  const title = m.title.exec(ls[titleAt])[1];
  const start = only(ls.flatMap((l, j) => (l === m.notes ? [j] : [])), m.notes);
  const end = only(ls.flatMap((l, j) => (l === m.end ? [j] : [])), m.end);
  if (end < start) throw new Error(`"${m.end}" comes before "${m.notes}"`);
  const notes = ls.slice(start + 1, end).join('\n').trim();
  if (!notes) throw new Error('the release notes are empty');
  return { reason, ok: okText, title, notes: `${notes}\n` };
}

/** The notes before `### Verify` and the `### Verify` section itself; throws unless `### Verify` appears once. */
export function splitVerify(notes) {
  const ls = lines(notes);
  const at = only(ls.flatMap((l, i) => (l === '### Verify' ? [i] : [])), '### Verify');
  return { before: ls.slice(0, at).join('\n').replace(/\n+$/, ''), verify: ls.slice(at).join('\n').replace(/\n+$/, '') };
}

/**
 * The one merged release pull request of `version` whose merge commit is `commit`, from GitHub's pull request list
 * (REST objects). Throws when there is none or more than one.
 */
export function findReleasePr(pulls, { commit, version }) {
  const branch = releaseBranch(version);
  const hits = pulls.filter((p) => p.merged_at && p.merge_commit_sha === commit && p.head?.ref === branch);
  if (!hits.length) throw new Error(`no merged pull request from ${branch} has the merge commit ${commit}`);
  if (hits.length > 1) throw new Error(`${hits.length} merged pull requests from ${branch} have the merge commit ${commit}: ${hits.map((p) => `#${p.number}`).join(', ')}`);
  return hits[0];
}

// --- preconditions -----------------------------------------------------------------------------------------------

/** Parse "owner/repo" from an origin URL (https or ssh) of github.com. */
export function repoFromUrl(url) {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** All pages of a REST list: `gh(['api', path + '&page=N'])` until a page has fewer than 100 entries. */
export function ghPages(gh, path) {
  const out = [];
  for (let page = 1; page < 100; page += 1) {
    const items = JSON.parse(gh(['api', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`]));
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/**
 * The preconditions of a release pull request, in order. Each is { id, label, run(ctx) → { ok, detail } }; `ctx` holds
 * the options, the file contents, `git(args) → stdout` and `gh(args) → stdout` (both throw on failure), `today` and
 * the `repo`. A run fills `ctx` with what later steps need (from, origin main, fragments).
 */
export const PRECONDITIONS = [
  {
    id: 'clone', label: 'full clone, clean checkout',
    run(ctx) {
      if (ctx.git(['rev-parse', '--is-shallow-repository']).trim() !== 'false') return { ok: false, detail: 'shallow clone: run `git fetch --unshallow origin`' };
      const dirty = ctx.git(['status', '--porcelain', '--untracked-files=all']).trim();
      if (dirty) return { ok: false, detail: `the checkout has changes: ${dirty.split('\n').slice(0, 5).join('; ')}` };
      return { ok: true, detail: 'not shallow; nothing to commit, no untracked file' };
    },
  },
  {
    id: 'fetch', label: 'fetch main and tags from origin',
    run(ctx) {
      ctx.git(FETCH_ARGS);
      ctx.originMain = ctx.git(['rev-parse', `${ORIGIN_MAIN}^{commit}`]).trim();
      return { ok: true, detail: `\`git ${FETCH_ARGS.join(' ')}\`; ${ORIGIN_MAIN} at ${ctx.originMain}` };
    },
  },
  {
    id: 'version', label: 'version, tag, branch and release are new',
    run(ctx) {
      const { version } = ctx.opts;
      ctx.from = JSON.parse(ctx.git(['show', `${ORIGIN_MAIN}:data/providers.json`])).version;
      if (compareVersions(version, ctx.from) <= 0) return { ok: false, detail: `${version} is not greater than the current ${ctx.from}` };
      const tag = `v${version}`;
      if (ctx.git(['for-each-ref', '--format=%(refname)', `${ORIGIN_TAGS}${tag}`]).trim()) return { ok: false, detail: `tag ${tag} already exists on origin` };
      const branch = releaseBranch(version);
      if (ctx.git(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`]).trim()) return { ok: false, detail: `branch ${branch} already exists on origin` };
      if (ctx.git(['for-each-ref', '--format=%(refname)', `refs/heads/${branch}`]).trim()) return { ok: false, detail: `a local branch ${branch} exists: delete it or use another clone` };
      const releases = ghPages(ctx.gh, `repos/${ctx.repo}/releases`).filter((r) => r.tag_name === tag);
      if (releases.length) return { ok: false, detail: `a GitHub release for ${tag} already exists (${releases.map((r) => (r.draft ? 'draft' : 'published')).join(', ')})` };
      return { ok: true, detail: `${ctx.from} → ${version} (${bumpKind(ctx.from, version)}); no tag ${tag}, no branch ${branch}, no release` };
    },
  },
  {
    id: 'date', label: 'release date (rule 9)',
    run(ctx) {
      const date = ctx.opts.date || ctx.today;
      ctx.date = date;
      if (date > ctx.today) return { ok: false, detail: `${date} is after today in UTC (${ctx.today})` };
      const releases = [];
      const refs = ctx.git(['for-each-ref', '--format=%(refname)', ORIGIN_TAGS]).split('\n').filter(Boolean);
      for (const ref of refs) {
        const v = ref.slice(ORIGIN_TAGS.length);
        if (!/^v\d+\.\d+\.\d+$/.test(v) || !SEMVER_RE.test(v.slice(1))) continue;
        let data;
        try {
          ctx.git(['merge-base', '--is-ancestor', `${ref}^{commit}`, ORIGIN_MAIN]);
          data = JSON.parse(ctx.git(['show', `${ref}^{commit}:data/providers.json`]));
        } catch { continue; }
        if (data.version !== v.slice(1) || !DATE_RE.test(data.generated || '')) continue;
        releases.push({ version: data.version, date: data.generated });
      }
      return rule9({ version: ctx.opts.version, date, reason: ctx.opts.reason, releases });
    },
  },
  {
    id: 'checks', label: 'checks of the latest non-bot commit of main',
    run(ctx) {
      const log = ctx.git(['log', '--first-parent', '-n', '50', '--format=%H%x1f%an%x1f%s', ORIGIN_MAIN]);
      const commit = latestNonBotCommit(log);
      if (!commit) return { ok: false, detail: 'no non-bot commit in the last 50 commits of main' };
      const runs = [];
      for (let page = 1; page < 20; page += 1) {
        const r = JSON.parse(ctx.gh(['api', `repos/${ctx.repo}/commits/${commit.sha}/check-runs?per_page=100&page=${page}`]));
        runs.push(...r.check_runs);
        if (r.check_runs.length < 100) break;
      }
      const status = JSON.parse(ctx.gh(['api', `repos/${ctx.repo}/commits/${commit.sha}/status`]));
      const r = checksGreen(runs, status);
      return { ok: r.ok, detail: `${commit.sha.slice(0, 12)} "${commit.subject}": ${r.detail}` };
    },
  },
  {
    id: 'queue', label: 'merge queue idle',
    run(ctx) {
      const trainBranches = ctx.git(['ls-remote', '--heads', 'origin', `refs/heads/${TRAIN_PREFIX}*`]).split('\n').filter(Boolean)
        .map((l) => l.split('\t')[1].replace('refs/heads/', ''));
      const pulls = ghPages(ctx.gh, `repos/${ctx.repo}/pulls?state=open`);
      return queueState({ trainBranches, pulls });
    },
  },
  {
    id: 'fragments', label: 'changelog fragments',
    run(ctx) {
      const names = ctx.git(['ls-tree', '--name-only', `${ORIGIN_MAIN}:changes/unreleased`]).split('\n')
        .filter((n) => n.endsWith('.md') && n !== 'README.md');
      ctx.fragments = names.length;
      if (!names.length) return { ok: false, detail: 'no fragment under changes/unreleased/: nothing to release' };
      return { ok: true, detail: `${names.length} fragment(s) under changes/unreleased/` };
    },
  },
  { id: 'ok', label: 'owner\'s OK', run: (ctx) => checkOk(ctx.okText, ctx.opts.reason) },
  { id: 'title', label: 'release title', run: (ctx) => checkTitle(ctx.titleText, ctx.opts.version) },
  { id: 'summary', label: 'summary paragraph', run: (ctx) => checkSummary(ctx.summaryText) },
];

/**
 * Run the preconditions in order, printing OK or STOP for each through `print`. Stops at the first STOP unless
 * `keepGoing` (dry run only). An exception inside a check is a STOP with its message. Returns the results.
 */
export function runPreconditions(ctx, { list = PRECONDITIONS, keepGoing = false, print = () => {} } = {}) {
  const results = [];
  for (const p of list) {
    let r;
    try { r = p.run(ctx); } catch (error) { r = { ok: false, detail: String(error.message || error).split('\n')[0] }; }
    const result = { id: p.id, label: p.label, ok: r.ok, detail: r.detail };
    results.push(result);
    print(`${r.ok ? 'OK  ' : 'STOP'} ${p.label}: ${r.detail}`);
    if (!r.ok && !keepGoing) break;
  }
  return results;
}
