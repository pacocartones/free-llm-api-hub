// The entries of data/quotes.json for ONE provider, made by reading its source page: what a contributor runs after writing a data_policy row
// (`npm run quotes:add -- <slug>`), so that nobody types a hash or a date by hand.
import { methodFor, readHeaders, READ_HEADERS, htmlToText, collapse, sha256, absenceHits, declaredLanguage, sameLanguage, ABSENCE_TERMS } from './page-text.mjs';
import { noteSpans, claimsPageAbsence, totalHits, noExpiryQuoteId } from './quotes.mjs';
import { fetchPublicUrl } from './public-fetch.mjs';
import { isPdf, pdfToText, responseBytes } from './pdf-text.mjs';
import { PDF_METHOD } from './page-text.mjs';
import { sharedGate, isRobotsBlocked, STRICT } from './robots-gate.mjs';

const KIND_ORDER = { sentence: 0, note_passage: 1, absence_check: 2, field_sentence: 3, speed_quote: 4, no_expiry_sentence: 5 };
import { speedQuoteId } from './published-speed.mjs';
import { CHECKABLE_FIELDS } from './field-checks.mjs';

const GATES = new WeakMap();

/** The robots.txt gate of quotes:add for a fetch function: strict always (it is run by people and agents), one per run. */
export const robotsGateFor = (fetchImpl = fetchPublicUrl) => sharedGate(GATES, fetchImpl, READ_HEADERS['User-Agent'], STRICT);

/** Reads a page the way verify-quotes does, after robots.txt (strict mode) lets it.
 * @returns {Promise<{ok: boolean, text?: string, why?: string, status?: 'person_only'}>} */
export async function readText(url, fetchImpl = fetchPublicUrl, lang = 'en', { robots = robotsGateFor(fetchImpl) } = {}) {
  let res; let html; let pdfText;
  try {
    res = await robots.fetch(url, { headers: readHeaders(lang), timeoutMs: 30000 });
    if (res.ok && isPdf(res.headers.get('content-type'), url)) pdfText = await pdfToText(await responseBytes(res));
    else if (res.ok) html = await res.text();
  }
  catch (e) {
    if (isRobotsBlocked(e)) return { ok: false, status: 'person_only', why: `${url} was not requested (person_only: ${e.detail}): a person reads it in their own browser, or the source changes` };
    return { ok: false, why: `could not read ${url}: ${String((e && e.message) || e).slice(0, 80)}` };
  }
  if (!res.ok) {
    try { res.body?.cancel()?.catch(() => {}); } catch { /* the page is already being abandoned */ }
    return { ok: false, why: `${url} answered HTTP ${res.status}` };
  }
  if (typeof pdfText === 'string') {
    if (!sameLanguage('en', lang)) return { ok: false, why: `${url} is a PDF; PDF sources are English-only for now` };
    if (pdfText.length < 200) return { ok: false, why: `${url} is a PDF with only ${pdfText.length} characters of text (a scanned PDF cannot be read this way)` };
    return { ok: true, text: pdfText, method: PDF_METHOD };
  }
  const text = htmlToText(html);
  if (text.length < 200) return { ok: false, why: `${url} gave only ${text.length} characters of text (a page that needs scripts cannot be read this way)` };
  const declared = declaredLanguage(html, res.headers.get('content-language'));
  if (!sameLanguage(lang, declared)) return { ok: false, why: `${url} declares the language ${declared}, not ${lang}: the quote would not be compared with the page it is in` };
  return { ok: true, text };
}

/**
 * @param {string} slug
 * @param {object} policy the data_policy of the row
 * @param {(url: string) => Promise<{ok: boolean, text?: string, why?: string}>} read
 * @param {{today: string, passageUrls?: Record<string,string>, lang?: string}} opts passageUrls: text of a passage -> the page it comes from, when it is not the source of the row
 * @returns {Promise<{entries: object[], problems: string[]}>}
 */
export async function entriesFor(slug, policy, read, { today, passageUrls = {}, lang = 'en' }) {
  const problems = []; const entries = [];
  const pages = new Map();
  const page = async (url) => { if (!pages.has(url)) pages.set(url, await read(url)); return pages.get(url); };
  const make = (kind, n, fields, url, pg) => ({ id: `${slug}.${kind}${n ? `.${n}` : ''}`, slug, kind, ...fields, source_url: url, read_on: today, lang, method: pg.method || methodFor(lang), page_sha256: sha256(pg.text) });
  if (typeof policy.quote === 'string' && policy.quote) {
    const pg = await page(policy.source);
    if (!pg.ok) problems.push(pg.why);
    else if (!pg.text.includes(collapse(policy.quote))) problems.push(`the quote of ${slug} is not literally on ${policy.source} (checked with the page text as scripts/lib/page-text.mjs makes it)`);
    else entries.push(make('sentence', 0, { text: policy.quote }, policy.source, pg));
  }
  const spans = noteSpans(policy.note);
  for (let i = 0; i < spans.length; i++) {
    const text = spans[i]; const url = passageUrls[text] || policy.source; const pg = await page(url);
    if (!pg.ok) { problems.push(pg.why); continue; }
    if (!pg.text.includes(collapse(text))) { problems.push(`the passage «${text.slice(0, 50)}» of the note of ${slug} is not on ${url}${passageUrls[text] ? '' : ' (if it comes from another page, say so with --passage-url)'}`); continue; }
    entries.push(make('note_passage', i + 1, { text }, url, pg));
  }
  if (claimsPageAbsence(policy.note)) {
    if (!sameLanguage('en', lang)) problems.push(`the note of ${slug} says something about the whole page; absence checks are English-only for now, so narrow the note to the sentence or clause it names`);
    else {
      const pg = await page(policy.source);
      if (!pg.ok) problems.push(pg.why);
      else {
        const hits = absenceHits(pg.text);
        if (totalHits(hits) > 0) problems.push(`the note of ${slug} says something about the whole page, and the page has ${JSON.stringify(hits)} of ${ABSENCE_TERMS.join(', ')}: say what the sentence or the clause names, not the page`);
        else entries.push({ id: `${slug}.absence_check`, slug, kind: 'absence_check', terms: ABSENCE_TERMS, hits, source_url: policy.source, read_on: today, lang, method: pg.method || methodFor(lang), page_sha256: sha256(pg.text) });
      }
    }
  }
  return { entries, problems };
}

/**
 * The field_sentence entry of one stated field check: its quote, read on its first source. A check that is not stated (absent, or
 * source_silent, needs_account or sources_disagree) has no quote, so it has no entry: none is made and no page is read, and
 * mergeRegistry then removes the old entry. A stated check with no quote is refused.
 * @returns {Promise<{entries: object[], problems: string[]}>}
 */
export async function fieldEntriesFor(slug, field, check, read, { today, lang = 'en' }) {
  if (!check || check.status !== 'stated') return { entries: [], problems: [] };
  if (typeof check.quote !== 'string' || !check.quote) return { entries: [], problems: [`${slug}: field_checks.${field} has no quote`] };
  const url = Array.isArray(check.sources) ? check.sources[0] : undefined;
  const pg = await read(url);
  if (!pg.ok) return { entries: [], problems: [pg.why] };
  if (!pg.text.includes(collapse(check.quote))) return { entries: [], problems: [`the quote of ${slug} field_checks.${field} is not literally on ${url} (its first source)`] };
  return { entries: [{ id: `${slug}.${field}.sentence`, slug, kind: 'field_sentence', field, text: check.quote, source_url: url, read_on: today, lang, method: pg.method || methodFor(lang), page_sha256: sha256(pg.text) }], problems: [] };
}

/**
 * The speed_quote entries of a provider: the quote of each published_speed entry, read on its source.
 * @returns {Promise<{entries: object[], problems: string[]}>}
 */
export async function speedEntriesFor(slug, list, read, { today, lang = 'en' }) {
  const entries = []; const problems = [];
  const pages = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e.quote !== 'string' || !e.quote) { problems.push(`${slug}: a published_speed entry has no quote`); continue; }
    if (!pages.has(e.source)) pages.set(e.source, await read(e.source));
    const pg = pages.get(e.source);
    if (!pg.ok) { problems.push(pg.why); continue; }
    if (!pg.text.includes(collapse(e.quote))) { problems.push(`the published_speed quote of ${slug} for ${e.model} is not literally on ${e.source}`); continue; }
    entries.push({ id: speedQuoteId(slug, e), slug, kind: 'speed_quote', model: e.model, metric: e.metric, text: e.quote, source_url: e.source, read_on: today, lang, method: pg.method || methodFor(lang), page_sha256: sha256(pg.text) });
  }
  return { entries, problems };
}

/**
 * The no_expiry_sentence entry of a provider: the quote of its no_expiry, read on its source; none, with no page read, when it has no no_expiry.
 * @returns {Promise<{entries: object[], problems: string[]}>}
 */
export async function noExpiryEntriesFor(slug, ne, read, { today, lang = 'en' }) {
  if (!ne) return { entries: [], problems: [] };
  if (typeof ne.quote !== 'string' || !ne.quote) return { entries: [], problems: [`${slug}: no_expiry has no quote`] };
  const pg = await read(ne.source);
  if (!pg.ok) return { entries: [], problems: [pg.why] };
  if (!pg.text.includes(collapse(ne.quote))) return { entries: [], problems: [`the no_expiry quote of ${slug} is not literally on ${ne.source}`] };
  return { entries: [{ id: noExpiryQuoteId(slug), slug, kind: 'no_expiry_sentence', text: ne.quote, source_url: ne.source, read_on: today, lang, method: pg.method || methodFor(lang), page_sha256: sha256(pg.text) }], problems: [] };
}

/**
 * Every entry of one provider: its data_policy, each stated field check, its published speeds and its no_expiry (npm run add-provider).
 * Each page is read once, however many quotes it backs.
 * @returns {Promise<{entries: object[], problems: string[]}>}
 */
export async function allEntriesFor(p, read, opts) {
  const pages = new Map();
  const once = (url) => { if (!pages.has(url)) pages.set(url, read(url)); return pages.get(url); };
  const parts = [
    await entriesFor(p.slug, p.data_policy || {}, once, opts),
    await speedEntriesFor(p.slug, p.published_speed, once, opts),
    await noExpiryEntriesFor(p.slug, p.no_expiry, once, opts),
  ];
  for (const field of CHECKABLE_FIELDS) parts.push(await fieldEntriesFor(p.slug, field, p.field_checks?.[field], once, opts));
  return { entries: parts.flatMap((x) => x.entries), problems: [...new Set(parts.flatMap((x) => x.problems))] };
}

/** The bytes of data/quotes.json. */
export const serializeRegistry = (registry) => `${JSON.stringify(registry, null, 1)}\n`;

/**
 * The register with the entries of `slug` replaced by `fresh`, in the order of the dataset (then sentence, passages, absence check,
 * field sentences, speed quotes, no_expiry sentence). With `field`, only that field's sentence is replaced (or removed, when `fresh` is
 * empty); with `speed`, the slug's speed quotes are replaced; with `noExpiry`, its no_expiry sentence is replaced; without any, the
 * data_policy entries of the slug are replaced and its field sentences, speed quotes and no_expiry sentence are kept.
 * The whole register is sorted, so the committed register stays in this order (scripts/quotes-add.test.mjs checks it).
 */
export function mergeRegistry(registry, data, slug, fresh, { field, speed, noExpiry } = {}) {
  const order = new Map(data.providers.map((p, i) => [p.slug, i]));
  const replaced = (e) => e.slug === slug && (speed ? e.kind === 'speed_quote'
    : noExpiry ? e.id === noExpiryQuoteId(slug)
    : field ? e.id === `${slug}.${field}.sentence` : !['field_sentence', 'speed_quote', 'no_expiry_sentence'].includes(e.kind));
  const kept = registry.entries.filter((e) => !replaced(e));
  const all = [...kept, ...fresh];
  all.sort((a, b) => (order.get(a.slug) ?? 1e9) - (order.get(b.slug) ?? 1e9) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { ...registry, entries: all };
}
