#!/usr/bin/env node
// On-demand check that OpenCode still accepts the opencode.json this repository generates (scripts/lib/opencode-schema-check.mjs).
// It builds the file in memory from data/providers.json (no site build), fetches OpenCode's published schema and validates it.
// It writes nothing and is outside npm test and CI; the monthly routine runs it. It obeys robots.txt like check-sources: strict by
// default, --robots=rfc9309 (what the monthly routine passes) reads it as RFC 9309 says under the script's own name. A schema it may
// not request is person_only and does not fail the check; a schema it could not fetch, or that rejects the file, fails it.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { opencodeConfig } from './lib/opencode-config.mjs';
import { checkOpencodeSchema, formatReport, isFailure } from './lib/opencode-schema-check.mjs';
import { robotsModeFromArgs } from './lib/robots-gate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let robotsMode;
try { robotsMode = robotsModeFromArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
const { providers } = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const config = opencodeConfig({ providers });
const result = await checkOpencodeSchema({ config, mode: robotsMode });
console.log(formatReport(result, { providers: Object.keys(config.providers).length }));
if (isFailure(result)) process.exitCode = 1;
