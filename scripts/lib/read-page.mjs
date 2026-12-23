// The one page reader shared by scripts/source-watch.mjs and scripts/verify-quotes.mjs: the pages data/quotes.json quotes,
// read the same way by both (same headers, PDF through unpdf). Never throws.
import { readHeaders, readingText, declaredLanguage, MIN_TEXT } from './page-text.mjs';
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

const pause = () => new Promise((r) => setTimeout(r, 700)); // the same wait both callers keep before each request
const discard = (res) => { try { res.body?.cancel()?.catch(() => {}); } catch { /* abandoned */ } };

/** The page as Markdown, or null when the server does not offer it. Some sites (aistudio.google.com) send an HTML page that needs
 * scripts and the same text to a client that asks for Markdown. */
async function readMarkdown(robots, url, lang) {
  try {
    const res = await robots.fetch(url, { headers: { ...readHeaders(lang), Accept: 'text/markdown' }, timeoutMs: 30000 });
    if (res.ok && /^text\/markdown\b/i.test(res.headers.get('content-type') || '')) return { status: res.status, markdown: await res.text(), contentLanguage: res.headers.get('content-language') || '' };
    discard(res);
  } catch { /* the HTML reading stands */ }
  return null;
}

/** One page, read as source-watch and verify-quotes read it: same headers, 30-second timeout, PDF through unpdf.
 * A non-2xx response gives `{ status }` with no `html` (a page that did not answer is unreachable either way, see
 * `judgeReading` in page-text.mjs). An HTML page with almost no text is asked for once more, as Markdown: `markdown` replaces
 * `html` when the server has it, with `htmlLanguage` when it names no language itself. `{ person_only }` when robots.txt
 * blocks the page, `{ error }` (80 characters at most) otherwise. Never throws.
 * @param {{fetch: function}} robots the robots gate (createRobotsGate)
 * @returns {Promise<{status?: number, html?: string, markdown?: string, contentLanguage?: string, htmlLanguage?: string|null, pdfText?: string, person_only?: string, error?: string}>} */
export async function readPage(robots, url, lang = 'en', { wait = pause } = {}) {
  try {
    const res = await robots.fetch(url, { headers: readHeaders(lang), timeoutMs: 30000 });
    if (res.ok && isPdf(res.headers.get('content-type'), url)) return { status: res.status, pdfText: await pdfToText(await responseBytes(res)) };
    if (!res.ok) { discard(res); return { status: res.status }; }
    const reading = { status: res.status, html: await res.text(), contentLanguage: res.headers.get('content-language') || '' };
    if (readingText(reading).length >= MIN_TEXT) return reading;
    await wait();
    const md = await readMarkdown(robots, url, lang);
    if (!md) return reading;
    return md.contentLanguage ? md : { ...md, htmlLanguage: declaredLanguage(reading.html, reading.contentLanguage) };
  } catch (e) {
    if (isRobotsBlocked(e)) return { person_only: e.detail };
    return { error: String((e && e.message) || e).slice(0, 80) };
  }
}
