// monthly-report.mjs — the monthly "Free LLM API changes" report on /state/YYYY-MM/.
//
// The /state/YYYY-MM/ pages (lib/state.mjs) are computed for every month from the git-mined history. A month can also
// have a reviewed editorial report in content/state/YYYY-MM.md: the prose a maintainer signs off (headlines, the
// "less free / more free" reading of each change, what we couldn't confirm). This module computes everything else from
// the data, so December and every later month get the same sections for free, and renders the editorial file into the
// page with its figures filled in from the data:
//
//   - figures: two month-end snapshots of data/providers.json (the month before and this one, lib/history.mjs) and the
//     month's changes (monthChanges() in scripts/monthly-issues.mjs, the same function the monthly issue uses).
//   - {{key}} in the editorial file is replaced by figure `key`; an unknown key fails the build, so the prose can only
//     quote numbers and lists the data gives.
//   - {{block:name}} on a line of its own is replaced by a generated section (tables and lists).
//
// The figures, the parsing of the editorial file and the feed item live in lib/monthly-report-data.mjs (no markup), which
// the change feeds of the dataset read too; this module renders the page from them.
//
// Pure functions of their arguments; build.mjs reads the files and git.

import { fieldCheck, REASON_LABEL, REASON_WHY } from './field-checks.mjs';
import { markdownToHtml } from './markdown.mjs';
import { NOT_STATED, capFirst } from './not-stated.mjs';
// The figures, the parsing of the editorial file and the feed item are a data module of their own
// (lib/monthly-report-data.mjs), which the dataset reads without this renderer; they are re-exported here so callers of
// this module keep working.
import {
  andList, dayLabel, releasesInMonth, removalReason, monthlyChangesReport, parseReportFile, fillTokens, reportFeedItem,
} from './monthly-report-data.mjs';

export { andList, dayLabel, releasesInMonth, removalReason, monthlyChangesReport, parseReportFile, fillTokens, reportFeedItem };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ESC[c]);
const httpsOnly = (u) => (typeof u === 'string' && /^https:\/\/[^\s"<>]+$/i.test(u) ? u : '');
const ext = (url, text) => (httpsOnly(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : text);
const time = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? `<time datetime="${d}">${d}</time>` : esc(d || 'date not recorded'));
const table = (label, head, rows) =>
  `<div class="table-scroll" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>\n` +
  rows.map((r) => `<tr>${r.map((v, i) => `<td${i === 0 ? ' class="name"' : ''}>${v}</td>`).join('')}</tr>`).join('\n') + `\n</tbody></table></div>`;

const FLAG_WORDS = { card_required: 'card required', phone_required: 'phone required', commercial_ok: 'commercial use allowed', openai_compatible: 'OpenAI-compatible' };
// A null flag reads "not stated", the site's one wording for an unknown value (lib/not-stated.mjs NOT_STATED).
const flagValue = (v) => (v === true ? 'yes' : v === false ? 'no' : v === 'conditional' ? 'conditional' : NOT_STATED);
// "Not stated (needs an account to check)": the shared wording, with the reason recorded in field_checks when there is
// one (lib/field-checks.mjs REASON_WHY), alone when the flag was never checked.
const notStatedCell = (p, field) => {
  const c = fieldCheck(p, field);
  const why = REASON_WHY[(c && c.status) || 'not_checked'] || '';
  return why ? `${capFirst(NOT_STATED)} (${why})` : capFirst(NOT_STATED);
};

// ---------- generated blocks (HTML) ----------
const provLink = (p, prefix, current) => (current.has(p.slug) ? `<a href="${prefix}p/${esc(p.slug)}">${esc(p.name)}</a>` : esc(p.name));
const cardCell = (p) => {
  if (p.card_required === false) return 'No';
  if (p.card_required === true) return 'Yes';
  return notStatedCell(p, 'card_required');
};
const commercialCell = (p) => {
  if (p.commercial_ok === true) return 'Allowed';
  if (p.commercial_ok === false) return 'Not allowed';
  if (p.commercial_ok === 'conditional') return `Conditional${p.commercial_ok_condition ? `: ${esc(p.commercial_ok_condition)}` : ''}`;
  return notStatedCell(p, 'commercial_ok');
};

export function reportBlocks(r, { prefix = '../../', current = new Set(), siteChanges = `${prefix}api/v1/changes.json` } = {}) {
  const { fb, fa } = r;
  const span = (f) => (f.oldest ? `${dayLabel(f.oldest)} → ${dayLabel(f.newest)}` : NOT_STATED);
  const numbers = table(`${r.figures.month_label} in numbers`, ['', esc(r.figures.before_day || 'Before'), esc(r.figures.data_as_of_day || 'After')], [
    ['Providers in the dataset', fb.providers, fa.providers],
    ['Verified', fb.verified, fa.verified],
    ['Ongoing free tiers / trial credits', `${fb.ongoing} / ${fb.trial}`, `${fa.ongoing} / ${fa.trial}`],
    ['Last verification, oldest → newest', span(fb), span(fa)],
    ['Median last verification', esc(dayLabel(fb.median) || NOT_STATED), esc(dayLabel(fa.median) || NOT_STATED)],
    ['Providers with a quoted data policy (<code>data_policy</code>)', fb.data_policy, fa.data_policy],
    ['… that say they <strong>do not</strong> train on free-tier prompts', fb.no_train, fa.no_train],
    ['… that say they <strong>do</strong> train on them', fb.trains, fa.trains],
    ['… with training not settled by their own pages', fb.unsettled, fa.unsettled],
    ['Commercial use allowed / not allowed / conditional / not stated', `${fb.commercial_true} / ${fb.commercial_false} / ${fb.commercial_conditional} / ${fb.commercial_unknown}`, `${fa.commercial_true} / ${fa.commercial_false} / ${fa.commercial_conditional} / ${fa.commercial_unknown}`],
    ['Providers with structured free limits (<code>free_limits</code>)', fb.free_limits, fa.free_limits],
    ['Providers with a free-model sample (<code>models_free</code>)', fb.models_free, fa.models_free],
    ['Distinct model IDs in the samples', fb.model_ids, fa.model_ids],
    ['Flags with a recorded reason (<code>field_checks</code>)', fb.field_checks ? `${fb.field_checks} on ${fb.field_checks_providers} providers` : 'none', fa.field_checks ? `${fa.field_checks} on ${fa.field_checks_providers} providers` : 'none'],
  ].map((row) => row.map(String)));

  const newProviders = r.added.length
    ? table(`New providers in ${r.figures.month_label}`, ['Provider', 'What’s free', 'Card?', 'Commercial use', 'Checked', 'Source'], r.added.map((p) => {
      const cq = fieldCheck(p, 'card_required');
      return [
        provLink(p, prefix, current),
        esc(p.free_tier),
        `${cardCell(p)}${cq && cq.status === 'stated' && cq.quote ? `: “${esc(cq.quote)}”` : ''}`,
        commercialCell(p),
        time(p.last_verified),
        ext(p.docs_url, esc(httpsOnly(p.docs_url) ? new URL(p.docs_url).hostname : 'source')),
      ];
    }))
    : `<p class="muted">No provider joined the dataset in ${esc(r.figures.month_label)}.</p>`;

  // Each link is alone in its cell (a link inside running text in a table cell is not told apart from the text).
  const removedRows = r.removed.map((p) => {
    const e = removalReason(p, r.notFree);
    const why = e ? esc(e.short.charAt(0).toUpperCase() + e.short.slice(1)) : 'See the changelog.';
    const src = e && e.sources && e.sources[0] ? e.sources[0].url : p.docs_url;
    return [e ? `<a href="${prefix}not-free/#${esc(e.id)}">${esc(p.name)}</a>` : esc(p.name), why, e ? time(e.checked) : NOT_STATED, ext(src, e ? 'source' : 'last source')];
  });
  const removed = r.removed.length
    ? table(`Providers removed in ${r.figures.month_label}`, ['Provider', 'Why it left', 'Checked', 'Source'], removedRows)
    : `<p class="muted">No provider left the dataset in ${esc(r.figures.month_label)}.</p>`;
  const underReview = r.underReview.length
    ? `<p><strong>Under review:</strong> ${andList(r.underReview.map((p) => provLink(p, prefix, current)))} ${r.underReview.length === 1 ? 'is' : 'are'} now unverified and out of the ranking until a re-check settles ${r.underReview.length === 1 ? 'its' : 'their'} free access; the provider page says why.</p>`
    : '';
  const groups = (id) => ((r.notFree && r.notFree.entries) || []).filter((e) => e.group === id);
  const noTier = groups('no-free-tier');
  const prepay = groups('card-or-prepay');
  const latest = [...noTier, ...prepay].map((e) => e.checked).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).sort().pop();
  const notFree = (noTier.length || prepay.length)
    ? `<p><strong>Notably not free${latest ? ` (re-checked ${esc(dayLabel(latest))})` : ''}:</strong> ${noTier.length ? `${andList(noTier.map((e) => esc(e.name)))} offer no ongoing free API tier: API use is prepaid with credits. ` : ''}${prepay.length ? `${andList(prepay.map((e) => esc(e.name)))} require a card or prepayment before any API use, per their own docs. ` : ''}<a href="${prefix}not-free/">Which LLM APIs are not free, and why</a>.</p>`
    : '';

  const policy = (want, label) => {
    const list = r.policyChanged.filter((p) => (want === null ? p.data_policy.trains_on_prompts == null : p.data_policy.trains_on_prompts === want));
    return list.length ? `<li><strong>${label}:</strong> ${andList(list.map((p) => `${provLink(p, prefix, current)}${p.data_policy.source ? ` (${ext(p.data_policy.source, 'source')})` : ''}`))}.</li>` : '';
  };
  const dataPolicy = r.policyChanged.length
    ? `<ul>${policy(true, 'They say they train on free or trial prompts')}${policy(false, 'They say they don’t')}${policy(null, 'Their own pages don’t settle it')}</ul>`
    : `<p class="muted">No data policy was added or changed in ${esc(r.figures.month_label)}.</p>`;

  const unknownList = r.toUnknown.length
    ? `<ul>${r.toUnknown.map(({ p, field, from, check }) => `<li>${provLink(p, prefix, current)}, ${FLAG_WORDS[field]}: ${flagValue(from)} → ${NOT_STATED}${check ? ` (${esc(REASON_WHY[check.status] || check.status)}${check.note ? `: “${esc(check.note)}”` : ''}, read ${time(check.checked)})` : ''}.</li>`).join('')}</ul>`
    : `<p class="muted">No flag moved to “not stated” in ${esc(r.figures.month_label)}.</p>`;
  const openChecks = r.openChecks.length
    ? `<ul>${r.openChecks.map(({ p, field, c }) => `<li>${provLink(p, prefix, current)}, ${FLAG_WORDS[field]}: ${esc(REASON_LABEL[c.status])}${c.note ? ` — “${esc(c.note)}”` : ''} (read ${time(c.checked)}).</li>`).join('')}</ul>`
    : '';

  return {
    numbers,
    'new-providers': newProviders,
    removed: removed + underReview,
    'not-free': notFree,
    'data-policy': dataPolicy,
    'to-unknown': unknownList,
    'open-checks': openChecks,
    'field-changes-link': `<p class="muted">Every field change of the month, with its date, before and after, is listed under <a href="#the-numbers">The numbers</a> below and in <a href="${siteChanges}">api/v1/changes.json</a>.</p>`,
  };
}

// The generated sections every month gets (with a month before it to compare against), with or without an editorial
// file: what a maintainer reviews and signs off goes in content/state/YYYY-MM.md on top of these.
export const GENERATED_BODY = `## {{month_label}} against {{before_month_label}}

{{block:numbers}}

## Providers added

{{block:new-providers}}

## Providers removed

{{block:removed}}

## Data policies added or changed

{{block:data-policy}}

## Flags that moved to “not stated”

{{block:to-unknown}}
`;

/** The generated sections of a month as HTML (no editorial file). */
export function renderGenerated(r, opts = {}) {
  return renderReport(`---\ntitle: "x"\ndescription: "x"\n---\n${GENERATED_BODY}`, r, opts).html;
}

// ---------- the editorial file ----------
/**
 * The report body as HTML: the markdown rendered with the site's converter (links: http(s) or pages of the site only),
 * {{key}} figures filled from the data and each {{block:name}} line replaced by its generated block.
 */
export function renderReport(text, r, { site, repo, prefix = '../../', current = new Set() } = {}) {
  const { meta, body } = parseReportFile(text);
  const blocks = reportBlocks(r, { prefix, current });
  const parts = fillTokens(body, r.figures).split(/^\{\{block:([a-z-]+)\}\}\s*$/m);
  let html = '';
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      if (!(part in blocks)) throw new Error(`monthly report: unknown block {{block:${part}}}`);
      html += blocks[part];
    } else if (part.trim()) {
      html += markdownToHtml(part, { repo, site, pages: {} });
    }
  });
  return {
    title: fillTokens(meta.title, r.figures, 'monthly report title'),
    description: fillTokens(meta.description, r.figures, 'monthly report description'),
    html,
  };
}
