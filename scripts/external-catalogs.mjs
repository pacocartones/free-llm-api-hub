#!/usr/bin/env node
// Refreshes the snapshots of data/external-catalogs/ that scripts/validate.mjs checks external_ids against (models.dev and
// LiteLLM, see scripts/lib/external-ids.mjs). Run by a person, never in CI: CI validates against the committed snapshots only.
//
//   node scripts/external-catalogs.mjs [models_dev] [litellm]     (no argument: both)
//
// Each catalog is read through the robots.txt gate of the page readers (scripts/lib/robots-gate.mjs, strict mode) with this
// script's own user-agent; a catalog the gate does not let it read is reported and left as it is, to be read by a person. A new
// snapshot is written as <key>-<today in UTC>.json next to the older ones; delete the older ones in the same pull request
// unless they are still useful, and check that every external_ids value still validates (npm run validate).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRobotsGate, isRobotsBlocked, isRobotsUnreadable, STRICT } from './lib/robots-gate.mjs';
import { utcToday } from './lib/dates.mjs';
import { CATALOG_DIR, EXTERNAL_CATALOGS, catalogIds, snapshotFile } from './lib/external-ids.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const USER_AGENT = 'free-llm-api-hub-catalog-refresh/1.0 (+https://github.com/pacocartones/free-llm-api-hub)';
const MAX_BYTES = 32 * 1024 * 1024;

const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(EXTERNAL_CATALOGS);
for (const key of keys) if (!Object.hasOwn(EXTERNAL_CATALOGS, key)) throw new Error(`unknown catalog ${key}: use ${Object.keys(EXTERNAL_CATALOGS).join(' or ')}`);

const gate = createRobotsGate({ userAgent: USER_AGENT, mode: STRICT });
const fetched = utcToday();
let failed = 0;
for (const key of keys) {
  const { source } = EXTERNAL_CATALOGS[key];
  try {
    const res = await gate.fetch(source, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', 'Accept-Encoding': 'identity' }, maxBytes: MAX_BYTES });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { name, text } = snapshotFile(key, fetched, catalogIds(key, JSON.parse(await res.text())));
    mkdirSync(join(ROOT, CATALOG_DIR), { recursive: true });
    writeFileSync(join(ROOT, CATALOG_DIR, name), text);
    console.log(`✓ ${key}: ${CATALOG_DIR}/${name} (${JSON.parse(text).ids.length} ids)`);
  } catch (e) {
    failed += 1;
    const why = isRobotsBlocked(e) || isRobotsUnreadable(e) ? `not read (robots.txt: ${e.detail}); a person reads it` : e.message;
    console.error(`✗ ${key}: ${source}: ${why}`);
  }
}
process.exitCode = failed ? 1 : 0;
