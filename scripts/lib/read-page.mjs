// The one page reader shared by scripts/source-watch.mjs and scripts/verify-quotes.mjs: the pages data/quotes.json quotes,
// read the same way by both (same headers, PDF through unpdf). Never throws.
import { readHeaders } from './page-text.mjs';
import { isPdf, pdfToText, responseBytes } from './pdf-text.mjs';
import { isRobotsBlocked } from './robots-gate.mjs';

/** The slug of `--only <slug>`, or null without the option. Throws when the slug is missing (`--only=<slug>` is not accepted), so that
 * a mistyped command never reads every page. */
export function onlyFromArgs(args) {
  const i = args.findIndex((a) => a === '--only' || a.startsWith('--only='));
  if (i < 0) return null;
  const slug = args[i] === '--only' ? args[i + 1] : '';
  if (!slug || slug.startsWith('-')) throw new Error('usage: --only <slug>, for example --only groq');
  return slug;
}

/** One page, read as source-watch and verify-quotes read it: same headers, 30-second timeout, PDF through unpdf.
 * A non-2xx response gives `{ status }` with no `html` (a page that did not answer is unreachable either way, see
 * `judgeReading` in page-text.mjs). `{ person_only }` when robots.txt blocks the page, `{ error }` (80 characters
 * at most) otherwise. Never throws.
 * @param {{fetch: function}} robots the robots gate (createRobotsGate)
 * @returns {Promise<{status?: number, html?: string, contentLanguage?: string, pdfText?: string, person_only?: string, error?: string}>} */
export async function readPage(robots, url, lang = 'en') {
  try {
    const res = await robots.fetch(url, { headers: readHeaders(lang), timeoutMs: 30000 });
    if (res.ok && isPdf(res.headers.get('content-type'), url)) return { status: res.status, pdfText: await pdfToText(await responseBytes(res)) };
    if (!res.ok) { try { res.body?.cancel()?.catch(() => {}); } catch { /* abandoned */ } return { status: res.status }; }
    return { status: res.status, html: await res.text(), contentLanguage: res.headers.get('content-language') || '' };
  } catch (e) {
    if (isRobotsBlocked(e)) return { person_only: e.detail };
    return { error: String((e && e.message) || e).slice(0, 80) };
  }
}
