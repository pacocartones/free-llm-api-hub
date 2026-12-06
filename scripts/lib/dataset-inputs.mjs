// dataset-inputs.mjs — every value the dataset files and the repository docs share, computed once from
// the committed data (and, for datasetInputs, the git history of data/providers.json and the monthly reports of
// content/state/). Nothing here writes a file or renders a page.
//
// coreInputs() reads only data/ and needs neither git nor the clock: the repository docs (lib/repo-docs-outputs.mjs) run
// on it. datasetInputs() adds the git-mined history, the change weeks, the monthly reports of the change feeds, the
// client configurations (behind the ADVISORY-007 host guard) and the freshness badge, which is graded at `today`.
// lib/dataset-outputs.mjs turns the object datasetInputs() returns into the files of the dataset.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { datasetAsOf } from './release-stamp.mjs';
import { freshnessBadge } from './rules.mjs';
import { topEntries } from './best.mjs';
import { rankProviders } from './score.mjs';
import { providerFigures } from './figures.mjs';
import { mineHistoryAndSnapshots } from './history.mjs';
import { flattenFieldChanges, groupChangesByWeek, CHANGES_WINDOW_WEEKS } from './changes.mjs';
import { projectApiV1Changes } from './api-v1.mjs';
import { monthlyReport, reportMonths } from './state.mjs';
import { monthlyChangesReport, parseReportFile, fillTokens, reportFeedItem } from './monthly-report-data.mjs';
import { monthChanges } from '../monthly-issues.mjs';
import { publishableClientConfigs } from './client-config.mjs';

export const SITE = 'https://freellmapihub.com';

// The provider slices of /api/v1/ (<name>.json) and the modality files (modality/<m>.json).
export const API_SLICES = {
  ongoing: (p) => p.category === 'ongoing',
  trial: (p) => p.category === 'trial',
  perpetual: (p) => p.free_type === 'perpetual',
  'no-card': (p) => p.card_required === false,
  'no-phone': (p) => p.phone_required === false,
  commercial: (p) => p.commercial_ok === true,
  'openai-compatible': (p) => p.openai_compatible === true,
};
export const API_MODS = ['text', 'vision', 'image', 'audio', 'embeddings', 'rerank', 'ocr'];

const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

/**
 * The top 10 and the score of every eligible provider (lib/score.mjs), computed at the dataset's own date `asOf`, so the
 * output is reproducible. The top list is never padded. scoreMap is the score of every eligible provider, published as
 * scores.json.
 */
export function scoresOf({ providers, editorial, probeReport, asOf }) {
  const now = new Date(asOf + 'T12:00:00Z');
  const topList = topEntries(providers, { editorial, probeReport, now });
  const rankedAll = rankProviders(providers, { editorial, probeReport, now, minConfirmed: 0 });
  const scoreMap = Object.fromEntries(rankedAll
    .map((r) => [r.slug, { total: Math.round(r.total * 10) / 10, confirmed: r.confirmed, of: r.of, rank: topList.find((e) => e.p.slug === r.slug)?.rank ?? null }]));
  return { topList, rankedAll, scoreMap };
}

/** The values that come from data/ alone: no git, no clock. */
export function coreInputs({ root, site = SITE }) {
  const data = readJson(root, 'data/providers.json');
  // `data.generated` is the release stamp (only CITATION.cff prints it); every public "generated" date is asOf, the newest
  // date recorded in the data (lib/release-stamp.mjs), so the outputs are byte-stable for a given dataset.
  const asOf = datasetAsOf(data);
  const providers = data.providers;
  // env_key is operational (which secret to use) — strip it from anything public.
  const publicProviders = providers.map(({ env_key, ...rest }) => rest);
  const verifiedCount = providers.filter((p) => p.verified).length;
  // The verified badge: one object, served by the dataset, kept at the repository root and drawn as the footer SVG.
  const badgeVerified = { schemaVersion: 1, label: 'verified', message: `${verifiedCount}/${providers.length}`, color: 'brightgreen' };
  const editorial = readJson(root, 'data/editorial.json');
  const probeReport = readJson(root, 'data/probe-report.json');
  const { topList, rankedAll, scoreMap } = scoresOf({ providers, editorial, probeReport, asOf });
  return {
    root, site, data, asOf, providers, publicProviders, badgeVerified, editorial, probeReport, topList, rankedAll, scoreMap,
    // Counts quoted in prose come from the data, never from a typed number (lib/figures.mjs).
    figures: providerFigures(providers),
    notFree: readJson(root, 'data/not-free.json'),
    programs: readJson(root, 'data/programs.json'),
  };
}

/**
 * The monthly reports of the change feeds. A month with a month-end snapshot and one before it has a report model
 * (lib/monthly-report-data.mjs, its changes from monthChanges() of scripts/monthly-issues.mjs); a month whose reviewed
 * content/state/YYYY-MM.md exists is published, and its title and description, filled from the figures, become one
 * item of changes.xml and changes.atom. An unknown {{figure}} in the file fails here, as it fails on its page.
 */
function monthlyReports({ root, site, stateReports, historyBySlug, monthEnd, nameBySlug, notFree, changelog }) {
  const models = new Map();
  const published = new Map();
  for (const r of stateReports) {
    if (r.carried) continue;
    const beforeKey = Object.keys(monthEnd).filter((k) => k < r.month).sort().pop();
    if (!monthEnd[r.month] || !beforeKey) continue;
    const changes = monthChanges({ month: r.month, historyBySlug, monthEnd, nameBySlug });
    const model = monthlyChangesReport({ month: r.month, before: monthEnd[beforeKey], after: monthEnd[r.month], changes, notFree, changelog });
    models.set(r.month, model);
    const file = join(root, `content/state/${r.month}.md`);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const { meta, body } = parseReportFile(text);
    fillTokens(body, model.figures);
    const title = fillTokens(meta.title, model.figures, 'monthly report title');
    const description = fillTokens(meta.description, model.figures, 'monthly report description');
    published.set(r.month, { model, text, title, description, item: reportFeedItem(r.month, { title, description }, site) });
  }
  return { models, published };
}

/** coreInputs() plus the values that need git (the history of data/providers.json) or the clock (`today`). */
export function datasetInputs({ root, site = SITE, today = new Date() }) {
  const core = coreInputs({ root, site });
  const { providers, notFree } = core;
  // The git-mined history (lib/history.mjs): per-provider events with their field-level before/after values, and the
  // month-end snapshots (last committed revision per month). Graceful if git is unavailable (tarball build).
  const { historyBySlug, monthEnd } = mineHistoryAndSnapshots({ cwd: root });
  const nameBySlug = Object.fromEntries(providers.map((p) => [p.slug, p.name]));
  const allFieldChanges = flattenFieldChanges(historyBySlug, nameBySlug);
  // The weeks of api/v1/changes.json, changes.xml and changes.atom: the v1 projection of every change.
  const apiV1ChangeWeeks = groupChangesByWeek(projectApiV1Changes(allFieldChanges), { weeks: CHANGES_WINDOW_WEEKS });
  const addedBySlug = Object.fromEntries(providers.filter((p) => p.added).map((p) => [p.slug, p.added]));
  const stateReports = reportMonths(monthEnd).map((m) => ({ ...monthlyReport({ ...m, historyBySlug, addedBySlug }), snapshotDate: m.snapshotDate }));
  const reports = monthlyReports({
    root, site, stateReports, historyBySlug, monthEnd, nameBySlug, notFree,
    changelog: readFileSync(join(root, 'CHANGELOG.md'), 'utf8'),
  });
  // Client configs (LiteLLM proxy + OpenAI SDK) for the verified OpenAI-compatible providers.
  // ADVISORY-007: the deploy builds without running validate.mjs, so the build itself refuses to publish a client config whose key
  // points at a host that is not pinned for it (publishableClientConfigs throws). Nothing of the API is written without it.
  let clientConfigs;
  try {
    clientConfigs = publishableClientConfigs({ version: core.data.version, generated: core.asOf, providers });
  } catch (error) {
    console.error('✗ ' + error.message);
    process.exit(1);
  }
  return {
    ...core,
    today,
    historyBySlug, monthEnd, nameBySlug, allFieldChanges, apiV1ChangeWeeks, stateReports,
    // month -> report model (every month with a month before it), and month -> published report (a content/state/ file).
    stateModels: reports.models,
    publishedReports: reports.published,
    // The feed items of the published reports, oldest month first.
    reportFeed: [...reports.published.values()].map((r) => r.item),
    clientConfigs,
    // Graded on the oldest verified entry at `today` (lib/rules.mjs freshnessBadge): date-relative, never committed.
    freshness: freshnessBadge(providers, today),
  };
}
