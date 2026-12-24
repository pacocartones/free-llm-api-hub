#!/usr/bin/env node
// Prepare one provider row without weakening the canonical dataset contract.
// The first run writes an intentionally invalid local draft. A later run
// reads the pages the draft quotes and appends the provider, with its quotes in
// data/quotes.json, only after the full production validator accepts both files.
import { DATE_RE, utcToday } from './lib/dates.mjs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORDER, serialize } from './_serialize.mjs';
import { TERMS_FLAG_FIELDS } from './lib/field-checks.mjs';
import { allEntriesFor, mergeRegistry, readText, serializeRegistry } from './lib/quotes-add.mjs';
import { SLUG_RE } from './lib/slug.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FILE = process.env.ADD_PROVIDER_DATA_FILE || join(ROOT, 'data/providers.json');
export const DRAFT_DIR = process.env.ADD_PROVIDER_DRAFT_DIR || join(ROOT, '.freebuff/provider-drafts');
export const FRAGMENT_DIR = process.env.ADD_PROVIDER_FRAGMENT_DIR || join(ROOT, 'changes/unreleased');
const LOCK_STALE_MS = 5 * 60 * 1000;

export const REQUIRED_FIELDS = [
  'category', 'free_type', 'free_tier', 'rate_limits', 'docs_url', 'is_text_llm',
];
export const OPTIONAL_UNKNOWN_FIELDS = [
  'phone_required', 'card_required', 'commercial_ok', 'openai_compatible',
];
export const MISSING_FIELDS = [...REQUIRED_FIELDS, ...OPTIONAL_UNKNOWN_FIELDS];

export function createProvider(slug, name) {
  const values = {
    slug,
    name,
    category: null,
    free_type: null,
    free_tier: null,
    rate_limits: null,
    notes: '',
    best_for: null,
    modalities: [],
    models_free: null,
    expires: null,
    docs_url: '',
    phone_required: null,
    card_required: null,
    commercial_ok: null,
    openai_compatible: null,
    openai_base_url: null,
    is_text_llm: null,
    model_tier: null,
    model_tier_source: null,
    free_limits: null,
    no_expiry: null,
    verified: false,
    last_verified: null,
    last_probed: null,
    probe_status: null,
    data_policy: null,
  };
  return Object.fromEntries(ORDER.filter((key) => key in values).map((key) => [key, values[key]]));
}

/** The changelog fragment the added run writes; the person replaces the placeholder (CONTRIBUTING.md). */
export function fragmentText(name) {
  return `### Added\n\n- ${name}: TODO: replace with one line on what is free.\n`;
}

function writeFragment(fragmentDir, slug, name) {
  const path = join(fragmentDir, `add-${slug}.md`);
  mkdirSync(fragmentDir, { recursive: true });
  try {
    writeFileSync(path, fragmentText(name), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') return { path, existed: true };
    throw error;
  }
  return { path, existed: false };
}

function draftFile(draftDir, slug) {
  return join(draftDir, `${slug}.json`);
}

function missingFields(provider, fields = MISSING_FIELDS) {
  return fields.filter((field) => {
    const value = provider[field];
    return value === null || value === undefined || (typeof value === 'string' && !value.trim());
  });
}

function validationError(path, quotesPath = '') {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts/validate.mjs'), path], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, VALIDATE_PROPOSAL: '1', VALIDATE_QUOTES_FILE: quotesPath },
  });
  if (result.status === 0) return null;
  return `${result.stdout}${result.stderr}`.trim() || `validator exited with status ${result.status}`;
}

function todayUtc() {
  const today = utcToday(process.env.ADD_PROVIDER_TODAY);
  if (!DATE_RE.test(today)) throw new Error('ADD_PROVIDER_TODAY must be YYYY-MM-DD');
  return today;
}

/** The register is the quotes.json next to `dataFile`; `read` reads the page of a quote (the tests pass their own). */
export async function addProvider(dataFile, draftDir, slug, name, { fragmentDir = FRAGMENT_DIR, read = (url) => readText(url) } = {}) {
  const release = acquireDatasetLock(dataFile);
  try {
    return await addProviderLocked(dataFile, draftDir, slug, name, fragmentDir, read);
  } finally {
    release();
  }
}

function acquireDatasetLock(dataFile) {
  const lock = `${dataFile}.add-provider.lock`;
  const token = randomUUID();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lock);
      try {
        writeFileSync(join(lock, 'owner.json'), `${JSON.stringify({
          token,
          pid: process.pid,
          acquired_at: new Date().toISOString(),
        })}\n`, 'utf8');
      } catch (error) {
        rmSync(lock, { recursive: true, force: true });
        throw error;
      }
      return () => {
        try {
          const owner = JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8'));
          if (owner.token === token) rmSync(lock, { recursive: true, force: true });
        } catch {
          // Cleanup is best-effort and must not hide the operation's result.
        }
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let stale = false;
      try {
        stale = Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS;
      } catch (statError) {
        if (statError.code === 'ENOENT') continue;
        throw statError;
      }
      if (!stale) throw new Error('another add-provider process holds the dataset lock');

      const abandoned = `${lock}.stale-${token}`;
      try {
        renameSync(lock, abandoned);
      } catch (renameError) {
        if (renameError.code === 'ENOENT' || renameError.code === 'EEXIST') continue;
        throw renameError;
      }
      rmSync(abandoned, { recursive: true, force: true });
    }
  }
  throw new Error('another add-provider process holds the dataset lock');
}

async function addProviderLocked(dataFile, draftDir, slug, name, fragmentDir, read) {
  const raw = readFileSync(dataFile, 'utf8');
  const data = JSON.parse(raw);
  if (data.providers.some((provider) => provider.slug === slug)) {
    throw new Error(`refusing duplicate slug: ${slug}`);
  }

  mkdirSync(draftDir, { recursive: true });
  const draft = draftFile(draftDir, slug);
  if (!existsSync(draft)) {
    const provider = createProvider(slug, name);
    writeFileSync(draft, `${JSON.stringify(provider, null, 2)}\n`, 'utf8');
    const candidate = structuredClone(data);
    candidate.providers.push(provider);
    const temporary = `${dataFile}.add-provider-${process.pid}.tmp`;
    writeFileSync(temporary, serialize(candidate), 'utf8');
    const error = validationError(temporary);
    unlinkSync(temporary);
    if (!error) {
      unlinkSync(draft);
      throw new Error('safety check failed: the incomplete scaffold unexpectedly passed validation');
    }
    return {
      status: 'draft',
      draft,
      required: missingFields(provider, REQUIRED_FIELDS),
      optionalUnknown: missingFields(provider, OPTIONAL_UNKNOWN_FIELDS),
      error,
    };
  }

  const provider = JSON.parse(readFileSync(draft, 'utf8'));
  if (provider.slug !== slug || provider.name !== name) {
    throw new Error(`draft identity must remain ${slug} (${name})`);
  }
  const unknown = Object.keys(provider).filter((key) => !ORDER.includes(key));
  if (unknown.length) throw new Error(`draft has unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}`);
  const required = missingFields(provider, REQUIRED_FIELDS);
  if (required.length) {
    return {
      status: 'invalid',
      draft,
      required,
      optionalUnknown: missingFields(provider, OPTIONAL_UNKNOWN_FIELDS),
      error: `required fields still missing: ${required.join(', ')}`,
    };
  }

  const today = todayUtc();
  provider.added = today;
  const invalid = (error) => ({
    status: 'invalid',
    draft,
    required: [],
    optionalUnknown: missingFields(provider, OPTIONAL_UNKNOWN_FIELDS),
    error,
  });
  // Read before the pages, like the dataset: whatever another run writes meanwhile is then reported as a change, below.
  const quotesFile = join(dirname(dataFile), 'quotes.json');
  const rawQuotes = readFileSync(quotesFile, 'utf8');
  const { entries, problems } = await allEntriesFor(provider, read, { today });
  if (problems.length) {
    return invalid([
      ...problems.map((problem) => `- ${problem}`),
      'Copy each quote as its page spells it. If a page cannot be read this way, or the quote needs --lang or --passage-url, leave that fact out of the draft and add it once the provider is in (docs/tutorial-first-provider.md, Step 3).',
    ].join('\n'));
  }

  const candidate = structuredClone(data);
  candidate.providers.push(provider);
  const registry = JSON.parse(rawQuotes);
  // The provider is new, so an entry with its slug is left from a run that was killed between the two renames below.
  registry.entries = registry.entries.filter((entry) => entry.slug !== slug);
  const temporary = `${dataFile}.add-provider-${process.pid}.tmp`;
  const temporaryQuotes = `${quotesFile}.add-provider-${process.pid}.tmp`;
  try {
    writeFileSync(temporary, serialize(candidate), 'utf8');
    writeFileSync(temporaryQuotes, serializeRegistry(mergeRegistry(registry, candidate, slug, entries)), 'utf8');
    const error = validationError(temporary, temporaryQuotes);
    if (error) return invalid(error);
    if (readFileSync(dataFile, 'utf8') !== raw || readFileSync(quotesFile, 'utf8') !== rawQuotes) {
      throw new Error('providers.json or quotes.json changed while the draft was being validated; retry');
    }
    renameSync(temporaryQuotes, quotesFile);
    try {
      renameSync(temporary, dataFile);
    } catch (renameError) {
      writeFileSync(quotesFile, rawQuotes, 'utf8');
      throw renameError;
    }
  } finally {
    rmSync(temporary, { force: true });
    rmSync(temporaryQuotes, { force: true });
  }
  unlinkSync(draft);
  const fragment = writeFragment(fragmentDir, slug, name);
  return { status: 'added', draft, provider, quotes: entries.length, fragment, required: [], optionalUnknown: [] };
}

function displayPath(path) {
  const rel = relative(ROOT, path);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split('\\').join('/') : path;
}

export function nextSteps(provider, fragment) {
  const { slug } = provider;
  const steps = [
    `In ${fragment}, replace the placeholder with one line on what is free; once the pull request is open, end the entry with (#<number>).`,
  ];
  if (!TERMS_FLAG_FIELDS.every((field) => field in provider)) {
    steps.push(`Read the provider's terms and record ${TERMS_FLAG_FIELDS.join(' and ')}, each with its field_checks entry; if you cannot read them, leave both out and add '${slug}' to TERMS_PENDING in scripts/terms-flags.test.mjs.`);
  }
  steps.push(
    `If you add a quote to the entry from now on, register it: npm run quotes:add -- ${slug} --field <flag>, or without --field for data_policy (docs/tutorial-first-provider.md, Step 3).`,
    'Run npm run validate and npm test.',
    `Commit only the files you edited: data/providers.json, ${fragment} and, if they changed, data/quotes.json, scripts/terms-flags.test.mjs and scripts/lib/key-hosts.mjs; nothing generated (CONTRIBUTING.md).`,
  );
  return ['next steps:', ...steps.map((step, i) => `  ${i + 1}. ${step}`)];
}

function usage() {
  console.error('usage: npm run add-provider -- <slug> "<Name>"');
  return 2;
}

export async function main(args = process.argv.slice(2)) {
  if (args.length !== 2) return usage();
  const [slug, rawName] = args;
  const name = rawName.trim();
  if (!SLUG_RE.test(slug)) {
    console.error('slug must be lowercase kebab-case (for example: acme-ai)');
    return 2;
  }
  if (!name) {
    console.error('name must not be empty');
    return 2;
  }
  if (!existsSync(FILE)) {
    console.error(`missing dataset: ${FILE}`);
    return 1;
  }

  let result;
  try {
    result = await addProvider(FILE, DRAFT_DIR, slug, name);
  } catch (error) {
    console.error(error.message);
    return error.message.startsWith('refusing duplicate slug:') ? 2 : 1;
  }
  if (result.status === 'added') {
    console.log(`added ${slug} (${name}) to data/providers.json`);
    if (result.quotes) console.log(`quotes registered in data/quotes.json: ${result.quotes}`);
    const fragment = displayPath(result.fragment.path);
    console.log(result.fragment.existed
      ? `changelog fragment already exists, left unchanged: ${fragment}`
      : `changelog fragment written: ${fragment}`);
    for (const line of nextSteps(result.provider, fragment)) console.log(line);
    return 0;
  }

  console.error(result.error);
  console.log(`${result.status === 'draft' ? 'draft written' : 'draft remains'}: ${result.draft}`);
  if (result.required.length) console.log(`required fields to complete: ${result.required.join(', ')}`);
  if (result.optionalUnknown.length) console.log(`optional facts that may remain unknown: ${result.optionalUnknown.join(', ')}`);
  console.log('validation failed as expected; complete the draft and run the same command again');
  console.log('data/providers.json and data/quotes.json were not changed');
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main());
