// external_ids: a provider's id in the catalogs routers and gateways join this dataset with (models.dev, LiteLLM).
// Every value is checked against the newest committed snapshot of its catalog in data/external-catalogs/, so CI never
// touches the network. A snapshot is `<key>-<YYYY-MM-DD>.json`; scripts/external-catalogs.mjs writes a new one by hand.
// How old the newest snapshot is does not matter here: a refresh is a person's job, never a CI failure.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EXTERNAL_CATALOGS = {
  models_dev: {
    source: 'https://models.dev/api.json',
    what: 'Sorted top-level provider ids of the source file.',
  },
  litellm: {
    source: 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json',
    what: 'Sorted distinct litellm_provider values of the source file (its sample_spec entry excluded).',
  },
};

export const CATALOG_DIR = 'data/external-catalogs';
const FILE_RE = /^([a-z_]+)-(\d{4}-\d{2}-\d{2})\.json$/;

/**
 * The newest snapshot of each catalog in `dir`, as { key: { file, fetched, ids: Set } }, and the errors of the files read.
 * A catalog with no snapshot is absent from `snapshots`.
 */
export function readCatalogSnapshots(dir) {
  const snapshots = {};
  const errors = [];
  if (!existsSync(dir)) return { snapshots, errors };
  const newest = {};
  for (const file of readdirSync(dir).sort()) {
    const m = FILE_RE.exec(file);
    if (!m || !Object.hasOwn(EXTERNAL_CATALOGS, m[1])) {
      errors.push(`${CATALOG_DIR}/${file}: a snapshot is named <${Object.keys(EXTERNAL_CATALOGS).join('|')}>-<YYYY-MM-DD>.json`);
      continue;
    }
    newest[m[1]] = { file, date: m[2] }; // sorted names: the last one of a catalog is its newest
  }
  for (const [key, { file, date }] of Object.entries(newest)) {
    const where = `${CATALOG_DIR}/${file}`;
    let snap;
    try {
      snap = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      errors.push(`${where}: ${e.message}`);
      continue;
    }
    const ids = snap?.ids;
    const ok = snap?.catalog === key
      && snap.source === EXTERNAL_CATALOGS[key].source
      && snap.fetched === date
      && Array.isArray(ids) && ids.length > 0
      && ids.every((id, i) => typeof id === 'string' && id.length > 0 && (i === 0 || ids[i - 1] < id));
    if (!ok) {
      errors.push(`${where}: expected { catalog: "${key}", source: "${EXTERNAL_CATALOGS[key].source}", fetched: "${date}", ids: [sorted, distinct, non-empty strings] }`);
      continue;
    }
    snapshots[key] = { file: where, fetched: date, ids: new Set(ids) };
  }
  return { snapshots, errors };
}

/** The errors of one provider's external_ids against the newest snapshots. An omitted key is never an error. */
export function externalIdErrors(provider, snapshots) {
  const ext = provider?.external_ids;
  if (ext == null || typeof ext !== 'object') return [];
  const errors = [];
  for (const [key, value] of Object.entries(ext)) {
    if (!Object.hasOwn(EXTERNAL_CATALOGS, key) || typeof value !== 'string') continue; // the schema reports these
    const snap = snapshots[key];
    if (!snap) {
      errors.push(`${provider.slug}: external_ids.${key} is set but ${CATALOG_DIR}/ has no ${key} snapshot to check it against`);
    } else if (!snap.ids.has(value)) {
      errors.push(`${provider.slug}: external_ids.${key} "${value}" is not in ${snap.file} (omit the key when no catalog id matches)`);
    }
  }
  return errors;
}

/** The sorted, distinct ids of a catalog's source file, parsed: what a snapshot of `key` keeps. */
export function catalogIds(key, json) {
  if (json == null || typeof json !== 'object' || Array.isArray(json)) throw new Error(`${key}: the source is not a JSON object`);
  const ids = key === 'models_dev'
    ? Object.keys(json)
    : Object.entries(json).filter(([name, v]) => name !== 'sample_spec' && typeof v?.litellm_provider === 'string').map(([, v]) => v.litellm_provider);
  const sorted = [...new Set(ids.filter((id) => id.length > 0))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!sorted.length) throw new Error(`${key}: no ids found in the source`);
  return sorted;
}

/** A snapshot file of `key`, as it is committed: `<key>-<fetched>.json`, two-space JSON with one id per line. */
export function snapshotFile(key, fetched, ids) {
  const { source, what } = EXTERNAL_CATALOGS[key];
  return { name: `${key}-${fetched}.json`, text: `${JSON.stringify({ catalog: key, source, fetched, what, ids }, null, 2)}\n` };
}
