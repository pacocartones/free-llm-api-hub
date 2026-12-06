// web-deploy-trigger.yml rebuilds the website when main differs from the live build in one of WATCHED. That list is
// the set of inputs the website build reads from this repository (docs/architecture.md, "Around the website"), so a
// change to it must be deliberate: update this test, the workflow header and that section together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED = ['data', 'content/state', 'CONTRIBUTING.md', 'CHANGELOG.md', 'CITATION.cff', 'docs/methodology.md', 'derived-fingerprints.json'];

test('web-deploy-trigger.yml watches exactly the inputs the website build reads', () => {
  const text = readFileSync(join(ROOT, '.github/workflows/web-deploy-trigger.yml'), 'utf8');
  const lines = [...text.matchAll(/^\s*WATCHED=\(([^)]*)\)\s*$/gm)];
  assert.equal(lines.length, 1, 'one WATCHED=(…) assignment');
  assert.deepEqual(lines[0][1].trim().split(/\s+/), EXPECTED);
});
