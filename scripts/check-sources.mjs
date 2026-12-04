#!/usr/bin/env node
// On-demand external source check: provider docs and claim evidence plus external links in docs/sources.md.
// It writes nothing and is intentionally outside npm test and CI, so a third-party outage never fails a build.
// It obeys robots.txt (scripts/lib/robots.mjs): strict by default; --robots=rfc9309, which the unattended monthly routine passes, reads it
// as RFC 9309 says under the script's own name. No other value is accepted. A source it may not request is person_only, never dead;
// a source whose robots.txt did not answer or answered 5xx was not requested either, and is unreachable (it fails the check).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSources, collectSources, formatReport, isDead } from './lib/check-sources.mjs';
import { robotsModeFromArgs } from './lib/robots-gate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let robotsMode;
try { robotsMode = robotsModeFromArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
const { providers } = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const sourcesMarkdown = readFileSync(join(ROOT, 'docs/sources.md'), 'utf8');
const entries = collectSources(providers, sourcesMarkdown);
const results = await checkSources(entries, { robotsMode });
console.log(formatReport(results));
if (results.some(isDead)) process.exitCode = 1;
