// claim-section.mjs — the rules shared by the "Free GPU compute" and "Free AI coding tools" sections.
//
// Both are kept apart from the provider ranking on purpose: their entries are not providers of the LLM dataset, so
// nothing in them may share a slug with a provider and nothing is counted, scored or collected with them. A value is
// "stated" only with at least one sentence quoted from the offer's own page, its http(s) source and the day it was
// read; "not_stated" is never filled in and may carry a sentence of context.

import { hasHiddenChars } from './hidden-chars.mjs';
import { SLUG_RE } from './slug.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /^https?:\/\/.+/;
const HIDDEN = 'must not contain control, bidirectional or zero-width characters';

/** Pure: the errors of a parsed section. `owner` is who publishes the pages; without `kinds`, the kind is not checked. */
export function claimSectionErrors(section, providerSlugs, { name, owner, claimFields, kinds }) {
  if (!section || !Array.isArray(section.entries)) return [`${name}: "entries" must be an array`];
  const errs = [];
  const checkQuotes = (where, quotes) => quotes.forEach((q, i) => {
    const at = `${where}[${i}]: a quotation`;
    if (!q || typeof q.text !== 'string' || !q.text.trim()) errs.push(`${at} needs its text`);
    else if (hasHiddenChars(q.text)) errs.push(`${at} ${HIDDEN}`);
    if (!q || !URL_RE.test(q.source || '')) errs.push(`${at} needs the ${owner}'s page as an http(s) source`);
    if (!q || !DATE_RE.test(q.read || '')) errs.push(`${at} needs the day it was read (YYYY-MM-DD)`);
  });
  const seen = new Set();
  for (const e of section.entries) {
    const id = `${name}/${e && e.slug}`;
    if (!e || !SLUG_RE.test(e.slug || '')) { errs.push(`${id}: slug must be lower-case words joined by hyphens`); continue; }
    if (seen.has(e.slug)) errs.push(`${id}: duplicate slug`);
    seen.add(e.slug);
    if (providerSlugs.has(e.slug)) errs.push(`${id}: shares its slug with a provider; this section must not mix with the provider ranking`);
    if (!e.name) errs.push(`${id}: name is required`);
    else if (hasHiddenChars(e.name)) errs.push(`${id}: name ${HIDDEN}`);
    if (!URL_RE.test(e.url || '')) errs.push(`${id}: url must be the ${owner}'s page (http/https)`);
    if (kinds && !kinds.includes(e.kind)) errs.push(`${id}: kind must be one of ${kinds.join(', ')}`);
    for (const f of claimFields) {
      const c = e.claims && e.claims[f];
      if (!c || !['stated', 'not_stated'].includes(c.state) || !Array.isArray(c.quotes)) { errs.push(`${id}.${f}: needs state stated/not_stated and a quotes array`); continue; }
      if (c.state === 'stated' && !c.quotes.length) errs.push(`${id}.${f}: stated without a quoted sentence`);
      checkQuotes(`${id}.${f}`, c.quotes);
    }
    for (const f of Object.keys(e.claims || {})) if (!claimFields.includes(f)) errs.push(`${id}: unknown claim "${f}"`);
  }
  for (const n of section.notes || []) {
    if (!n.subject || !n.text) errs.push(`${name} note: subject and text are required`);
    else if (hasHiddenChars(n.subject) || hasHiddenChars(n.text)) errs.push(`${name} note "${n.subject}": subject and text ${HIDDEN}`);
    checkQuotes(`${name} note "${n.subject}"`, n.quotes || []);
  }
  return errs;
}
