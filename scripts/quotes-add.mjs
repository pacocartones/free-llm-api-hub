#!/usr/bin/env node
// npm run quotes:add -- <slug> [--lang <code>] [--passage-url "<passage>=<page address>"]...
// npm run quotes:add -- <slug> --field <flag>|free_limits [--lang <code>]
// npm run quotes:add -- <slug> --speed [--lang <code>]
// npm run quotes:add -- <slug> --no-expiry [--lang <code>]
//
// After you write the data_policy row of a provider (its quote, source and note), this reads the source page in its language and writes the
// entries of that provider in data/quotes.json: the sentence, each phrase of the note between « », and the absence check if the note says
// something about the whole page. With --field, it writes instead the sentence of a stated field_checks entry (phone_required,
// card_required, commercial_ok, openai_compatible, multi_account_forbidden, limit_circumvention_forbidden or free_limits), read on its first
// source; when that field is not stated (no entry, or source_silent, needs_account or sources_disagree), it reads no page and removes its
// sentence. data_policy is refused: its sentence is the one of the row, written without --field.
// With --speed, it writes the quote of every published_speed entry of the provider, each read on its source. With --no-expiry, it writes
// the quote of its no_expiry, read on its source. When the data_policy, published_speed or no_expiry is gone (absent or null), the same
// command reads no page and removes its entries. It writes the day, the hash and the method; you never
// type them. It changes nothing else. If something is not on the page it says what and writes nothing.
import { utcToday } from './lib/dates.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { quoteErrors } from './lib/quotes.mjs';
import { entriesFor, fieldEntriesFor, speedEntriesFor, noExpiryEntriesFor, mergeRegistry, readText, serializeRegistry } from './lib/quotes-add.mjs';
import { CHECKABLE_FIELDS } from './lib/field-checks.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const usage = 'usage: npm run quotes:add -- <slug> [--lang <code>] [--passage-url "<passage>=<address>"] | <slug> --field <flag>|free_limits [--lang <code>] | <slug> --speed [--lang <code>] | <slug> --no-expiry [--lang <code>]';
let slug = null; let lang = 'en'; let field = null; let speed = false; let noExpiry = false;
const passageUrls = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--passage-url') {
    const v = args[++i] || ''; const at = v.lastIndexOf('=');
    if (at <= 0) { console.error(usage); process.exit(2); }
    passageUrls[v.slice(0, at)] = v.slice(at + 1);
  } else if (a === '--field') {
    field = args[++i] || '';
    if (field === 'data_policy') { console.error('data_policy has no field sentence: its quote goes in data_policy.quote, registered with npm run quotes:add -- <slug>'); process.exit(2); }
    if (!CHECKABLE_FIELDS.includes(field)) { console.error(usage); process.exit(2); }
  } else if (a === '--speed') {
    speed = true;
  } else if (a === '--no-expiry') {
    noExpiry = true;
  } else if (a === '--lang') {
    lang = args[++i] || '';
  } else if (a.startsWith('--') || slug) { console.error(usage); process.exit(2); }
  else slug = a;
}
if (!slug || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(lang)) { console.error(usage); process.exit(2); }

const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
const registry = JSON.parse(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8'));
const p = data.providers.find((x) => x.slug === slug);
if ([speed, field, noExpiry, Object.keys(passageUrls).length].filter(Boolean).length > 1) { console.error(usage); process.exit(2); }
if (!p) { console.error(`${slug}: no provider with that slug in data/providers.json`); process.exit(2); }

const today = utcToday();
const read = (u) => readText(u, undefined, lang);
const { entries, problems } = noExpiry
  ? await noExpiryEntriesFor(slug, p.no_expiry, read, { today, lang })
  : speed
  ? await speedEntriesFor(slug, p.published_speed, read, { today, lang })
  : field
  ? await fieldEntriesFor(slug, field, (p.field_checks || {})[field], read, { today, lang })
  : await entriesFor(slug, p.data_policy || {}, read, { today, passageUrls, lang });
if (problems.length) { console.error(problems.map((x) => `- ${x}`).join('\n')); console.error('nothing was written'); process.exit(1); }
const next = mergeRegistry(registry, data, slug, entries, { field, speed, noExpiry });
// Only the problems of what this run writes stop it: the whole entry of the provider, or with a flag that part of it. The rest (rows and
// flags of the same pull request still waiting for their own run) is counted here and listed by npm test. A problem that names no entry
// ("quotes.json: ...") stops a run without a flag.
const fieldId = field && `${slug}.${field}.sentence`;
const all = quoteErrors(data, next);
const errors = all.filter((e) => (noExpiry ? e.includes(`${slug}.no_expiry.`)
  : speed ? e.includes(`${slug}.speed.`) || e.includes(`${slug}: the quote of published_speed`) || e.includes(`${slug}: the speed_quote`)
  : field ? e.includes(fieldId) || e.includes(`${slug}: the quote of field_checks.${field} `)
  : [`${slug}: `, `quotes.json ${slug}.`, 'quotes.json: '].some((start) => e.startsWith(start))));
if (errors.length) { console.error(errors.map((x) => `- ${x}`).join('\n')); console.error('nothing was written'); process.exit(1); }
writeFileSync(join(ROOT, 'data/quotes.json'), serializeRegistry(next));
if (all.length) console.log(`${all.length} other problem${all.length === 1 ? '' : 's'} in data/quotes.json, for npm test to list`);
if (!entries.length) {
  // The value has no quote (any more), so what the register still had for it is gone.
  const name = noExpiry ? 'no_expiry' : speed ? 'published_speed' : field ? `field_checks.${field}` : 'data_policy';
  const gone = registry.entries.filter((e) => !next.entries.includes(e)).map((e) => e.id);
  console.log(`${slug}: ${name} has no quote to register: ${gone.length ? `${gone.join(', ')} removed from` : 'nothing to remove from'} data/quotes.json (no page read)`);
  console.log('now run: npm test');
  process.exit(0);
}
console.log(`${slug}: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} written to data/quotes.json (${entries.map((e) => e.kind).join(', ')}), read on ${today}`);
console.log('now run: npm test');
