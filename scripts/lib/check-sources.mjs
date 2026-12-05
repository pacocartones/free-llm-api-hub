// Source-link checking with the network injected, so tests never need a connection.

import { readBoundedText } from './bounded-read.mjs';
import { fetchPublicUrl } from './public-fetch.mjs';
import { createRobotsGate, isRobotsBlocked, PERSON_ONLY, STRICT } from './robots-gate.mjs';

export const USER_AGENT = 'free-llm-api-hub-source-check/1.0 (+https://github.com/pacocartones/free-llm-api-hub)';
export const TIMEOUT_MS = 15000;
export const MAX_RESPONSE_BYTES = 64 * 1024;
export const WAYBACK_MAX_BYTES = 64 * 1024;
export const REQUEST_GAP_MS = 500; // sequential requests, at most 2 per second

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cleanUrl = (url) => url.trim().replace(/[.,;:]+$/, '');

/** Collect provider docs and claim evidence plus external links in docs/sources.md, deduplicated by URL. */
export function collectSources(providers, sourcesMarkdown) {
  const byUrl = new Map();
  const add = (url, source) => {
    const cleaned = cleanUrl(url || '');
    if (!/^https?:\/\//.test(cleaned)) return;
    if (!byUrl.has(cleaned)) byUrl.set(cleaned, { url: cleaned, sources: [] });
    const sources = byUrl.get(cleaned).sources;
    if (!sources.includes(source)) sources.push(source);
  };
  for (const p of providers) {
    const source = `data/providers.json:${p.slug}`;
    add(p.docs_url, source);
    for (const [field, url] of [
      ['free_limits.source', p.free_limits?.source],
      ['data_policy.source', p.data_policy?.source],
      ['no_expiry.source', p.no_expiry?.source],
      ['anonymous_access.source', p.anonymous_access?.source],
      ['model_tier_source.url', p.model_tier_source?.url],
    ]) add(url, `${source}.${field}`);
  }
  const patterns = [
    /\[[^\]]*\]\((https?:\/\/[^)\s]+)[^)]*\)/g, // Markdown links
    /<(https?:\/\/[^>\s]+)>/g, // autolinks
    /\b(https?:\/\/[^\s)<>"']+)/g, // bare URLs
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(sourcesMarkdown))) add(m[1], 'docs/sources.md');
  }
  return [...byUrl.values()];
}

const errorText = (error) => (
  error?.name === 'AbortError' || error?.name === 'TimeoutError'
    ? 'timeout'
    : String(error?.message || error || 'fetch error')
);

const throwIfAborted = (signal) => {
  if (signal?.aborted) throw signal.reason || new DOMException('source sweep aborted', 'AbortError');
};

const cancelBody = (body, reason) => {
  try {
    const cancellation = body?.cancel(reason);
    cancellation?.catch(() => {});
  } catch { /* the response is already being abandoned */ }
};

async function fetchOnce(fetchImpl, url, { timeoutMs, maxBytes, pace, signal, accept, beforeHop }) {
  throwIfAborted(signal);
  await pace();
  throwIfAborted(signal);
  return fetchImpl(url, {
    signal,
    timeoutMs,
    maxBytes,
    headers: { 'User-Agent': USER_AGENT, Accept: accept },
    ...(beforeHop ? { beforeHop } : {}),
  });
}

/** The robots.txt gate of one sweep: strict unless the command line asked for RFC 9309 (scripts/lib/robots-gate.mjs). Its requests
 * for /robots.txt are paced like every other request. */
export function sourceGate({ fetchImpl = fetchPublicUrl, mode = STRICT, pace = async () => {}, timeoutMs = TIMEOUT_MS, signal } = {}) {
  return createRobotsGate({ userAgent: USER_AGENT, mode, timeoutMs, signal, fetchImpl: async (url, options) => { await pace(); return fetchImpl(url, options); } });
}

/** A source that is neither live nor dead: robots.txt does not let this script request it, so a person reads it. */
export const isPersonOnly = (result) => result?.status === PERSON_ONLY;
/** A dead or unreachable source: what fails the check. */
export const isDead = (result) => !result.ok && !isPersonOnly(result);

const BODY_ONLY_ERRORS = new Set(['ResponseTooLargeError', 'UnsupportedContentEncodingError']);

/** Check a URL with one bounded GET, once robots.txt lets this script request it. The body is not needed and is cancelled immediately.
 * A page robots.txt does not let it request is not requested: { ok: false, status: 'person_only', detail }. A page whose robots.txt
 * did not answer or answered 5xx is not requested either, and is unreachable: { ok: false, status: 0, error: 'robots.txt answered …' }. */
export async function checkOne(url, {
  fetchImpl = fetchPublicUrl,
  timeoutMs = TIMEOUT_MS,
  maxBytes = MAX_RESPONSE_BYTES,
  pace = async () => {},
  signal,
  robots = sourceGate({ fetchImpl, pace, timeoutMs, signal }),
} = {}) {
  try {
    throwIfAborted(signal);
    await robots.beforeHop(url);
    const response = await fetchOnce(fetchImpl, url, {
      beforeHop: robots.beforeHop,
      timeoutMs,
      maxBytes,
      pace,
      signal,
      accept: 'text/html,application/xhtml+xml,text/plain,*/*;q=0.8',
    });
    cancelBody(response.body);
    if (response.ok) return { url, ok: true, status: response.status || 0 };
    return { url, ok: false, status: response.status || 0, error: `HTTP ${response.status || 0}` };
  } catch (error) {
    throwIfAborted(signal);
    if (isRobotsBlocked(error)) return { url, ok: false, status: PERSON_ONLY, detail: error.detail };
    // A 2xx answer whose body is too large or compressed was still reachable: the body is not needed here.
    if (BODY_ONLY_ERRORS.has(error?.name) && error.status >= 200 && error.status < 300) return { url, ok: true, status: error.status };
    return { url, ok: false, status: error?.status || 0, error: errorText(error) };
  }
}

/** Ask the Wayback availability API for the closest snapshot of a dead URL. */
export async function waybackSnapshot(url, {
  fetchImpl = fetchPublicUrl,
  timeoutMs = TIMEOUT_MS,
  maxBytes = WAYBACK_MAX_BYTES,
  pace = async () => {},
  signal,
} = {}) {
  const api = `https://archive.org/wayback/available?url=${encodeURIComponent(url)}`;
  try {
    const response = await fetchOnce(fetchImpl, api, {
      timeoutMs,
      maxBytes,
      pace,
      signal,
      accept: 'application/json',
    });
    if (!response.ok) {
      cancelBody(response.body);
      return null;
    }
    const data = JSON.parse(await readBoundedText(response, maxBytes, { requireBody: true }));
    const closest = data?.archived_snapshots?.closest;
    return closest?.available && typeof closest.url === 'string' ? closest.url : null;
  } catch (error) {
    throwIfAborted(signal);
    return null;
  }
}

/** Check every URL sequentially, pacing every network request to at most two per second. */
export async function checkSources(entries, {
  fetchImpl = fetchPublicUrl,
  timeoutMs = TIMEOUT_MS,
  maxBytes = MAX_RESPONSE_BYTES,
  waybackMaxBytes = WAYBACK_MAX_BYTES,
  requestGapMs = REQUEST_GAP_MS,
  sleepImpl = sleep,
  signal,
  robotsMode = STRICT,
} = {}) {
  let requests = 0;
  const pace = async () => {
    if (requests++ > 0) await sleepImpl(requestGapMs);
  };
  const robots = sourceGate({ fetchImpl, mode: robotsMode, pace, timeoutMs, signal });
  const results = [];
  for (const entry of entries) {
    throwIfAborted(signal);
    const result = {
      ...entry,
      ...(await checkOne(entry.url, { fetchImpl, timeoutMs, maxBytes, pace, signal, robots })),
    };
    // A person_only source was not requested: it is not dead, and the Wayback Machine is not asked about it.
    if (isDead(result)) {
      result.wayback = await waybackSnapshot(entry.url, {
        fetchImpl,
        timeoutMs,
        maxBytes: waybackMaxBytes,
        pace,
        signal,
      });
    }
    results.push(result);
  }
  return results;
}

export function formatReport(results) {
  const dead = results.filter(isDead);
  const personOnly = results.filter(isPersonOnly);
  const lines = [`Checked ${results.length} source URL${results.length === 1 ? '' : 's'}.`];
  if (!dead.length) lines.push('✓ no dead or unreachable sources found.');
  else {
    lines.push(`✗ ${dead.length} dead or unreachable source${dead.length === 1 ? '' : 's'}:`, '');
    lines.push('| status | source | url | wayback |', '| --- | --- | --- | --- |');
    for (const r of dead) lines.push(`| ${r.error} | ${r.sources.join('<br>')} | ${r.url} | ${r.wayback || '-'} |`);
  }
  if (personOnly.length) {
    lines.push('', `${personOnly.length} source${personOnly.length === 1 ? ' was' : 's were'} not requested because robots.txt does not let this script read ${personOnly.length === 1 ? 'it' : 'them'} (${PERSON_ONLY}: not a broken link; a person reads ${personOnly.length === 1 ? 'it' : 'them'} in a browser):`, '');
    lines.push('| status | source | url | rule |', '| --- | --- | --- | --- |');
    for (const r of personOnly) lines.push(`| ${PERSON_ONLY} | ${r.sources.join('<br>')} | ${r.url} | ${r.detail} |`);
  }
  return lines.join('\n');
}
