#!/usr/bin/env node
// `npm run repo-docs`: writes the committed public files generated from the data — the README regions, docs/schema.md,
// docs/api.md (its examples), docs/comparison-dimensions.md (its flag gaps), CITATION.cff, the root badge-verified.json,
// collections/*.md with collections/README.md and docs/credit-programs.md (its tables). It reads data/ only (no git, no
// clock); the code is in lib/repo-docs-outputs.mjs.
//
//   node scripts/repo-docs.mjs

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreInputs } from './lib/dataset-inputs.mjs';
import { writeRepoDocs } from './lib/repo-docs-outputs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
try {
  const written = writeRepoDocs(ROOT, coreInputs({ root: ROOT }));
  console.log(`Repository docs: ${written.length} files written.`);
} catch (error) {
  console.error('✗ repo-docs: ' + error.message);
  process.exit(1);
}
