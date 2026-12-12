// Every snapshot in data/external-catalogs/ is third-party material, so
// THIRD_PARTY.md must carry a table row for it and a notice section for the
// project it came from. Without this check a new snapshot can land with no
// credit at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CATALOG_DIR = path.join(ROOT, 'data', 'external-catalogs');
const NOTICES = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY.md'), 'utf8');

function snapshots() {
  return fs
    .readdirSync(CATALOG_DIR)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const body = JSON.parse(fs.readFileSync(path.join(CATALOG_DIR, name), 'utf8'));
      const match = /^(.*)-(\d{4}-\d{2}-\d{2})\.json$/.exec(name);
      assert.ok(match, `${name}: a snapshot is named <catalog>-<date>.json`);
      return { name, catalog: match[1], source: body.source };
    });
}

test('THIRD_PARTY.md has a row for every catalog snapshot', () => {
  const missing = snapshots()
    .filter(({ catalog }) => !NOTICES.includes(`data/external-catalogs/${catalog}-<date>.json`))
    .map(({ name }) => name);
  assert.deepEqual(missing, [], 'snapshots with no row in THIRD_PARTY.md');
});

test('every GitHub source of a snapshot has its notice section', () => {
  const missing = snapshots()
    .map(({ source }) => /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\//.exec(source || ''))
    .filter(Boolean)
    .map((match) => match[1])
    .filter((repo) => !NOTICES.includes(`### ${repo}`));
  assert.deepEqual([...new Set(missing)], [], 'sources with no notice section');
});
