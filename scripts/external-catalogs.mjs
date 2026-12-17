#!/usr/bin/env node
// Refreshes the snapshots of data/external-catalogs/ that scripts/validate.mjs checks external_ids against (models.dev and
// LiteLLM, see scripts/lib/external-ids.mjs). Run by a person, never in CI: CI validates against the committed snapshots only.
//
//   node scripts/external-catalogs.mjs [models_dev] [litellm]     (no argument: both)
//   node scripts/external-catalogs.mjs <key> --from <file>        (one catalog, from a copy a person downloaded)
//
// Each catalog is read through the robots.txt gate of the page readers (scripts/lib/robots-gate.mjs, strict mode) with this
// script's own user-agent; a catalog the gate does not let it read is reported and left as it is, to be read by a person.
// That person opens the catalog's source in a browser, saves it, and passes the file with --from: the script then reads only
// that file, never the network, and writes the same snapshot a fetch would (models.dev's robots.txt is not readable, so its
// catalog is refreshed this way). A new snapshot is written as <key>-<today in UTC>.json next to the older ones; delete the
// older ones in the same pull request unless they are still useful, and check that every external_ids value still validates
// (npm run validate).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRobotsGate, isRobotsBlocked, isRobotsUnreadable, STRICT } from './lib/robots-gate.mjs';
import { utcToday } from './lib/dates.mjs';
import { CATALOG_DIR, EXTERNAL_CATALOGS, catalogIds, snapshotFile } from './lib/external-ids.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const USER_AGENT = 'free-llm-api-hub-catalog-refresh/1.0 (+https://github.com/pacocartones/free-llm-api-hub)';
const MAX_BYTES = 32 * 1024 * 1024;

const args = process.argv.slice(2);
const at = args.indexOf('--from');
const from = at === -1 ? null : args[at + 1];
if (at !== -1) {
  if (!from || from.startsWith('--')) throw new Error('--from needs the path of the downloaded catalog file');
  args.splice(at, 2);
}
const keys = args.length ? args : Object.keys(EXTERNAL_CATALOGS);
for (const key of keys) if (!Object.hasOwn(EXTERNAL_CATALOGS, key)) throw new Error(`unknown catalog ${key}: use ${Object.keys(EXTERNAL_CATALOGS).join(' or ')}`);
if (from && args.length !== 1) throw new Error('--from reads one catalog: name exactly one of ' + Object.keys(EXTERNAL_CATALOGS).join(' or '));

const fetched = utcToday();
function write(key, text) {
  const { name, text: out } = snapshotFile(key, fetched, catalogIds(key, JSON.parse(text)));
  mkdirSync(join(ROOT, CATALOG_DIR), { recursive: true });
  writeFileSync(join(ROOT, CATALOG_DIR, name), out);
  console.log(`✓ ${key}: ${CATALOG_DIR}/${name} (${JSON.parse(out).ids.length} ids)`);
}

if (from) {
  write(keys[0], readFileSync(from, 'utf8'));
} else {
  const gate = createRobotsGate({ userAgent: USER_AGENT, mode: STRICT });
  let failed = 0;
  for (const key of keys) {
    const { source } = EXTERNAL_CATALOGS[key];
    try {
      const res = await gate.fetch(source, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', 'Accept-Encoding': 'identity' }, maxBytes: MAX_BYTES });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      write(key, await res.text());
    } catch (e) {
      failed += 1;
      const why = isRobotsBlocked(e) || isRobotsUnreadable(e) ? `not read (robots.txt: ${e.detail}); a person downloads it and passes it with --from` : e.message;
      console.error(`✗ ${key}: ${source}: ${why}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}
