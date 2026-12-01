// robots.txt, read the way RFC 9309 says (groups, longest match, error handling), with one stricter reading on top. Pure: no network,
// no clock, no environment. scripts/lib/robots-gate.mjs fetches the file and asks this module whether a page may be requested.
//
// Two modes, one implementation:
//   rfc9309  the reader's own product token, as RFC 9309 says: a 2xx file gives its rules (an HTML page gives none), any 4xx gives none.
//            Content-Signal is not a veto here.
//            Used by source-watch, and by verify-quotes and check-sources only with --robots=rfc9309 (the unattended monthly routine).
//   strict   the same rules for the reader's own token, and besides: only 404 and 410 mean "no rules"; 401, 403, 429, any other 4xx,
//            a challenge and a 2xx that is an HTML page mean "unknown", and the page is not requested; a group that NAMES one of
//            VETO_TOKENS and disallows the path is a veto; a Content-Signal with ai-input=no for the path in the `*` group, the
//            reader's own group or a group of one of VETO_TOKENS is a veto. Used by quotes:add and reverify always, and by
//            verify-quotes and check-sources by default.
// A page that may not be requested because of an answer or a rule is "person_only": a person reads it in their own browser. So is a
// page whose robots.txt answer came and cannot be used (a body too large or with an unsupported Content-Encoding, a 3xx with no
// location), in either mode.
// In both modes, a robots.txt that does not answer (DNS, connection, timeout, any other network error, a redirect public-fetch refuses)
// or answers 5xx means the page is not requested either, but it is not person_only: it is "unread", and each reader reports the page
// as one it could not read, with a reason that says robots.txt was not read.
//
// Patterns are compared piece by piece (patternMatches), never turned into a regular expression, and the parser cuts each line at its
// first #: the work grows with the size of the file, whatever a third party writes in it.

export const RFC9309 = 'rfc9309';
export const STRICT = 'strict';
export const MODES = [RFC9309, STRICT];
/** Groups that, in strict mode, veto a path when they name one of these tokens (never through the `*` fallback). */
export const VETO_TOKENS = ['claude-user', 'claude-web', 'anthropic-ai', 'claudebot', 'curl', 'python-requests'];
/** RFC 9309 2.5: a crawler parses at least 500 KiB. */
export const MAX_ROBOTS_BYTES = 512 * 1024;

const PRODUCT_TOKEN = /^[A-Za-z_-]+/;

/** The product token a reader matches in robots.txt: the product name it sends, lower case (`free-llm-api-hub-reverify/1.0 (…)` gives
 * `free-llm-api-hub-reverify`). */
export function tokenOf(userAgent) {
  const m = PRODUCT_TOKEN.exec(String(userAgent || '').trim());
  if (!m) throw new Error(`a user-agent must start with a product name: ${JSON.stringify(userAgent)}`);
  return m[0].toLowerCase();
}

function agentToken(value) {
  const v = value.trim();
  if (v.startsWith('*')) return '*';
  const m = PRODUCT_TOKEN.exec(v);
  return m ? m[0].toLowerCase() : null;
}

/** One Content-Signal value: an optional path pattern, then comma-separated key=value pairs. */
function parseSignal(value) {
  let rest = value.trim();
  let path = null;
  if (rest.startsWith('/') || rest.startsWith('*')) {
    const space = rest.search(/\s/);
    path = space < 0 ? rest : rest.slice(0, space);
    rest = space < 0 ? '' : rest.slice(space + 1);
  }
  const values = {};
  for (const part of rest.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    values[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim().toLowerCase();
  }
  return { path, values };
}

/**
 * Parses a robots.txt body. Lines that cannot be parsed are ignored (RFC 9309 2.2). Consecutive user-agent lines open one group; a
 * user-agent line after a rule opens the next. Allow and Disallow before any user-agent line belong to no group and are ignored. A
 * Content-Signal line belongs to its group; one before any user-agent line applies to `*`.
 * @returns {{groups: Array<{agents: string[], rules: Array<{allow: boolean, path: string}>, signals: Array<{path: string|null, values: object}>}>, looseSignals: Array}}
 */
export function parseRobots(text) {
  const groups = [];
  const looseSignals = [];
  let current = null;
  let currentAgents = null; // the names of the open group, so a long list of user-agent lines stays linear
  let inAgents = false;
  const body = String(text ?? '').replace(/^﻿/, '');
  for (const raw of body.split(/\r\n|\r|\n/)) {
    // A comment runs from the first # to the end of the line: cut there (a regular expression would retry at every # of the line).
    const hash = raw.indexOf('#');
    const line = (hash < 0 ? raw : raw.slice(0, hash)).trim();
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      const token = agentToken(value);
      if (!inAgents || !current) { current = { agents: [], rules: [], signals: [] }; currentAgents = new Set(); groups.push(current); inAgents = true; }
      if (token && !currentAgents.has(token)) { currentAgents.add(token); current.agents.push(token); }
      continue;
    }
    if (key === 'allow' || key === 'disallow') {
      if (current) { current.rules.push({ allow: key === 'allow', path: value }); inAgents = false; }
      continue;
    }
    if (key === 'content-signal') {
      const signal = parseSignal(value);
      if (current) { current.signals.push(signal); inAgents = false; } else looseSignals.push(signal);
      continue;
    }
    // Other records (sitemap, crawl-delay, …) are not rules; they neither open nor close a group.
  }
  return { groups, looseSignals };
}

/** The groups that name `token` exactly (lower case), merged as RFC 9309 2.2.1 says. */
export function namedGroups(parsed, token) {
  return parsed.groups.filter((g) => g.agents.includes(token));
}

/** The groups a reader with `token` obeys: those naming it, or else those of `*`. */
export function groupsFor(parsed, token) {
  const named = namedGroups(parsed, token);
  return named.length ? named : namedGroups(parsed, '*');
}

// Percent-encodings compare in upper case, and a pattern written with raw UTF-8 matches the encoded path (RFC 9309 2.2.2).
const normalize = (s) => String(s)
  .replace(/%[0-9a-fA-F]{2}/g, (m) => m.toUpperCase())
  .replace(/[^\x00-\x7F]/gu, (c) => encodeURIComponent(c));

// A `*` of the pattern never crosses a line break of the path (the regular expression `.*` this comparison replaces did not either);
// non-ASCII line separators are already percent-encoded by normalize.
const nextBreak = (s, from) => {
  const n = s.indexOf('\n', from); const r = s.indexOf('\r', from);
  if (n < 0) return r < 0 ? s.length : r;
  return r < 0 ? n : Math.min(n, r);
};

/**
 * A normalized pattern against a normalized path, piece by piece, with no regular expression built from a third party's text. A final
 * `$` anchors the end; the rest is split at `*`. The first piece is a prefix of the path, each next piece is found leftmost from where
 * the previous one ended (the leftmost end leaves the most room for the rest), and with the anchor the last piece is a suffix that does
 * not overlap what already matched. Each piece is searched once, so the work grows with the length of the path times the number of
 * pieces, never more.
 */
function piecesMatch(pattern, path) {
  const anchored = pattern.endsWith('$');
  const pieces = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  const first = pieces[0];
  if (!path.startsWith(first)) return false;
  if (pieces.length === 1) return !anchored || path.length === first.length;
  let pos = first.length;
  const last = pieces.length - 1;
  for (let i = 1; i < last; i += 1) {
    const piece = pieces[i];
    if (!piece) continue;
    const at = path.indexOf(piece, pos);
    if (at < 0 || at > nextBreak(path, pos)) return false;
    pos = at + piece.length;
  }
  const tail = pieces[last];
  const at = anchored ? path.length - tail.length : path.indexOf(tail, pos);
  if (at < pos || at > nextBreak(path, pos)) return false;
  return !anchored || path.endsWith(tail);
}

/** True when a robots.txt path pattern (with `*` and a final `$`) matches the path and query. */
export function patternMatches(pattern, path) {
  return piecesMatch(normalize(pattern), normalize(path));
}

/**
 * The rule that decides a path: the matching rule with the longest pattern wins, and on a tie Allow wins (RFC 9309 2.2.2). An empty
 * pattern matches nothing, so an empty Disallow allows everything. /robots.txt itself is always allowed.
 * @returns {{allowed: boolean, rule: {allow: boolean, path: string} | null}}
 */
export function decide(rules, path) {
  if (path === '/robots.txt') return { allowed: true, rule: null };
  let best = null;
  for (const rule of rules) {
    if (!rule.path || !patternMatches(rule.path, path)) continue;
    const length = normalize(rule.path).length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.rule.allow)) best = { length, rule };
  }
  return best ? { allowed: best.rule.allow, rule: best.rule } : { allowed: true, rule: null };
}

const rulesOf = (groups) => groups.flatMap((g) => g.rules);
const signalSays = (signals, path) => signals.some((s) => s.values['ai-input'] === 'no' && (s.path === null || patternMatches(s.path, path)));

/**
 * What an answer for /robots.txt means. `answer` is { status, contentType, body } for a response, { status, unusable } for a response
 * whose body could not be used (too large, or an unsupported Content-Encoding), or { error } when none came.
 * @returns {{kind: 'rules', parsed: object} | {kind: 'none', detail: string} | {kind: 'unknown', detail: string} | {kind: 'unread', detail: string}}
 *   unknown: an answer came and does not let the reader request the page (person_only); unread: no usable answer came (no answer at
 *   all, or a 5xx), so the page is not requested and the reader reports it as a page it could not read.
 */
export function classifyAnswer(answer, mode) {
  if (!MODES.includes(mode)) throw new Error(`unknown robots mode ${JSON.stringify(mode)}`);
  if (!answer || answer.error !== undefined || !Number.isInteger(answer.status)) {
    return { kind: 'unread', detail: `robots.txt could not be read (${String(answer?.error ?? 'no answer').slice(0, 60)})` };
  }
  const { status } = answer;
  if (status >= 500 && status < 600) return { kind: 'unread', detail: `robots.txt answered HTTP ${status}` };
  if (typeof answer.unusable === 'string') return { kind: 'unknown', detail: answer.unusable };
  if (status >= 200 && status < 300) {
    const html = /html/i.test(answer.contentType || '') || /^\s*<(!doctype\s+html|html[\s>])/i.test(answer.body || '');
    if (html) return mode === STRICT ? { kind: 'unknown', detail: 'robots.txt is an HTML page' } : { kind: 'none', detail: 'robots.txt is an HTML page (no rules)' };
    return { kind: 'rules', parsed: parseRobots(answer.body) };
  }
  if (mode === RFC9309 && status >= 400 && status < 500) return { kind: 'none', detail: `robots.txt answered HTTP ${status} (no rules)` };
  if (mode === STRICT && (status === 404 || status === 410)) return { kind: 'none', detail: `robots.txt answered HTTP ${status} (no rules)` };
  return { kind: 'unknown', detail: `robots.txt answered HTTP ${status}` };
}

/**
 * May a reader whose product token is `token` request `path` (path and query), given the classified answer for its origin?
 * @returns {{allowed: true} | {allowed: false, detail: string, unread?: true}} unread: robots.txt was not read, so the page is not
 *   requested and is reported as a page that could not be read, not as person_only.
 */
export function verdict(classified, { token, mode, path }) {
  if (!MODES.includes(mode)) throw new Error(`unknown robots mode ${JSON.stringify(mode)}`);
  if (classified.kind === 'unread') return { allowed: false, unread: true, detail: classified.detail };
  if (classified.kind === 'unknown') return { allowed: false, detail: classified.detail };
  if (classified.kind === 'none') return { allowed: true };
  const { parsed } = classified;
  const own = namedGroups(parsed, token);
  const ownGroups = own.length ? own : namedGroups(parsed, '*');
  if (!decide(rulesOf(ownGroups), path).allowed) {
    return { allowed: false, detail: `robots.txt disallows this path for ${own.length ? token : '*'}` };
  }
  if (mode === RFC9309) return { allowed: true };
  const userGroups = namedGroups(parsed, 'claude-user');
  const userAllows = userGroups.length > 0 && decide(rulesOf(userGroups), path).allowed;
  for (const name of VETO_TOKENS) {
    const groups = namedGroups(parsed, name);
    if (!groups.length || decide(rulesOf(groups), path).allowed) continue;
    if (name === 'claudebot' && userAllows) continue;
    return { allowed: false, detail: `robots.txt has a group that names ${name} and disallows this path` };
  }
  const signalGroups = [['*', [...namedGroups(parsed, '*').flatMap((g) => g.signals), ...parsed.looseSignals]]];
  signalGroups.push([token, own.flatMap((g) => g.signals)]);
  for (const name of VETO_TOKENS) signalGroups.push([name, namedGroups(parsed, name).flatMap((g) => g.signals)]);
  for (const [name, signals] of signalGroups) {
    if (signalSays(signals, path)) return { allowed: false, detail: `robots.txt Content-Signal says ai-input=no for this path (group of ${name})` };
  }
  return { allowed: true };
}

/** The path and query RFC 9309 matches for a URL. */
export function pathOf(url) {
  const u = url instanceof URL ? url : new URL(url);
  return `${u.pathname || '/'}${u.search}`;
}
