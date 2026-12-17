// changelog-fragments.mjs — changelog entries as one file per pull request, collected into CHANGELOG.md at release.
//
// Every pull request used to add its line under `## [Unreleased]` in CHANGELOG.md, at the same spot, so any two open
// pull requests conflicted there. Now a pull request adds `changes/unreleased/<slug>.md` (a file nobody else
// touches) and the release (`npm run release:prepare`) moves every fragment into CHANGELOG.md. The format of a
// fragment is the format of the changelog itself, so collecting is a plain move:
//
//   ### Fixed
//
//   - Modal re-verified: the Starter plan's monthly credit is still not settled for commercial use (#688).
//     Thanks @user.
//
// The sections are the groups of Keep a Changelog 1.1.0 (SECTIONS); a breaking change is an entry of "### Changed"
// that starts with "**BREAKING:** ". An entry is at most MAX_ENTRY characters; the section a release writes, at most
// MAX_SECTION. Sections already published in CHANGELOG.md are never checked or rewritten.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const FRAGMENT_DIR = 'changes/unreleased';
/** The sections a fragment may use, in the order a release lists them: the groups of Keep a Changelog 1.1.0. */
export const SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];
/** How a breaking change starts: an entry of "### Changed" (RELEASING.md, "What a release looks like"). */
export const BREAKING_PREFIX = '**BREAKING:** ';
/** The groups used before the Keep a Changelog ones, with what to use instead. */
export const OLD_SECTIONS = new Map([
  ['Changed and fixed', 'use "### Changed" or "### Fixed"'],
  ['Breaking changes and upgrade', `use "### Changed" with each entry starting with "${BREAKING_PREFIX}"`],
]);
/** The most characters of one entry: without its leading "- ", line breaks as single spaces, thanks and number included. */
export const MAX_ENTRY = 600;
/** The most characters of the section a release writes in CHANGELOG.md (GitHub accepts about 125,000 in a release). */
export const MAX_SECTION = 120000;
export const FRAGMENT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,79}\.md$/;
// Files in the directory that are not fragments.
const NOT_FRAGMENT = new Set(['.gitkeep', 'README.md']);

const normalise = (text) => String(text).replace(/\r\n?/g, '\n');

/** Split Markdown into a preamble and its `### ` sections, in order. */
function splitSections(text) {
  const out = { preamble: [], sections: [] };
  let current = null;
  for (const line of normalise(text).split('\n')) {
    const h = /^### (.+?)\s*$/.exec(line);
    if (h) { current = { heading: h[1], body: [] }; out.sections.push(current); continue; }
    (current ? current.body : out.preamble).push(line);
  }
  const trim = (lines) => { const s = lines.join('\n').trim(); return s ? s : ''; };
  return { preamble: trim(out.preamble), sections: out.sections.map((s) => ({ heading: s.heading, body: trim(s.body) })) };
}

/** Errors of one fragment (name and text); an empty list when it can be collected. */
export function fragmentErrors(name, text) {
  const errors = [];
  const where = `${FRAGMENT_DIR}/${name}`;
  if (!FRAGMENT_NAME_RE.test(name)) errors.push(`${where}: name it with lowercase letters, digits and hyphens, ending in .md (for example modal-commercial-terms.md)`);
  const { preamble, sections } = splitSections(text);
  if (preamble) errors.push(`${where}: start with a section heading (### ${SECTIONS.join(', ### ')})`);
  if (!sections.length) errors.push(`${where}: has no section`);
  const seen = new Set();
  for (const s of sections) {
    if (OLD_SECTIONS.has(s.heading)) errors.push(`${where}: section "### ${s.heading}" is no longer used; ${OLD_SECTIONS.get(s.heading)}`);
    else if (!SECTIONS.includes(s.heading)) errors.push(`${where}: unknown section "### ${s.heading}"; use one of: ${SECTIONS.join(', ')}`);
    if (seen.has(s.heading)) errors.push(`${where}: section "### ${s.heading}" appears twice`);
    seen.add(s.heading);
    if (!/^- \S/m.test(s.body)) errors.push(`${where}: section "### ${s.heading}" needs at least one entry starting with "- "`);
    if (/^#{1,2} /m.test(s.body)) errors.push(`${where}: only "### " headings are allowed inside a fragment`);
    for (const line of looseLines(s.body)) errors.push(`${where}: section "### ${s.heading}" has text that is neither an entry ("- ") nor an indented continuation of one: "${firstWords(line)}…"`);
    for (const entry of entries(s.body)) {
      const length = entryLength(entry);
      if (length > MAX_ENTRY) errors.push(`${where}: entry "${firstWords(entry.slice(2))}…" has ${length} characters, more than ${MAX_ENTRY}; say what changes for someone who uses the data and leave the detail to the pull request`);
    }
  }
  return errors;
}

const firstWords = (text) => text.trim().split(/\s+/).slice(0, 8).join(' ');

/** The entries of a section body, each from its "- " line to the next one. */
const entries = (body) => normalise(body).split(/\n(?=- )/).filter((b) => b.startsWith('- '));

/** The length MAX_ENTRY counts: the entry without its leading "- ", each line break (and its indentation) as one space. */
export const entryLength = (entry) => entry.replace(/^- /, '').trim().replace(/[ \t]*\n\s*/g, ' ').length;

/**
 * The lines of a section body that are not part of an entry: every non-blank line is an entry ("- ") or a
 * continuation of one indented by two spaces or more. Returns the first line of each run of loose lines (a paragraph
 * before, between or after the entries, an indented line before the first entry). "#"/"##" headings have their own error.
 */
function looseLines(body) {
  const out = [];
  let inEntry = false;
  let prevLoose = false;
  for (const line of body.split('\n')) {
    if (!line.trim()) { prevLoose = false; continue; }
    if (line.startsWith('- ')) { inEntry = true; prevLoose = false; continue; }
    if (inEntry && /^ {2,}\S/.test(line)) { prevLoose = false; continue; }
    if (/^#{1,2} /.test(line)) { prevLoose = false; continue; }
    inEntry = false;
    if (!prevLoose) out.push(line);
    prevLoose = true;
  }
  return out;
}

/**
 * RELEASING.md rule 5: every entry cites its pull request. Returns "<file>: <first words>…" for each entry of one
 * fragment with no #<number>, split the way the release rehearsal does (an entry starts at a line beginning with "- ").
 */
export function uncitedEntries(name, text) {
  return text.split(/\n(?=- )/).filter((b) => b.startsWith('- ')).filter((b) => !/#\d+/.test(b))
    .map((b) => `${name}: ${b.slice(2).trim().split(/\s+/).slice(0, 8).join(' ')}…`);
}

/**
 * The pull requests merged in the first-parent history of `root` (HEAD): the number in "Merge pull request #N" or in a
 * final "(#N)" of each commit subject (a squash merge). Null when there is no git repository or the clone is shallow,
 * since a partial history would make every older number look like an issue.
 */
export function mergedPullRequests(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 64 });
  try {
    if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') return null;
    return prNumbersFromSubjects(git('log', '--first-parent', '--format=%s', 'HEAD'));
  } catch { return null; }
}

/** The pull request numbers of first-parent subjects: "Merge pull request #N …" or a squash merge "… (#N)". */
export function prNumbersFromSubjects(log) {
  const prs = new Set();
  for (const subject of normalise(log).split('\n')) {
    const m = /^Merge pull request #(\d+)\b/.exec(subject) || /\(#(\d+)\)\s*$/.exec(subject);
    if (m) prs.add(Number(m[1]));
  }
  return prs;
}

/**
 * RELEASING.md rule 5 asks for pull request numbers, and an issue number looks the same. Returns "<file>: <first
 * words>… (#N, …)" for each entry of one fragment that cites numbers, none of which is a merged pull request in `prs`
 * (from mergedPullRequests). Entries with no number are uncitedEntries' business; with no `prs` it lists nothing.
 */
export function issueOnlyEntries(name, text, prs) {
  if (!prs) return [];
  return normalise(text).split(/\n(?=- )/).filter((b) => b.startsWith('- ')).flatMap((b) => {
    const numbers = [...new Set([...b.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))];
    if (!numbers.length || numbers.some((n) => prs.has(n))) return [];
    return [`${name}: ${firstWords(b.slice(2))}… (${numbers.map((n) => `#${n}`).join(', ')})`];
  });
}

/**
 * The number of the pull request a CI run is for: GITHUB_EVENT_NAME is pull_request or pull_request_target and
 * GITHUB_REF is refs/pull/<N>/merge. Null for a local run, a push and any other shape.
 */
export function pullRequestNumber(env = process.env) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request' && env.GITHUB_EVENT_NAME !== 'pull_request_target') return null;
  const m = /^refs\/pull\/([1-9]\d{0,9})\/merge$/.exec(env.GITHUB_REF ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * The files a pull request changes, from the merge commit actions/checkout makes for it (HEAD^1 is the base branch):
 * `git diff --name-only HEAD^1 HEAD`. Null when HEAD does not have exactly two parents or git fails.
 */
export function pullRequestChangedFiles(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 64 });
  try {
    if (git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(/\s+/).length !== 3) return null;
    // -z: a path with a non-ASCII character is written as it is, not quoted.
    return git('diff', '--name-only', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean);
  } catch { return null; }
}

/** An entry with its pull request number: "(#N)" before a final period, or at the end. Whitespace collapsed to one line. */
export function citedEntry(entry, pr) {
  const line = entry.replace(/^- /, '').trim().replace(/\s+/g, ' ');
  return line.endsWith('.') ? `- ${line.slice(0, -1)} (#${pr}).` : `- ${line} (#${pr})`;
}

/**
 * What the changelog warning says in a pull request. `pr` from pullRequestNumber, `changed` from
 * pullRequestChangedFiles, `fragments` from readFragments, `isGenerated(path)` true for a file the build writes.
 * Returns { handled, lines, annotations }: the fragments this pull request adds or changes (their entries with no
 * number are told here, so the generic warning leaves them out), the console lines, and one line per annotation.
 * With no pull request number or no list of changed files it says nothing.
 */
export function pullRequestHints({ pr, changed, fragments, isGenerated }) {
  const out = { handled: new Set(), lines: [], annotations: [] };
  if (!pr || !changed) return out;
  const touched = new Set(changed.filter((p) => p.startsWith(`${FRAGMENT_DIR}/`)).map((p) => p.slice(FRAGMENT_DIR.length + 1)));
  const own = fragments.filter((f) => touched.has(f.name));
  for (const f of own) out.handled.add(f.name);

  const fixes = own.flatMap((f) => normalise(f.text).split(/\n(?=- )/).filter((b) => b.startsWith('- ')).filter((b) => !/#\d+/.test(b))
    .map((b) => ({ file: `${FRAGMENT_DIR}/${f.name}`, entry: citedEntry(b, pr) })));
  if (fixes.length) {
    out.lines.push(`⚠ changelog entries of this pull request with no #NNN; write them exactly like this:`);
    for (const { file, entry } of fixes) {
      out.lines.push(`  ${file}:`, `    ${entry}`);
      out.annotations.push(`In ${file}, write the entry as: ${entry}`);
    }
  }

  const dataChanged = changed.some((p) => p.startsWith('data/') && !isGenerated(p));
  if (dataChanged && !own.length) {
    const file = `${FRAGMENT_DIR}/pr-${pr}.md`;
    const entry = `- <one line on what changed for users> (#${pr}).`;
    out.lines.push(`⚠ this pull request changes data/ and adds no changelog fragment; add ${file} with:`,
      '    ### Changed', '', `    ${entry}`, '  A change users would not notice needs no fragment.');
    out.annotations.push(`This pull request changes data/ and adds no changelog fragment: add ${file} with a "### Changed" heading, a blank line and "${entry}"`,
      'A change users would not notice needs no fragment.');
  }
  return out;
}

/** A GitHub warning annotation; the message is escaped (%, CR, LF) so it stays one workflow command. */
export function warningAnnotation(message) {
  return `::warning title=Changelog fragment::${String(message).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`;
}

/** The fragments on disk, sorted by name: [{ name, text }]. */
export function readFragments(root) {
  const dir = join(root, FRAGMENT_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => !NOT_FRAGMENT.has(n)).sort()
    .map((name) => {
      // statSync follows a symbolic link, so a link to a file still reads as a fragment.
      const stat = statSync(join(dir, name));
      if (!stat.isFile()) {
        const what = stat.isDirectory() ? 'is a directory' : 'is not a file';
        throw new Error(`${FRAGMENT_DIR}/${name} ${what}; fragments are files directly under ${FRAGMENT_DIR}/`);
      }
      return { name, text: readFileSync(join(dir, name), 'utf8') };
    });
}

/**
 * CHANGELOG.md with the fragments moved under `## [Unreleased]`, or, with `release`, under a new
 * `## [version] — date` heading that takes everything `## [Unreleased]` held (which is left empty).
 * Entries keep their order: what was already in the changelog first, then the fragments by file name.
 */
export function collectFragments(changelog, fragments, release = null) {
  const bad = fragments.flatMap((f) => fragmentErrors(f.name, f.text));
  if (bad.length) throw new Error(bad.join('\n'));
  const text = normalise(changelog);
  const start = text.indexOf('\n## [Unreleased]');
  if (start < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]" heading');
  const bodyStart = text.indexOf('\n', start + 1) + 1;
  const next = text.indexOf('\n## [', bodyStart - 1);
  const end = next < 0 ? text.length : next + 1;
  const current = splitSections(text.slice(bodyStart, end));

  const bodies = new Map(current.sections.map((s) => [s.heading, [s.body].filter(Boolean)]));
  for (const f of [...fragments].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    for (const s of splitSections(f.text).sections) {
      if (!bodies.has(s.heading)) bodies.set(s.heading, []);
      bodies.get(s.heading).push(s.body);
    }
  }
  // Known sections in release order, then any other heading the changelog already had, in its own order.
  const order = [...SECTIONS.filter((h) => bodies.has(h)), ...[...bodies.keys()].filter((h) => !SECTIONS.includes(h))];
  const parts = [];
  if (current.preamble) parts.push(current.preamble);
  for (const h of order) if (bodies.get(h).length) parts.push(`### ${h}\n\n${bodies.get(h).join('\n')}`);
  const content = parts.join('\n\n');

  let section;
  if (release) {
    if (!/^\d+\.\d+\.\d+$/.test(release.version || '') || !/^\d{4}-\d{2}-\d{2}$/.test(release.date || '')) throw new Error('release needs version X.Y.Z and date YYYY-MM-DD');
    if (text.includes(`\n## [${release.version}]`)) throw new Error(`CHANGELOG.md already has a section for ${release.version}`);
    if (content.length > MAX_SECTION) throw new Error(`the CHANGELOG.md section for ${release.version} would have ${content.length} characters, more than ${MAX_SECTION} (GitHub accepts about 125,000 in a release): join related entries or shorten them`);
    section = `## [Unreleased]\n\n## [${release.version}] — ${release.date}\n\n${content ? content + '\n\n' : ''}`;
  } else {
    section = `## [Unreleased]\n\n${content ? content + '\n\n' : ''}`;
  }
  return text.slice(0, start + 1) + section + text.slice(end);
}
