// The robots.txt gate every reader of provider pages goes through (source-watch, verify-quotes, quotes:add, check-sources, reverify).
// It asks for /robots.txt at most once per origin and run, through public-fetch (same address checks, size limit and time limit) and
// with the user-agent the reader reads pages with, then decides with scripts/lib/robots.mjs whether a page may be requested. Its
// beforeHop hook is handed to public-fetch, so a redirect to a disallowed path, or to a host whose robots.txt says no, is not followed.
// Two errors: RobotsBlockedError (person_only: an answer or a rule does not let the reader request the page) and RobotsUnreadableError
// (robots.txt did not answer or answered 5xx: the reader reports a page it could not read). The second carries no HTTP status.
import { fetchPublicUrl, publicHttpsUrlError, UnsafeUrlError } from './public-fetch.mjs';
import { classifyAnswer, verdict, pathOf, tokenOf, MODES, RFC9309, STRICT, MAX_ROBOTS_BYTES } from './robots.mjs';

export { RFC9309, STRICT };
export const PERSON_ONLY = 'person_only';
export const ROBOTS_TIMEOUT_MS = 15000;
const OPTION = '--robots';

/** A page this reader may not request. `detail` says which rule applies. */
export class RobotsBlockedError extends Error {
  constructor(url, detail) {
    super(`${PERSON_ONLY}: ${detail}`);
    this.name = 'RobotsBlockedError';
    this.url = String(url);
    this.detail = detail;
  }
}

export const isRobotsBlocked = (error) => error?.name === 'RobotsBlockedError' && typeof error.detail === 'string';

/**
 * A page not requested because robots.txt of its origin was not read: no answer came (DNS, connection, timeout, a redirect public-fetch
 * refuses) or it answered 5xx. The readers handle it as a page they could not read. It carries no `status`, so nobody takes it for
 * the HTTP status of the page; its message is the reason ("robots.txt answered HTTP 503").
 */
export class RobotsUnreadableError extends Error {
  constructor(url, detail) {
    super(detail);
    this.name = 'RobotsUnreadableError';
    this.url = String(url);
    this.detail = detail;
  }
}

export const isRobotsUnreadable = (error) => error?.name === 'RobotsUnreadableError' && typeof error.detail === 'string';

/**
 * The mode of verify-quotes and check-sources: strict unless the command line says --robots=rfc9309. Nothing else selects a mode: no
 * environment variable, no detection of CI. Any other --robots argument is an error.
 */
export function robotsModeFromArgs(args) {
  let mode = STRICT;
  for (const a of args) {
    if (a === OPTION || a.startsWith(`${OPTION}=`)) {
      if (a !== `${OPTION}=${RFC9309}`) throw new Error(`${a}: the only accepted value is ${OPTION}=${RFC9309} (without it the reader is strict)`);
      mode = RFC9309;
    }
  }
  return mode;
}

const cancelBody = (body) => {
  try { body?.cancel()?.catch(() => {}); } catch { /* already abandoned */ }
};

// An answer whose body cannot be used: it came, so it is not "no answer" (unless its status is 5xx, which scripts/lib/robots.mjs reads first).
const UNUSABLE = { ResponseTooLargeError: 'is too large', UnsupportedContentEncodingError: 'has an unsupported Content-Encoding' };

/** What a failed request for /robots.txt was. An abort by the caller's own signal is rethrown: it stays an abort. */
function failure(e, signal, status) {
  if (signal?.aborted) throw signal.reason ?? e;
  const answered = Number.isInteger(status) ? status : (Number.isInteger(e?.status) && e.status > 0 ? e.status : undefined);
  if (answered !== undefined && UNUSABLE[e?.name]) return { status: answered, unusable: `robots.txt answered HTTP ${answered} with a body that ${UNUSABLE[e.name]}` };
  return { error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : String(e?.message || e) };
}

/** Reads /robots.txt of an origin into { status, contentType, body }, { status, unusable } or { error }. Throws only on the caller's
 * own abort. */
async function readRobots(fetchImpl, origin, userAgent, timeoutMs, signal) {
  let res;
  try {
    res = await fetchImpl(`${origin}/robots.txt`, {
      headers: { 'User-Agent': userAgent, Accept: 'text/plain,*/*;q=0.5' },
      timeoutMs,
      maxBytes: MAX_ROBOTS_BYTES,
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    return failure(e, signal);
  }
  const status = res?.status;
  const contentType = (res?.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || '';
  if (!(status >= 200 && status < 300)) { cancelBody(res?.body); return { status, contentType, body: '' }; }
  try { return { status, contentType, body: await res.text() }; }
  catch (e) { return failure(e, signal, status); }
}

/**
 * One gate per reader and run.
 * @param {{userAgent: string, mode: 'rfc9309'|'strict', fetchImpl?: Function, timeoutMs?: number, signal?: AbortSignal}} options
 * @returns {{mode: string, token: string, check: (url: string|URL) => Promise<{allowed: true} | {allowed: false, detail: string}>,
 *   beforeHop: (url: URL) => Promise<void>, fetch: (url: string, options?: object) => Promise<object>}}
 */
export function createRobotsGate({ userAgent, mode, fetchImpl = fetchPublicUrl, timeoutMs = ROBOTS_TIMEOUT_MS, signal }) {
  if (!MODES.includes(mode)) throw new Error(`unknown robots mode ${JSON.stringify(mode)}`);
  const token = tokenOf(userAgent);
  const answers = new Map(); // origin -> Promise<classified answer>
  const classified = (origin) => {
    if (!answers.has(origin)) {
      answers.set(origin, readRobots(fetchImpl, origin, userAgent, timeoutMs, signal)
        .then((a) => classifyAnswer(a, mode), (e) => { answers.delete(origin); throw e; }));
    }
    return answers.get(origin);
  };
  // An address public-fetch would refuse is refused here with the same error, before any robots.txt is asked for.
  const check = async (url) => {
    const problem = publicHttpsUrlError(url instanceof URL ? url.href : url);
    if (problem) throw new UnsafeUrlError(problem);
    const u = url instanceof URL ? url : new URL(url);
    return verdict(await classified(u.origin), { token, mode, path: pathOf(u) });
  };
  const beforeHop = async (url) => {
    const v = await check(url);
    if (v.allowed) return;
    const href = url instanceof URL ? url.href : url;
    throw v.unread ? new RobotsUnreadableError(href, v.detail) : new RobotsBlockedError(href, v.detail);
  };
  return {
    mode,
    token,
    check,
    beforeHop,
    /** Checks the page, then requests it with the hook, so every redirect hop is checked too. Rejects with RobotsBlockedError, or
     * with RobotsUnreadableError when robots.txt was not read. */
    async fetch(url, options = {}) {
      await beforeHop(url);
      return fetchImpl(url, { ...options, beforeHop });
    },
  };
}

/** One gate per (fetch function, user-agent, mode), kept for the life of the process, which is one run of a reader. */
export function sharedGate(cache, fetchImpl, userAgent, mode) {
  if (!cache.has(fetchImpl)) cache.set(fetchImpl, new Map());
  const byKey = cache.get(fetchImpl);
  const key = `${mode}\0${userAgent}`;
  if (!byKey.has(key)) byKey.set(key, createRobotsGate({ userAgent, mode, fetchImpl }));
  return byKey.get(key);
}
