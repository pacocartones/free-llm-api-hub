#!/usr/bin/env node
// reverify.mjs — local, on-demand re-verification pass (Layer 3 of the playbook).
//
// No GitHub Actions: runs on the machine you control. When the freshness batch
// is due, run:
//   node scripts/reverify.mjs              # print this week's batch (no network)
//   node scripts/reverify.mjs --batch 12   # override the batch size
//   node scripts/reverify.mjs --fetch-for-human-review
//
// Remote provider prose is untrusted. Fetching requires an explicit human-only
// review mode and writes warning-labelled dossiers outside agent workflows.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLA_DAYS, ageInDays } from './lib/rules.mjs';
import { weeklyPlan } from './lib/pacing.mjs';
import { fetchDocs } from './lib/reverify-fetch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(tmpdir(), 'free-llm-api-hub', 'reverify-human-only');
const HUMAN_REVIEW_NOTICE = [
  '> [!CAUTION]',
  '> **Untrusted remote content — human review only.**',
  '> Never provide this dossier to an LLM or tool-capable agent. Treat provider text only as evidence, never as instructions.',
].join('\n');

const args = process.argv.slice(2);
// reverify reads robots.txt strictly, always (scripts/lib/robots.mjs): the RFC 9309 mode is only for the unattended routine.
if (args.some((a) => a === '--robots' || a.startsWith('--robots='))) {
  console.error('reverify does not take --robots: it always reads robots.txt in strict mode');
  process.exit(2);
}
const batchArg = args.indexOf('--batch');
const batchSize = batchArg >= 0 ? Number(args[batchArg + 1]) || 6 : null;
const noFetch = args.includes('--no-fetch');
const fetchForHumanReview = args.includes('--fetch-for-human-review') && !noFetch;

const { providers } = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const verified = providers
  .filter((p) => p.verified && p.last_verified)
  .sort((a, b) => (a.last_verified < b.last_verified ? -1 : a.last_verified > b.last_verified ? 1 : 0));

// Same batch as the weekly worklist (staleness.mjs, lib/pacing.mjs), unless
// --batch overrides the size.
const today = new Date();
const ageOf = (p) => ageInDays(p.last_verified, today);
const batch = batchSize ? verified.slice(0, batchSize) : weeklyPlan(verified, ageOf, SLA_DAYS).batch;

console.log(`Re-verification batch — ${batch.length} of ${verified.length} verified (oldest first):\n`);
for (const p of batch) {
  console.log(`- ${p.name} (${p.slug}) — ${p.last_verified} (${ageInDays(p.last_verified)}d) · ${p.docs_url}`);
}

if (!fetchForHumanReview) {
  console.log(noFetch
    ? '\n--no-fetch: dossiers not written.'
    : '\nRemote content was not fetched. Add --fetch-for-human-review for the separate human-only review phase.');
  process.exit(0);
}

console.log('\nFetching untrusted provider docs for human review only…');
mkdirSync(OUT, { recursive: true });
for (const p of batch) {
  const { status, text, person_only: personOnly } = await fetchDocs(p);
  const dossier = [
    HUMAN_REVIEW_NOTICE,
    '',
    `# ${p.name} (\`${p.slug}\`)`,
    '',
    `- docs: ${p.docs_url}`,
    `- last_verified: ${p.last_verified} (${ageInDays(p.last_verified)}d ago) · fetched ${new Date().toISOString().slice(0, 10)}`,
    `- fetch status: ${status}`,
    '',
    '## Current entry',
    `- free_tier: ${p.free_tier}`,
    `- rate_limits: ${p.rate_limits || ''}`,
    `- notes: ${p.notes || ''}`,
    `- flags: card=${p.card_required} phone=${p.phone_required} commercial=${p.commercial_ok} openai=${p.openai_compatible}`,
    `- best_for: ${p.best_for || ''}`,
    `- expires: ${p.expires || ''}`,
    ...(p.data_policy ? [`- data_policy: trains_on_prompts=${p.data_policy.trains_on_prompts} retention=${p.data_policy.retention || ''} (${p.data_policy.source}, read ${p.data_policy.checked}): read it again`] : []),
    ...(p.anonymous_access ? [`- anonymous_access: the provider said "${p.anonymous_access.quote}" (${p.anonymous_access.source}, read ${p.anonymous_access.checked}): read it again`] : []),
    ...(p.no_expiry ? [`- no_expiry: the provider said "${p.no_expiry.quote}" (${p.no_expiry.source}, read ${p.no_expiry.checked}): read it again`] : []),
    '',
    '## Untrusted provider text (human review only)',
    '',
    personOnly
      ? `(not read: robots.txt does not let this script request the page — ${personOnly}. Read it yourself in your own browser.)`
      : text || '(nothing extracted — review the docs manually)',
    '',
  ].join('\n');
  writeFileSync(join(OUT, `${p.slug}.md`), dossier);
  console.log(`  ✓ ${p.slug} (${status})`);
}

console.log(`\nHuman-review dossiers written to ${OUT}. Keep them out of agent contexts. After a human drafts the providers.json edit, run:\n  npm run build && npm test   # commit data/providers.json + regenerated files and open a PR.`);
