// agreements-data.mjs — data/sponsorships.json: every paid relationship of the project, and every relationship without
// money that a reader would want to know about. It is a file apart on purpose.
//
// Rules the code enforces (each has a test):
//  - Nothing paid is in the dataset. A provider record cannot carry the retired `partner` / `partner_note` (the schema
//    allows no extra property), and this repository reads the file only to validate it (validate.mjs): not for the
//    score, the API files (/api/v1/) or the ranking.
//  - A row is in force only inside its dates (inForce).
//  - A relationship without money is a "disclosure" (`disclosures`), with a kind of its own (DISCLOSURE_KINDS).
//  - Copy that sells (featured, partner, recommended) does not appear in the text of a block or a row.
//
// This module holds the rules of the file: the types and kinds a row may have, the words a row may not use, the checks
// of the file and the rows in force on a day. validate.mjs runs these checks.

import { SLUG_RE } from './slug.mjs';

export const AGREEMENT_TYPES = { sponsored_block: 'Sponsored block', sponsored_section: 'Sponsored section', paid_link: 'Paid link' };
export const DISCLOSURE_KINDS = { free_credit: 'free credit', early_access: 'early access', test_account: 'a test account', personal: 'personal' };
export const FORBIDDEN_WORDS = /\b(featured|partner|partners|recommended)\b/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s) => typeof s === 'string' && DAY_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const https = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);

/** Errors of the agreements file; does not throw. `today` is today's UTC day: no date of the file may be after it. */
export function agreementsErrors(file, { slugs = [], today } = {}) {
  const errors = [];
  if (!file || typeof file !== 'object' || Array.isArray(file)) return ['the file must be an object'];
  for (const k of Object.keys(file)) if (!['version', 'generated', 'agreements', 'disclosures'].includes(k)) errors.push(`unknown key "${k}"`);
  if (file.version !== 1) errors.push('version must be 1');
  if (!isDay(file.generated)) errors.push('generated must be a day, YYYY-MM-DD');
  else if (today && file.generated > today) errors.push(`generated ${file.generated} is after today in UTC (${today})`);
  const ids = new Set();
  const ARR = ['id', 'company', 'type', 'since', 'until', 'receives', 'does_not_receive', 'data_checked_by', 'last_review', 'url', 'text', 'company_wrote_text', 'company_reviewed_text'];
  if (!Array.isArray(file.agreements)) errors.push('agreements must be an array');
  for (const [i, a] of (Array.isArray(file.agreements) ? file.agreements : []).entries()) {
    const w = `agreements[${i}]`;
    if (!a || typeof a !== 'object' || Array.isArray(a)) { errors.push(`${w} must be an object`); continue; }
    for (const k of Object.keys(a)) if (!ARR.includes(k)) errors.push(`${w}: unknown key "${k}"`);
    if (typeof a.id !== 'string' || !SLUG_RE.test(a.id)) errors.push(`${w}: id must be a slug`);
    else if (ids.has(a.id)) errors.push(`${w}: duplicate id ${a.id}`); else ids.add(a.id);
    if (!str(a.company, 80)) errors.push(`${w}: company is required (1 to 80 characters)`);
    if (!(a.type in AGREEMENT_TYPES)) errors.push(`${w}: type must be one of ${Object.keys(AGREEMENT_TYPES).join(', ')}`);
    if (!isDay(a.since)) errors.push(`${w}: since must be a day, YYYY-MM-DD`);
    if (a.until != null && !isDay(a.until)) errors.push(`${w}: until must be a day or null`);
    if (isDay(a.since) && isDay(a.until) && a.until < a.since) errors.push(`${w}: until is before since`);
    for (const k of ['receives', 'does_not_receive', 'data_checked_by']) if (!str(a[k], 300)) errors.push(`${w}: ${k} is required (1 to 300 characters)`);
    if (!isDay(a.last_review)) errors.push(`${w}: last_review must be a day, YYYY-MM-DD`);
    else if (today && a.last_review > today) errors.push(`${w}: last_review is after today in UTC`);
    if (!https(a.url)) errors.push(`${w}: url must be https`);
    if (a.type === 'sponsored_block' || a.type === 'sponsored_section') {
      if (!str(a.text, 600)) errors.push(`${w}: a sponsored text is required (1 to 600 characters)`);
      if (typeof a.company_wrote_text !== 'boolean') errors.push(`${w}: company_wrote_text must be true or false`);
    }
    if (a.type === 'sponsored_section' && typeof a.company_reviewed_text !== 'boolean') errors.push(`${w}: company_reviewed_text must be true or false`);
    for (const k of ['company', 'receives', 'does_not_receive', 'text']) if (typeof a[k] === 'string' && FORBIDDEN_WORDS.test(a[k])) errors.push(`${w}: ${k} uses a word the labels do not use (${a[k].match(FORBIDDEN_WORDS)[0]})`);
  }
  if (!Array.isArray(file.disclosures)) errors.push('disclosures must be an array');
  for (const [i, d] of (Array.isArray(file.disclosures) ? file.disclosures : []).entries()) {
    const w = `disclosures[${i}]`;
    if (!d || typeof d !== 'object' || Array.isArray(d)) { errors.push(`${w} must be an object`); continue; }
    for (const k of Object.keys(d)) if (!['slug', 'company', 'kind', 'relation', 'since'].includes(k)) errors.push(`${w}: unknown key "${k}"`);
    if (!slugs.includes(d.slug)) errors.push(`${w}: slug ${JSON.stringify(d.slug)} is not a provider`);
    if (!str(d.company, 80)) errors.push(`${w}: company is required`);
    if (!(d.kind in DISCLOSURE_KINDS)) errors.push(`${w}: kind must be one of ${Object.keys(DISCLOSURE_KINDS).join(', ')}`);
    if (d.kind === 'personal' && !str(d.relation, 300)) errors.push(`${w}: a personal link needs "relation", one plain sentence`);
    if (d.kind !== 'personal' && d.relation != null) errors.push(`${w}: relation is only for kind personal`);
    if (!isDay(d.since)) errors.push(`${w}: since must be a day`);
    if (typeof d.relation === 'string' && FORBIDDEN_WORDS.test(d.relation)) errors.push(`${w}: relation uses a word the labels do not use`);
  }
  return errors;
}

/** The rows in force on `day`: started, and not ended. */
export const inForce = (file, day) => (file?.agreements ?? []).filter((a) => a.since <= day && (a.until == null || a.until >= day));
