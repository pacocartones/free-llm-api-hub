// monthly-report-data.mjs — what the monthly report of a month computes from the data, with no page markup: the figures
// of two month-end snapshots of data/providers.json and of the month's changes (monthChanges() in
// scripts/monthly-issues.mjs), the parsing of a reviewed content/state/YYYY-MM.md, the {{key}} figures filled into it, and
// the item a published report adds to the change feeds (changes.xml, changes.atom). The dataset build
// reads it through lib/dataset-inputs.mjs; scripts/monthly-report.test.mjs tests it.
//
// Pure functions of their arguments; the callers read the files and git.

import { fieldCheck, FIELD_CHECK_FIELDS } from './field-checks.mjs';
import { monthLabel, monthName, monthEndDate } from './dates.mjs';

const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.slug < b.slug ? -1 : 1);
export const andList = (parts) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** "14 Nov 2026" style day, for prose. */
export const dayLabel = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return String(iso || '');
  return `${Number(iso.slice(8, 10))} ${monthName(iso.slice(0, 7)).slice(0, 3)} ${iso.slice(0, 4)}`;
};

// ---------- figures ----------
function snapshotFigures(list) {
  const verified = list.filter((p) => p.verified === true);
  const dates = verified.map((p) => p.last_verified).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).sort();
  const dp = list.filter((p) => p.data_policy && typeof p.data_policy === 'object');
  const checks = list.flatMap((p) => Object.values(p.field_checks || {}).filter((c) => c && typeof c === 'object'));
  const models = new Set(list.flatMap((p) => p.models_free || []));
  return {
    providers: list.length,
    verified: verified.length,
    ongoing: list.filter((p) => p.category === 'ongoing').length,
    trial: list.filter((p) => p.category === 'trial').length,
    oldest: dates[0] || null,
    newest: dates[dates.length - 1] || null,
    median: dates.length ? dates[Math.floor((dates.length - 1) / 2)] : null,
    data_policy: dp.length,
    no_train: dp.filter((p) => p.data_policy.trains_on_prompts === false).length,
    trains: dp.filter((p) => p.data_policy.trains_on_prompts === true).length,
    unsettled: dp.filter((p) => p.data_policy.trains_on_prompts == null).length,
    commercial_true: list.filter((p) => p.commercial_ok === true).length,
    commercial_false: list.filter((p) => p.commercial_ok === false).length,
    commercial_conditional: list.filter((p) => p.commercial_ok === 'conditional').length,
    commercial_unknown: list.filter((p) => p.commercial_ok == null).length,
    free_limits: list.filter((p) => p.free_limits && typeof p.free_limits === 'object').length,
    models_free: list.filter((p) => (p.models_free || []).length).length,
    model_ids: models.size,
    field_checks: checks.length,
    field_checks_providers: list.filter((p) => Object.keys(p.field_checks || {}).length).length,
    field_checks_stated: checks.filter((c) => c.status === 'stated').length,
    field_checks_silent: checks.filter((c) => c.status === 'source_silent').length,
    field_checks_account: checks.filter((c) => c.status === 'needs_account').length,
    field_checks_disagree: checks.filter((c) => c.status === 'sources_disagree').length,
    phone_unknown: list.filter((p) => p.phone_required == null).length,
    phone_unknown_checked: list.filter((p) => p.phone_required == null && fieldCheck(p, 'phone_required')).length,
    anonymous: list.filter((p) => p.anonymous_access).sort(byName),
    speed: list.filter((p) => (p.published_speed || []).length).sort(byName),
    models_url: list.filter((p) => p.models_url).length,
    playground: list.filter((p) => p.playground_url).sort(byName),
  };
}

/** Dataset releases whose CHANGELOG heading ("## [x.y.z] — YYYY-MM-DD") is dated in the month, oldest first. */
export function releasesInMonth(changelog, month) {
  return [...String(changelog || '').matchAll(/^## \[(\d+\.\d+\.\d+)\] — (\d{4}-\d{2}-\d{2})\s*$/gm)]
    .map((m) => ({ version: `v${m[1]}`, date: m[2] }))
    .filter((r) => r.date.startsWith(month + '-'))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.version < b.version ? -1 : 1));
}

/** The not-free.json entry that explains why a removed provider left, matched by slug, id or name. */
export function removalReason(p, notFree) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return ((notFree && notFree.entries) || []).find((e) => e.slug === p.slug || e.id === p.slug || p.slug.startsWith(`${e.id}-`) || norm(e.name) === norm(p.name)) || null;
}

/**
 * Everything the report computes for `month`.
 * before / after: month-end snapshots { date, providers, hash?, revisions? } (after is the month's own);
 * changes: monthChanges() of the month; notFree: data/not-free.json; changelog: CHANGELOG.md text.
 */
export function monthlyChangesReport({ month, before, after, changes, notFree, changelog = '' }) {
  const B = before ? before.providers : [];
  const A = after ? after.providers : [];
  const fb = snapshotFigures(B);
  const fa = snapshotFigures(A);
  const bySlugB = new Map(B.map((p) => [p.slug, p]));
  const bySlugA = new Map(A.map((p) => [p.slug, p]));
  const added = changes.added.map((x) => bySlugA.get(x.slug)).filter(Boolean).sort(byName);
  const removed = changes.removed.map((x) => bySlugB.get(x.slug)).filter(Boolean).sort(byName);
  const providersChanged = new Set(changes.fieldChanges.map((c) => c.slug));
  const underReview = A.filter((p) => p.verified !== true && bySlugB.get(p.slug) && bySlugB.get(p.slug).verified === true).sort(byName);

  // Flags that moved from a value to null ("not stated") this month (between the two snapshots), with the recorded reason.
  const toUnknown = [];
  for (const p of A) {
    const prior = bySlugB.get(p.slug);
    if (!prior) continue;
    for (const f of FIELD_CHECK_FIELDS) {
      if (prior[f] != null && p[f] == null) toUnknown.push({ p, field: f, from: prior[f], check: fieldCheck(p, f) });
    }
  }
  toUnknown.sort((a, b) => byName(a.p, b.p) || FIELD_CHECK_FIELDS.indexOf(a.field) - FIELD_CHECK_FIELDS.indexOf(b.field));
  const commercialTrueToUnknown = toUnknown.filter((x) => x.field === 'commercial_ok' && x.from === true).map((x) => x.p);
  // Where every "commercial use allowed" of the month before went: to false, to conditional, or out of the dataset.
  const commercialTrueTo = (want) => A.filter((p) => p.commercial_ok === want && bySlugB.get(p.slug) && bySlugB.get(p.slug).commercial_ok === true).sort(byName);
  const commercialTrueRemoved = removed.filter((p) => p.commercial_ok === true);

  // Checks dated in the month whose reason is that two pages disagree or that only an account would tell.
  const openChecks = A.flatMap((p) => FIELD_CHECK_FIELDS.map((f) => ({ p, field: f, c: fieldCheck(p, f) })))
    .filter(({ c }) => c && (c.status === 'sources_disagree' || c.status === 'needs_account') && String(c.checked || '').startsWith(month + '-'))
    .sort((a, b) => byName(a.p, b.p));

  // Data policies that are new this month or whose training answer changed.
  const policyChanged = A.filter((p) => {
    if (!p.data_policy) return false;
    const prior = bySlugB.get(p.slug);
    return !prior || !prior.data_policy || prior.data_policy.trains_on_prompts !== p.data_policy.trains_on_prompts;
  }).sort(byName);

  const releases = releasesInMonth(changelog, month);
  const names = (list) => andList(list.map((p) => p.name));
  const figures = {
    month_label: monthLabel(month),
    month_name: monthName(month),
    before_date: before ? before.date : '',
    before_day: before ? dayLabel(before.date) : '',
    data_as_of: after ? after.date : '',
    data_as_of_day: after ? dayLabel(after.date) : '',
    before_hash: (before && before.hash ? before.hash.slice(0, 7) : ''),
    after_hash: (after && after.hash ? after.hash.slice(0, 7) : ''),
    revisions: after && after.revisions != null ? after.revisions : '',
    added_count: added.length,
    added_names: names(added),
    added_openai_compatible: added.filter((p) => p.openai_compatible === true).length,
    removed_count: removed.length,
    removed_names: names(removed),
    under_review_names: names(underReview),
    field_changes: changes.fieldChanges.length,
    providers_changed: providersChanged.size,
    releases_count: releases.length,
    releases: andList(releases.map((r) => `${r.version} (${dayLabel(r.date)})`)),
    commercial_true_to_unknown: names(commercialTrueToUnknown),
    commercial_true_to_unknown_count: commercialTrueToUnknown.length,
    commercial_true_to_false: names(commercialTrueTo(false)),
    commercial_true_to_false_count: commercialTrueTo(false).length,
    commercial_true_to_conditional: names(commercialTrueTo('conditional')),
    commercial_true_to_conditional_count: commercialTrueTo('conditional').length,
    commercial_true_removed: names(commercialTrueRemoved),
    commercial_true_removed_count: commercialTrueRemoved.length,
    anonymous_names: names(fa.anonymous),
    speed_names: names(fa.speed),
    playground_names: names(fa.playground),
  };
  for (const [k, v] of Object.entries(fa)) if (typeof v !== 'object' || v === null) figures[`${k}_after`] = v ?? '';
  for (const [k, v] of Object.entries(fb)) if (typeof v !== 'object' || v === null) figures[`${k}_before`] = v ?? '';
  for (const k of ['oldest', 'newest', 'median']) {
    figures[`${k}_day_after`] = dayLabel(fa[k]);
    figures[`${k}_day_before`] = dayLabel(fb[k]);
  }
  figures.before_month_label = before ? monthLabel(before.date.slice(0, 7)) : '';
  figures.anonymous_count_after = fa.anonymous.length;
  figures.speed_count_after = fa.speed.length;
  figures.playground_count_after = fa.playground.length;

  return { month, before, after, fb, fa, added, removed, underReview, toUnknown, openChecks, policyChanged, releases, figures, notFree, changes };
}

/** Parses content/state/YYYY-MM.md: a front matter block (key: "value" lines) and the markdown body. */
export function parseReportFile(text) {
  const m = String(text).replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error('monthly report: the file must start with a --- front matter block');
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z_]+):\s*(?:"((?:[^"\\]|\\.)*)"|(.*))\s*$/);
    if (kv) meta[kv[1]] = kv[2] !== undefined ? kv[2].replace(/\\"/g, '"') : kv[3].trim();
  }
  for (const k of ['title', 'description']) if (!meta[k]) throw new Error(`monthly report: front matter needs ${k}`);
  return { meta, body: m[2] };
}

const TOKEN = /\{\{([a-z0-9_]+)\}\}/g;
/** Replaces {{key}} with the figure; an unknown key is an error (the prose can only quote the data). */
export function fillTokens(text, figures, where = 'monthly report') {
  return String(text).replace(TOKEN, (_m, k) => {
    if (!(k in figures)) throw new Error(`${where}: unknown figure {{${k}}}`);
    return String(figures[k]);
  });
}

/** The feed item of a published report: dated the day after the month ends (the earliest day it can be complete). */
export function reportFeedItem(month, { title, description }, site) {
  const end = new Date(monthEndDate(month) + 'T00:00:00Z');
  const pub = new Date(+end + 86400000).toISOString().slice(0, 10);
  return { title, description, link: `${site}/state/${month}/`, guid: `free-llm-api-hub-report-${month}`, date: pub };
}
