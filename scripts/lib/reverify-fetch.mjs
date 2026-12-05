import { fetchPublicUrl } from './public-fetch.mjs';
import { readBoundedText } from './bounded-read.mjs';
import { sharedGate, isRobotsBlocked, STRICT } from './robots-gate.mjs';

/** The user-agent of reverify; its product name is the token it matches in robots.txt. */
export const USER_AGENT = 'free-llm-api-hub-reverify/1.0 (+https://github.com/pacocartones/free-llm-api-hub)';
const GATES = new WeakMap();
/** The robots.txt gate of reverify for a fetch function: strict always (it is run by people), one per run. */
export const robotsGateFor = (fetchImpl = fetchPublicUrl) => sharedGate(GATES, fetchImpl, USER_AGENT, STRICT);

const REQUEST_TIMEOUT_MS = 20000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

const cancelBody = (body) => {
  try {
    const cancellation = body?.cancel();
    cancellation?.catch(() => {});
  } catch { /* the response is already being abandoned */ }
};

// Single-pass entity decode: one regex + callback, so entities are never
// double-unescaped (e.g. &amp;amp; -> &amp;, not &).
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decodeEntities = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] || m);
const stripHtml = (html) => {
  // Tolerant of whitespace AND stray attributes inside tags (e.g. <script >,
  // </script bar>), so a malformed end tag cannot leave script content behind.
  const s = decodeEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script[^>]*>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
  ).trim();
  return s.length > 6000 ? s.slice(0, 6000) + '…' : s;
};

export const fetchDocs = async (p, {
  fetchImpl = fetchPublicUrl,
  timeoutMs = REQUEST_TIMEOUT_MS,
  maxBytes = MAX_RESPONSE_BYTES,
  robots = robotsGateFor(fetchImpl),
} = {}) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await robots.fetch(p.docs_url, {
      signal: ctrl.signal,
      timeoutMs,
      maxBytes,
      headers: { 'user-agent': USER_AGENT },
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok) {
      cancelBody(res.body);
      return { status: `HTTP ${res.status}`, text: '' };
    }
    if (!/html|text|markdown/.test(ct)) {
      cancelBody(res.body);
      return { status: String(res.status), text: '(non-text body — review manually)' };
    }
    const body = await readBoundedText(res, maxBytes);
    return { status: String(res.status), text: stripHtml(body) };
  } catch (e) {
    // Not requested: the dossier says the page was not read, and why.
    if (isRobotsBlocked(e)) return { status: `person_only (${e.detail})`, text: '', person_only: e.detail };
    return { status: `fetch error: ${e.name === 'AbortError' || e.name === 'TimeoutError' ? 'timeout' : e.message}`, text: '' };
  } finally {
    clearTimeout(timer);
  }
};
