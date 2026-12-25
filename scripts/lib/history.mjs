// history.mjs — the git-mined per-provider change history, shared by the dataset
// (scripts/dataset.mjs: api/v1/history.json) and the fast integrity check
// (scripts/check-history.mjs) so the miner has ONE home.
//
// Deterministic given the history; returns {} when there is no git history to
// read (git not installed, not a git work tree, no commit yet: a tarball build)
// and throws on any other git failure. A revision that cannot be used (the file
// deleted, or not valid JSON) is skipped, with a warning on stderr that names it.
// The byte-exact batch walk below reads the raw Buffer because the
// header size is in BYTES and slicing a utf8-decoded string by that size
// misaligns on multi-byte characters — the exact bug this code is the fix for.

import { execSync, spawnSync } from 'node:child_process';

export const HISTORY_FIELDS = {
  free_tier: 'free tier', rate_limits: 'rate limits', notes: 'the catch',
  free_type: 'free type', commercial_ok: 'commercial-use terms',
  commercial_ok_condition: 'commercial-use condition',
  card_required: 'card requirement', phone_required: 'phone requirement',
  openai_compatible: 'OpenAI compatibility',
};

// Reads every revision of data/providers.json on the checked-out branch's
// first-parent line, oldest first, as [{ hash, date, parsed }]. Throws if git
// is unavailable or fails, or if its output is larger than maxBuffer (ENOBUFS).
//
// --first-parent matters: without it `git log` lists the commits of every
// merged pull request branch by date, so two branches open at the same time
// interleave (A1, B1, A2, merge) and each one's revision "reverts" the other's
// edits. Every such flip counted as a field change (November 2026: 362 instead
// of 171) and a month-end snapshot could be a branch's state, not main's. On
// the first-parent line each merge is one revision with the merged result,
// dated on the day it landed; direct and squash-merged commits are unchanged.
// The output of `git cat-file --batch` below holds every first-parent revision
// of data/providers.json in full: above 41 MB already on 2026-12-01 (243
// revisions), and each new revision adds about 0.4 MB. The old limit of 40 MiB
// (41.9 MB) was a couple of revisions away, and an overflow would have published
// an empty history. 512 MiB leaves room for years of revisions; past it, the
// read throws ENOBUFS (see mineHistoryAndSnapshots) instead of degrading.
export const GIT_MAX_BUFFER = 512 * 1024 * 1024;

export const readProviderRevisions = (cwd, maxBuffer = GIT_MAX_BUFFER) => {
  const log = execSync('git log --first-parent --reverse --date=short --format=%H%x1f%ad -- data/providers.json', { cwd, encoding: 'utf8', maxBuffer }).trim();
  const revs = log ? log.split('\n').map((l) => { const [hash, date] = l.split('\x1f'); return { hash, date }; }) : [];
  // Read every revision's file in ONE process instead of one `git show` spawn
  // per commit (which made the build take minutes on slow checkouts).
  // `git cat-file --batch` resolves each `rev:path` and streams the blobs back
  // in input order — a missing path (e.g. a revision where the file was
  // deleted) answers "<spec> missing" and is skipped, with the warning below.
  const specs = revs.map(({ hash }) => `${hash}:data/providers.json`);
  const blobsByRev = new Map();
  if (specs.length) {
    const batch = spawnSync('git', ['cat-file', '--batch'], {
      cwd, input: specs.join('\n') + '\n', maxBuffer,
    });
    if (batch.error || batch.status !== 0) throw batch.error || new Error(`git cat-file --batch exited ${batch.status}`);
    // Stream format per input spec: "<oid> blob <size>\n<content>\n" | "<spec> missing\n".
    // The size is in BYTES, so walk the raw Buffer (slicing a utf8-decoded
    // string by byte size misaligns on multi-byte characters) and decode only
    // each blob before JSON.parse.
    let i = 0;
    for (const spec of specs) {
      const nl = batch.stdout.indexOf(0x0a, i);
      if (nl === -1) break;
      const header = batch.stdout.toString('utf8', i, nl);
      const m = header.match(/^[0-9a-f]{40} blob (\d+)$/);
      if (!m) { i = nl + 1; continue; } // missing/unparseable header — skip this revision
      const start = nl + 1;
      const size = +m[1];
      try { blobsByRev.set(spec, JSON.parse(batch.stdout.toString('utf8', start, start + size))); } catch { /* corrupt blob — skip */ }
      i = start + size + 1; // +1 consumes the newline that terminates the content
    }
  }
  const read = revs.map(({ hash, date }) => ({ hash, date, parsed: blobsByRev.get(`${hash}:data/providers.json`) }));
  const skipped = read.filter((r) => !r.parsed);
  if (skipped.length) console.warn(`history: skipped ${skipped.length} of ${revs.length} revisions of data/providers.json (file missing or not valid JSON): ${skipped.map((r) => r.hash.slice(0, 7)).join(', ')}`);
  return read.filter((r) => r.parsed);
};

// Pure: turns an ordered list of parsed revisions ([{ date, parsed }], oldest
// first; `hash` optional) into the per-provider history plus one snapshot per calendar month
// (the last revision committed in that month). A 'changed' event carries the
// field-level before/after values in `changes`, which feed the weekly change
// feed; api/v1/history.json strips them to keep its published shape.
export const historyFromRevisions = (revisions) => {
  const historyBySlug = {};
  const monthEnd = {};
  const prevSnap = {};
  for (const { date, parsed, hash } of revisions) {
    for (const pp of parsed.providers || []) {
      const prior = prevSnap[pp.slug];
      if (!prior) {
        (historyBySlug[pp.slug] ||= []).push({ date, kind: 'added', text: 'Added to the hub' });
      } else {
        const changed = Object.keys(HISTORY_FIELDS).filter((k) => JSON.stringify(prior[k]) !== JSON.stringify(pp[k]));
        if (changed.length) {
          (historyBySlug[pp.slug] ||= []).push({
            date, kind: 'changed', fields: changed,
            // The commit that changed data/providers.json, when the revision carries one (api/v1/changes.json
            // publishes it; history.json strips it to keep its published shape).
            ...(typeof hash === 'string' && /^[0-9a-f]{40}$/.test(hash) ? { commit: hash } : {}),
            text: `Updated ${changed.map((k) => HISTORY_FIELDS[k]).join(', ')}`,
            changes: changed.map((k) => ({ field: k, from: prior[k] ?? null, to: pp[k] ?? null })),
          });
        }
      }
      prevSnap[pp.slug] = pp;
    }
    // The month's last revision, its commit (when known) and how many revisions the month had (the monthly report
    // quotes both).
    const m = date.slice(0, 7);
    monthEnd[m] = { date, providers: parsed.providers || [], hash: hash || null, revisions: ((monthEnd[m] && monthEnd[m].revisions) || 0) + 1 };
  }
  for (const slug of Object.keys(historyBySlug)) historyBySlug[slug] = collapseSameDay(historyBySlug[slug]);
  return { historyBySlug, monthEnd };
};

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// One day + one field = one entry. A provider's commits of one day (several pull requests merged the same day, or a
// branch that flips a value and flips it back) used to give one 'changed' event per commit: /p/groq listed the same
// "Updated the catch" ten times on 2026-11-24 and November counted 362 field changes for 172 distinct ones. The
// 'changed' events of one date merge into one event, at the place of the first, holding for each field its value
// before the first commit of the day and after the last. A field that ends the day where it started (true → null →
// true) changed nothing that day and is left out; a day whose every field did so has no event. 'added' events stay.
export const collapseSameDay = (events) => {
  const fieldOrder = Object.keys(HISTORY_FIELDS);
  const out = [];
  const byDate = new Map();
  for (const e of events || []) {
    if (e.kind !== 'changed') { out.push(e); continue; }
    const changes = e.changes || (e.fields || []).map((field) => ({ field, from: null, to: null }));
    let day = byDate.get(e.date);
    if (!day) {
      day = { date: e.date, kind: 'changed', changes: [], order: [] };
      byDate.set(e.date, day);
      out.push(day);
    }
    // The commit that set a field's final value of the day travels with that field (api/v1/changes.json).
    const commit = typeof e.commit === 'string' ? { commit: e.commit } : {};
    if (commit.commit) day.order.push(commit.commit);
    for (const c of changes) {
      const seen = day.changes.find((x) => x.field === c.field);
      if (seen) Object.assign(seen, { to: c.to ?? null }, commit);
      else day.changes.push({ field: c.field, from: c.from ?? null, to: c.to ?? null, ...commit });
    }
  }
  return out.flatMap((e) => {
    if (e.kind !== 'changed') return [e];
    const changes = e.changes.filter((c) => !sameValue(c.from, c.to))
      .sort((a, b) => fieldOrder.indexOf(a.field) - fieldOrder.indexOf(b.field));
    if (!changes.length) return [];
    const fields = changes.map((c) => c.field);
    // The day's event carries the last commit among its kept changes (in commit order), when any is known.
    const commits = changes.map((c) => c.commit).filter(Boolean);
    const last = commits.length ? e.order.filter((h) => commits.includes(h)).pop() : undefined;
    return [{ date: e.date, kind: 'changed', fields, ...(last ? { commit: last } : {}), text: `Updated ${fields.map((k) => HISTORY_FIELDS[k] || k).join(', ')}`, changes }];
  });
};

// True when cwd is inside a git work tree with at least one commit and git runs.
// False when git is not installed, cwd is not a git work tree, or it has no
// commit yet: the only cases where there is no history to read.
const hasGitHistory = (cwd) => {
  const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd, stdio: 'ignore' });
  return !head.error && head.status === 0;
};

// History plus month-end snapshots in one git pass. Both are {} when there is
// no git history to read (see hasGitHistory) — the history-derived pages then
// degrade to empty — or when no commit has data/providers.json. Any other
// failure (an output larger than maxBuffer, a failed cat-file, a broken
// object) throws, so a build never publishes an empty history by accident.
// maxBuffer defaults to GIT_MAX_BUFFER; the tests pass a smaller one.
export const mineHistoryAndSnapshots = ({ cwd, maxBuffer } = {}) => {
  if (!hasGitHistory(cwd)) return { historyBySlug: {}, monthEnd: {} };
  return historyFromRevisions(readProviderRevisions(cwd, maxBuffer));
};

export const mineProviderHistory = ({ cwd, maxBuffer } = {}) => mineHistoryAndSnapshots({ cwd, maxBuffer }).historyBySlug;

// Plausibility invariants shared by scripts/check-history.mjs and the test
// suite. Throws with a specific message on the first violation: a healthy
// dataset has >10 tracked providers, every one with an 'added' event, at least
// one 'changed' event (the dataset evolves), well-formed events, and groq
// present from the beginning. An empty or near-empty history (a broken miner,
// a shallow checkout) trips the first check immediately.
export const assertHistoryPlausible = (history) => {
  const slugs = Object.keys(history);
  if (slugs.length <= 10) throw new Error(`expected >10 providers in the mined history, got ${slugs.length}`);
  let added = 0, changed = 0;
  for (const s of slugs) {
    const events = history[s];
    if (!Array.isArray(events) || events.length === 0) throw new Error(`${s}: history should be a non-empty array`);
    for (const e of events) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error(`${s}: invalid date "${e.date}"`);
      if (e.kind !== 'added' && e.kind !== 'changed') throw new Error(`${s}: invalid kind "${e.kind}"`);
      if (typeof e.text !== 'string' || e.text.length === 0) throw new Error(`${s}: empty text`);
      if (e.kind === 'added') added++;
      if (e.kind === 'changed') changed++;
    }
  }
  if (added < slugs.length) throw new Error(`every tracked provider should have an 'added' event (got ${added})`);
  if (changed === 0) throw new Error('expected at least one "changed" event (the dataset evolved)');
  const groq = history['groq'];
  if (!groq || !groq.some((e) => e.kind === 'added')) throw new Error('groq should be in the history with an added event');
};
