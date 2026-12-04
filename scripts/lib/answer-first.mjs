// answer-first.mjs — the answer-first sentence of a provider page ("Is <Provider> API free?"), and the small text helpers it
// is made of: the words of a flag value, the headline of the free offer and the date checks. No page renderer: the
// provider FAQ (lib/provider-faq.mjs) builds on it, and the MCP parity test compares the MCP server's is_free answer with
// it. Every fact comes from data/providers.json; a null field reads "not stated".

import { escapeHtml as htmlEsc } from './html.mjs';
import { limitFigures, trimAtWord } from './provider-meta-data.mjs';
import { humanDate as shortDate, DATE_RE as ISO } from './dates.mjs';
import { NOT_STATED } from './not-stated.mjs';

export const isIso = (d) => ISO.test(String(d || ''));
export const noFinalStop = (s) => String(s ?? '').trim().replace(/[\s.;:,]+$/, '');
// A sentence that already ends in the ellipsis of a cut text takes no extra full stop.
const stop = (s) => (/…$/.test(String(s)) ? '' : '.');

// The words for each recorded value of the tri-state flags. null is always NOT_STATED.
const FLAG_WORDS = {
  card_required: { true: 'required', false: 'not required' },
  phone_required: { true: 'required', false: 'not required' },
  commercial_ok: { true: 'allowed', false: 'not allowed (evaluation only)', conditional: 'allowed with conditions' },
  openai_compatible: { true: 'yes', false: 'no' },
  trains_on_prompts: { true: 'yes', false: 'no' },
  multi_account_forbidden: { true: 'forbidden', false: 'allowed', conditional: 'conditional' },
  limit_circumvention_forbidden: { true: 'forbidden', false: 'allowed' },
};

/** The words of a flag value: the recorded value in words, or "not stated" for null/undefined. */
export function flagWords(field, value) {
  if (value === null || value === undefined) return NOT_STATED;
  const w = FLAG_WORDS[field] && FLAG_WORDS[field][String(value)];
  return w || NOT_STATED;
}

const RENEWS = { 'renewing-quota': 'a quota that renews', 'recurring-credit': 'a credit that renews', perpetual: 'no end date' };

/** The headline of the free offer: the published numeric limits when there are any, else the free_tier text, cut. */
export function headline(p, max = 140) {
  const figures = limitFigures(p.free_limits);
  if (figures.length) return { field: 'free_limits', value: figures.join(', ') };
  if (p.free_tier) return { field: 'free_tier', value: noFinalStop(trimAtWord(p.free_tier, max)) };
  return { field: 'free_tier', value: NOT_STATED };
}

/**
 * The answer to "Is <Provider> API free?" in one or two sentences, as parts (field, value, text) plus the plain text and
 * the HTML. It opens with the answer word of the page title (lib/provider-title.mjs: "Yes." or "No."). Sentence 1: ongoing free tier or one-time trial credit, with the headline limits. Sentence 2: card, phone,
 * commercial use and the day the record was verified. The paragraph is linkable at the stable anchor #is-it-free.
 */
export function answerFirst(p) {
  const parts = [];
  const h = headline(p);
  let first;
  if (p.category === 'ongoing') {
    const renews = RENEWS[p.free_type];
    parts.push({ field: 'category', value: p.category, text: 'ongoing free tier' });
    if (renews) parts.push({ field: 'free_type', value: p.free_type, text: renews });
    first = `Yes. ${p.name} has an ongoing free tier${renews ? ` (${renews})` : ''}: ${h.value}${stop(h.value)}`;
  } else if (p.category === 'trial') {
    parts.push({ field: 'category', value: p.category, text: 'one-time trial credit' });
    const exp = p.expires ? `; the credit expires after ${noFinalStop(p.expires)}` : '';
    if (p.expires) parts.push({ field: 'expires', value: p.expires, text: noFinalStop(p.expires) });
    first = `No. ${p.name} gives a one-time trial credit, not an ongoing free tier: ${h.value}${exp}${stop(exp || h.value)}`;
  } else {
    parts.push({ field: 'category', value: p.category ?? null, text: NOT_STATED });
    first = `Whether ${p.name} has an ongoing free tier is ${NOT_STATED}: ${h.value}${stop(h.value)}`;
  }
  parts.push({ field: h.field, value: h.field === 'free_limits' ? p.free_limits : (p.free_tier ?? null), text: h.value });
  const card = flagWords('card_required', p.card_required);
  const phone = flagWords('phone_required', p.phone_required);
  const comm = flagWords('commercial_ok', p.commercial_ok);
  parts.push({ field: 'card_required', value: p.card_required ?? null, text: card });
  parts.push({ field: 'phone_required', value: p.phone_required ?? null, text: phone });
  parts.push({ field: 'commercial_ok', value: p.commercial_ok ?? null, text: comm });
  const verified = p.verified === true && shortDate(p.last_verified) ? ` Verified ${shortDate(p.last_verified)}.` : ' Not verified yet.';
  const second = `Credit card: ${card}; phone verification: ${phone}; commercial use: ${comm}.${verified}`;
  const text = `${first} ${second}`;
  return { parts, text, html: `<p class="answer-first" id="is-it-free">${htmlEsc(text)}</p>` };
}
