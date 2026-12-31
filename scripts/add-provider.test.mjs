import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTmpDir } from './lib/tmp.mjs';
import { fragmentErrors } from './lib/changelog-fragments.mjs';
import { quoteErrors } from './lib/quotes.mjs';
import { addProvider, nextSteps } from './add-provider.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/add-provider.mjs');
// Today in UTC: every committed date is on or before it. (`generated` is the release stamp and may be older.)
const TODAY = new Date().toISOString().slice(0, 10);
const RELEASE_STAMP = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8')).generated;

function workspace() {
  const dir = makeTmpDir('add-provider-');
  const dataFile = join(dir, 'providers.json');
  const draftDir = join(dir, 'drafts');
  const fragmentDir = join(dir, 'unreleased');
  const quotesFile = join(dir, 'quotes.json');
  copyFileSync(join(ROOT, 'data/providers.json'), dataFile);
  copyFileSync(join(ROOT, 'data/quotes.json'), quotesFile);
  return { dataFile, quotesFile, draftDir, fragmentDir };
}

function run({ dataFile, draftDir, fragmentDir }, slug, name) {
  const result = spawnSync(process.execPath, [SCRIPT, slug, name], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      ADD_PROVIDER_DATA_FILE: dataFile,
      ADD_PROVIDER_DRAFT_DIR: draftDir,
      ADD_PROVIDER_FRAGMENT_DIR: fragmentDir,
      ADD_PROVIDER_TODAY: TODAY,
      VALIDATE_TODAY: TODAY,
    },
  });
  return { ...result, output: `${result.stdout}${result.stderr}` };
}

function draftPath(work, slug) {
  return join(work.draftDir, `${slug}.json`);
}

function fragmentPath(work, slug) {
  return join(work.fragmentDir, `add-${slug}.md`);
}

function completeDraft(work, slug, overrides = {}) {
  const path = draftPath(work, slug);
  const draft = JSON.parse(readFileSync(path, 'utf8'));
  Object.assign(draft, {
    category: 'ongoing',
    free_type: 'perpetual',
    free_tier: '10 requests per minute',
    rate_limits: '10 requests/minute',
    modalities: ['text'],
    docs_url: 'https://example.com/docs',
    is_text_llm: true,
    ...overrides,
  });
  writeFileSync(path, `${JSON.stringify(draft, null, 2)}\n`);
}

test('add-provider keeps an invalid scaffold as a local draft, then appends it once after validation', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');

  const scaffold = run(work, 'example-ai', 'Example AI');
  assert.equal(scaffold.status, 1, scaffold.output);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);
  assert.ok(existsSync(draftPath(work, 'example-ai')), 'the editable draft must remain on disk');
  assert.match(scaffold.output, /draft .*example-ai\.json/i);
  assert.match(scaffold.output, /required fields to complete: category, free_type, free_tier, rate_limits, docs_url, is_text_llm/);
  assert.match(scaffold.output, /optional facts that may remain unknown: phone_required, card_required, commercial_ok, openai_compatible/);
  assert.match(scaffold.output, /validation failed/i);

  const draft = JSON.parse(readFileSync(draftPath(work, 'example-ai'), 'utf8'));
  assert.equal(draft.slug, 'example-ai');
  assert.equal(draft.name, 'Example AI');
  assert.equal(draft.verified, false);
  assert.equal(draft.last_verified, null);
  assert.equal(draft.category, null);
  assert.equal(draft.free_type, null);
  assert.equal(draft.free_tier, null);
  assert.equal(draft.rate_limits, null);
  assert.equal(draft.is_text_llm, null);

  completeDraft(work, 'example-ai');
  const add = run(work, 'example-ai', 'Example AI');
  assert.equal(add.status, 0, add.output);
  assert.match(add.output, /added example-ai \(Example AI\)/);
  assert.equal(existsSync(draftPath(work, 'example-ai')), false);

  const raw = readFileSync(work.dataFile, 'utf8');
  const provider = JSON.parse(raw).providers.at(-1);
  assert.equal(provider.slug, 'example-ai');
  assert.ok(raw.indexOf('"slug"') < raw.indexOf('"name"'));
  assert.ok(raw.lastIndexOf('"category"') < raw.lastIndexOf('"verified"'));

  const duplicate = run(work, 'example-ai', 'Example AI');
  assert.equal(duplicate.status, 2, duplicate.output);
  assert.match(duplicate.output, /refusing duplicate slug/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), raw);
});

test('add-provider never installs a draft whose category contradicts its free type', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');
  run(work, 'category-clash', 'Category Clash');
  completeDraft(work, 'category-clash', { category: 'trial' });

  const result = run(work, 'category-clash', 'Category Clash');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /belongs in category "ongoing"/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);
  assert.ok(existsSync(draftPath(work, 'category-clash')));
});

test('add-provider never installs an incomplete draft marked verified', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');
  run(work, 'false-verification', 'False Verification');
  completeDraft(work, 'false-verification', { verified: true });

  const result = run(work, 'false-verification', 'False Verification');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /last_verified/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);
  assert.ok(existsSync(draftPath(work, 'false-verification')));
});

test('add-provider runs cross-dataset slug checks before replacing providers.json', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');
  run(work, 'github-copilot-free', 'Not A Provider');
  completeDraft(work, 'github-copilot-free');

  const result = run(work, 'github-copilot-free', 'Not A Provider');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /shares its slug with a provider/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);
  assert.ok(existsSync(draftPath(work, 'github-copilot-free')));
});

test('add-provider requires core facts but accepts unknown tri-state facts', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');
  run(work, 'required-facts', 'Required Facts');
  completeDraft(work, 'required-facts', { docs_url: '   ' });

  const missing = run(work, 'required-facts', 'Required Facts');
  assert.equal(missing.status, 1, missing.output);
  assert.match(missing.output, /required fields still missing: docs_url/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);

  completeDraft(work, 'required-facts');
  const added = run(work, 'required-facts', 'Required Facts');
  assert.equal(added.status, 0, added.output);
  const provider = JSON.parse(readFileSync(work.dataFile, 'utf8')).providers.at(-1);
  for (const field of ['phone_required', 'card_required', 'commercial_ok', 'openai_compatible']) {
    assert.equal(provider[field], null, `${field} may remain unknown`);
  }
});

test('add-provider stamps added, and leaves the release stamp generated alone, before validating a provider verified today', () => {
  const work = workspace();
  run(work, 'verified-today', 'Verified Today');
  completeDraft(work, 'verified-today', {
    verified: true,
    last_verified: TODAY,
  });

  const result = run(work, 'verified-today', 'Verified Today');
  assert.equal(result.status, 0, result.output);
  const data = JSON.parse(readFileSync(work.dataFile, 'utf8'));
  assert.equal(data.generated, RELEASE_STAMP, 'generated moves only with a release');
  assert.equal(data.providers.at(-1).added, TODAY);
  assert.equal(data.providers.at(-1).last_verified, TODAY);
});

test('add-provider refuses an active repository lock and recovers a stale one', () => {
  const work = workspace();
  const before = readFileSync(work.dataFile, 'utf8');
  run(work, 'locked-provider', 'Locked Provider');
  completeDraft(work, 'locked-provider');
  const lock = `${work.dataFile}.add-provider.lock`;
  mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), `${JSON.stringify({ pid: process.pid, acquired_at: new Date().toISOString() })}\n`);

  const blocked = run(work, 'locked-provider', 'Locked Provider');
  assert.equal(blocked.status, 1, blocked.output);
  assert.match(blocked.output, /another add-provider process holds the dataset lock/);
  assert.equal(readFileSync(work.dataFile, 'utf8'), before);
  assert.ok(existsSync(draftPath(work, 'locked-provider')));

  const old = new Date(Date.now() - 10 * 60 * 1000);
  utimesSync(lock, old, old);
  const recovered = run(work, 'locked-provider', 'Locked Provider');
  assert.equal(recovered.status, 0, recovered.output);
  assert.equal(existsSync(lock), false, 'the recovered lock must be cleaned up');
  assert.equal(JSON.parse(readFileSync(work.dataFile, 'utf8')).providers.at(-1).slug, 'locked-provider');
});

test('add-provider writes the changelog fragment only on the added run, and it passes the fragment checks', () => {
  const work = workspace();
  const scaffold = run(work, 'fragment-ai', 'Fragment AI');
  assert.equal(scaffold.status, 1, scaffold.output);
  assert.equal(existsSync(fragmentPath(work, 'fragment-ai')), false, 'the draft run writes no fragment');

  completeDraft(work, 'fragment-ai', { docs_url: '' });
  const invalid = run(work, 'fragment-ai', 'Fragment AI');
  assert.equal(invalid.status, 1, invalid.output);
  assert.match(invalid.output, /required fields still missing: docs_url/);
  assert.equal(existsSync(fragmentPath(work, 'fragment-ai')), false, 'the invalid run writes no fragment');
  assert.doesNotMatch(invalid.output, /next steps/);

  completeDraft(work, 'fragment-ai');
  const added = run(work, 'fragment-ai', 'Fragment AI');
  assert.equal(added.status, 0, added.output);
  const text = readFileSync(fragmentPath(work, 'fragment-ai'), 'utf8');
  assert.match(text, /^### Added\n\n- Fragment AI: .+\.\n$/);
  assert.doesNotMatch(text, /#\d/, 'the entry carries no pull request number yet');
  assert.deepEqual(fragmentErrors('add-fragment-ai.md', text), []);
  assert.match(added.output, /changelog fragment written: .*add-fragment-ai\.md/);

  const lines = added.output.split('\n');
  const after = lines.indexOf('added fragment-ai (Fragment AI) to data/providers.json');
  assert.ok(after >= 0, added.output);
  const steps = lines.slice(after).join('\n');
  assert.match(steps, /next steps:/);
  assert.match(steps, /1\. In .*add-fragment-ai\.md, replace the placeholder .*end the entry with \(#<number>\)/);
  assert.match(steps, /2\. .*multi_account_forbidden and limit_circumvention_forbidden.*'fragment-ai' to TERMS_PENDING in scripts\/terms-flags\.test\.mjs/);
  assert.match(steps, /3\. .*npm run quotes:add -- fragment-ai --field <flag>/);
  assert.match(steps, /4\. Run npm run validate and npm test/);
  assert.match(steps, /5\. Commit only .*data\/providers\.json, .*add-fragment-ai\.md .*data\/quotes\.json, .*key-hosts\.mjs; nothing generated/);
  const recorded = nextSteps({ slug: 'fragment-ai', multi_account_forbidden: null, limit_circumvention_forbidden: null }, 'f.md').join('\n');
  assert.doesNotMatch(recorded, /TERMS_PENDING/, 'a provider that has its terms flags is not sent to record them');
});

test('add-provider leaves an existing changelog fragment untouched', () => {
  const work = workspace();
  mkdirSync(work.fragmentDir, { recursive: true });
  const existing = '### Added\n\n- Kept AI: 100 free requests a day (#1).\n';
  writeFileSync(fragmentPath(work, 'kept-ai'), existing);
  run(work, 'kept-ai', 'Kept AI');
  completeDraft(work, 'kept-ai');

  const added = run(work, 'kept-ai', 'Kept AI');
  assert.equal(added.status, 0, added.output);
  assert.equal(readFileSync(fragmentPath(work, 'kept-ai'), 'utf8'), existing);
  assert.match(added.output, /changelog fragment already exists, left unchanged: .*add-kept-ai\.md/);
  assert.match(added.output, /next steps:/);
});

test('the next steps name only commands and paths that exist', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const script of ['add-provider', 'quotes:add', 'validate', 'test']) assert.ok(pkg.scripts[script], script);
  for (const path of ['data/providers.json', 'data/quotes.json', 'changes/unreleased', 'docs/tutorial-first-provider.md', 'CONTRIBUTING.md', 'scripts/terms-flags.test.mjs', 'scripts/lib/key-hosts.mjs']) {
    assert.ok(existsSync(join(ROOT, path)), path);
  }
});

const PAGE = 'https://example.com/docs';
const PAGE_TEXT = 'Quoted AI is OpenAI-compatible. No card is needed. We never train on your prompts. Kept for 7 days.';
const statedCheck = (quote) => ({ status: 'stated', checked: TODAY, sources: [PAGE], quote });
const quotedFacts = () => ({
  card_required: false,
  openai_compatible: true,
  field_checks: { card_required: statedCheck('No card is needed.'), openai_compatible: statedCheck('Quoted AI is OpenAI-compatible.') },
  data_policy: { trains_on_prompts: false, retention: '7 days', source: PAGE, checked: TODAY, quote: 'We never train on your prompts.', note: 'Retention: «Kept for 7 days.»', plan_named: false },
});

/** A workspace with the completed draft of quoted-ai, and the run that adds it with a stubbed page. */
function quotedWorkspace(overrides = {}) {
  const work = workspace();
  run(work, 'quoted-ai', 'Quoted AI');
  completeDraft(work, 'quoted-ai', { ...quotedFacts(), ...overrides });
  const before = { data: readFileSync(work.dataFile, 'utf8'), quotes: readFileSync(work.quotesFile, 'utf8') };
  const asked = [];
  const add = (text = PAGE_TEXT) => addProvider(work.dataFile, work.draftDir, 'quoted-ai', 'Quoted AI', {
    fragmentDir: work.fragmentDir,
    read: async (url) => { asked.push(url); return { ok: true, text }; },
  });
  const assertUntouched = () => {
    assert.equal(readFileSync(work.dataFile, 'utf8'), before.data, 'providers.json is unchanged');
    assert.equal(readFileSync(work.quotesFile, 'utf8'), before.quotes, 'quotes.json is unchanged');
    assert.ok(existsSync(draftPath(work, 'quoted-ai')), 'the draft stays');
    assert.equal(existsSync(fragmentPath(work, 'quoted-ai')), false, 'no fragment');
    assert.deepEqual(readdirSync(dirname(work.dataFile)).filter((name) => /\.(tmp|lock)$/.test(name)), [], 'no temporary file or lock');
  };
  return { work, before, asked, add, assertUntouched };
}

test('add-provider registers every quote of the draft with the provider, reading each page once', async () => {
  const { work, before, asked, add } = quotedWorkspace();
  const result = await add();
  assert.equal(result.status, 'added', result.error);
  assert.equal(result.quotes, 4);
  assert.deepEqual(asked, [PAGE]);
  const registry = JSON.parse(readFileSync(work.quotesFile, 'utf8'));
  const mine = (entry) => entry.slug === 'quoted-ai';
  assert.deepEqual(registry.entries.filter(mine).map((entry) => entry.id), [
    'quoted-ai.sentence', 'quoted-ai.note_passage.1', 'quoted-ai.card_required.sentence', 'quoted-ai.openai_compatible.sentence',
  ]);
  assert.deepEqual(registry.entries.filter((entry) => !mine(entry)), JSON.parse(before.quotes).entries, 'the other providers keep their entries');
  assert.deepEqual(quoteErrors(JSON.parse(readFileSync(work.dataFile, 'utf8')), registry), []);
});

test('add-provider registers the quotes of published_speed and no_expiry too', async () => {
  const speed = 'The acme-one model writes 500 tokens per second.';
  const credit = 'Credits never expire.';
  const { work, add } = quotedWorkspace({
    category: 'trial',
    free_type: 'trial-credit',
    free_tier: '$5 trial credit',
    models_free: ['acme-one'],
    published_speed: [{ model: 'acme-one', metric: 'output_tokens_per_second', unit: 'tokens/s', value: 500, qualifier: 'exact', conditions: null, plan_named: false, source: PAGE, checked: TODAY, quote: speed }],
    no_expiry: { source: PAGE, checked: TODAY, quote: credit },
  });
  const result = await add(`${PAGE_TEXT} ${speed} ${credit}`);
  assert.equal(result.status, 'added', result.error);
  const texts = new Map(JSON.parse(readFileSync(work.quotesFile, 'utf8')).entries.map((entry) => [entry.id, entry.text]));
  assert.equal(texts.get('quoted-ai.speed.acme-one.output_tokens_per_second'), speed);
  assert.equal(texts.get('quoted-ai.no_expiry.sentence'), credit);
});

test('add-provider says the data changed when another run writes it while the pages are read', async () => {
  const { work } = quotedWorkspace();
  const data = JSON.parse(readFileSync(work.dataFile, 'utf8'));
  const registry = JSON.parse(readFileSync(work.quotesFile, 'utf8'));
  const sentence = registry.entries.find((entry) => entry.kind === 'field_sentence');
  data.providers.push({ ...data.providers.find((provider) => provider.slug === sentence.slug), slug: 'other-ai', name: 'Other AI' });
  registry.entries.push({ ...sentence, id: `other-ai.${sentence.field}.sentence`, slug: 'other-ai' });
  const theirs = [JSON.stringify(data), JSON.stringify(registry)];
  await assert.rejects(addProvider(work.dataFile, work.draftDir, 'quoted-ai', 'Quoted AI', {
    fragmentDir: work.fragmentDir,
    read: async () => {
      writeFileSync(work.dataFile, theirs[0]);
      writeFileSync(work.quotesFile, theirs[1]);
      return { ok: true, text: PAGE_TEXT };
    },
  }), /providers\.json or quotes\.json changed .*; retry/);
  assert.deepEqual([readFileSync(work.dataFile, 'utf8'), readFileSync(work.quotesFile, 'utf8')], theirs, 'what the other run wrote stays');
});

test('validate reads VALIDATE_QUOTES_FILE only for a proposal', () => {
  const env = { ...process.env, VALIDATE_QUOTES_FILE: join(makeTmpDir(), 'missing.json') };
  delete env.VALIDATE_PROPOSAL;
  const validate = (extra) => spawnSync(process.execPath, [join(ROOT, 'scripts/validate.mjs')], { cwd: ROOT, encoding: 'utf8', env: { ...env, ...extra } });
  const normal = validate({});
  assert.equal(normal.status, 0, normal.stderr);
  assert.match(validate({ VALIDATE_PROPOSAL: '1' }).stderr, /missing\.json/);
});

test('add-provider refuses a quote that is not on its page, or a page it cannot read, and changes nothing', async () => {
  for (const [missing, why] of [
    ['No card is needed.', /field_checks\.card_required is not literally on/],
    ['We never train on your prompts.', /the quote of quoted-ai is not literally on/],
    ['Kept for 7 days.', /the passage «Kept for 7 days\.» .* is not on/],
  ]) {
    const { add, assertUntouched } = quotedWorkspace();
    const result = await add(PAGE_TEXT.replace(missing, ''));
    assert.equal(result.status, 'invalid', missing);
    assert.match(result.error, why);
    assertUntouched();
  }

  const source = 'https://127.0.0.1/docs'; // refused before any request: not a public address
  const { work, assertUntouched } = quotedWorkspace({ field_checks: { ...quotedFacts().field_checks, card_required: { ...statedCheck('No card is needed.'), sources: [source] } }, data_policy: null, openai_compatible: null });
  const draft = JSON.parse(readFileSync(draftPath(work, 'quoted-ai'), 'utf8'));
  delete draft.field_checks.openai_compatible;
  writeFileSync(draftPath(work, 'quoted-ai'), JSON.stringify(draft));
  const result = run(work, 'quoted-ai', 'Quoted AI');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /could not read https:\/\/127\.0\.0\.1\/docs/);
  assert.match(result.output, /leave that fact out of the draft/);
  assertUntouched();
});

test('add-provider registers no quote when the validator refuses the provider', async () => {
  const { add, assertUntouched } = quotedWorkspace({ category: 'trial' });
  const result = await add();
  assert.equal(result.status, 'invalid');
  assert.match(result.error, /belongs in category "ongoing"/);
  assert.match(result.error, /validation failed \(1 issue\)/, 'the quotes are in the register the validator read');
  assertUntouched();
});

test('add-provider puts quotes.json back when providers.json cannot be replaced', async () => {
  const { work, add, assertUntouched } = quotedWorkspace();
  const { renameSync } = fs;
  fs.renameSync = (from, to) => {
    if (to === work.dataFile) throw new Error('EPERM: the dataset is open');
    return renameSync(from, to);
  };
  syncBuiltinESMExports();
  try {
    await assert.rejects(add(), /EPERM: the dataset is open/);
  } finally {
    fs.renameSync = renameSync;
    syncBuiltinESMExports();
  }
  assertUntouched();
});

test('add-provider replaces the quotes a killed run left without their provider', async () => {
  const { work, add } = quotedWorkspace();
  const registry = JSON.parse(readFileSync(work.quotesFile, 'utf8'));
  registry.entries.push({ ...registry.entries.find((entry) => entry.kind === 'field_sentence'), id: 'quoted-ai.card_required.sentence', slug: 'quoted-ai', field: 'card_required' });
  writeFileSync(work.quotesFile, JSON.stringify(registry));
  const result = await add();
  assert.equal(result.status, 'added', result.error);
  assert.equal(JSON.parse(readFileSync(work.quotesFile, 'utf8')).entries.filter((entry) => entry.slug === 'quoted-ai').length, 4);
});
