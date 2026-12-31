import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { entriesFor, fieldEntriesFor, noExpiryEntriesFor, mergeRegistry, readText } from './lib/quotes-add.mjs';
import { quoteErrors } from './lib/quotes.mjs';
import * as pageText from './lib/page-text.mjs';
import { makeTmpDir } from './lib/tmp.mjs';

const { sha256, METHOD, methodFor, readHeaders } = pageText;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const filler = 'filler words so that the page has some text. '.repeat(10);
const pageOf = (body) => ({ ok: true, text: `${body} ${filler}`.replace(/\s+/g, ' ').trim() });
const opts = { today: '2026-10-15' };

test('entriesFor: the sentence, each phrase between guillemets and the absence check, with day, hash, language and method written by the tool', async () => {
  const policy = { source: 'https://a.example/t', quote: 'We do not train.', note: 'Section «Training», and «Opt out».' };
  const { entries, problems } = await entriesFor('acme', policy, async () => pageOf('Training. Opt out. We do not train.'), opts);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => e.id), ['acme.sentence', 'acme.note_passage.1', 'acme.note_passage.2']);
  for (const e of entries) { assert.equal(e.read_on, '2026-10-15'); assert.equal(e.lang, 'en'); assert.equal(e.method, METHOD); assert.match(e.page_sha256, /^[0-9a-f]{64}$/); assert.equal(e.source_url, 'https://a.example/t'); }
  assert.equal(entries[0].page_sha256, sha256(pageOf('Training. Opt out. We do not train.').text));
});
test('entriesFor: a quote or a passage that is not on the page is named and nothing is made up', async () => {
  const read = async () => pageOf('Something else entirely.');
  const a = await entriesFor('acme', { source: 'https://a.example/t', quote: 'We do not train.', note: '' }, read, opts);
  assert.match(a.problems.join(), /quote of acme is not literally on/); assert.deepEqual(a.entries, []);
  const b = await entriesFor('acme', { source: 'https://a.example/t', quote: null, note: 'See «Opt out».' }, read, opts);
  assert.match(b.problems.join(), /passage «Opt out» .* is not on .*--passage-url/);
});
test('entriesFor: a passage may come from another page, said with its address', async () => {
  const read = async (u) => (u === 'https://faq.example/x' ? pageOf('Free users cannot opt out.') : pageOf('The terms.'));
  const policy = { source: 'https://a.example/t', quote: null, note: '«Free users cannot opt out.»' };
  assert.match((await entriesFor('acme', policy, read, opts)).problems.join(), /not on https:\/\/a\.example\/t/);
  const ok = await entriesFor('acme', policy, read, { ...opts, passageUrls: { 'Free users cannot opt out.': 'https://faq.example/x' } });
  assert.deepEqual(ok.problems, []); assert.equal(ok.entries[0].source_url, 'https://faq.example/x');
});
test('entriesFor: a claim about the whole page is backed by a count of zero, or refused', async () => {
  const policy = { source: 'https://a.example/t', quote: null, note: 'The page names no plan.' };
  const none = await entriesFor('acme', policy, async () => pageOf('Nothing about money.'), opts);
  assert.deepEqual(none.problems, []); assert.equal(none.entries[0].kind, 'absence_check'); assert.deepEqual(none.entries[0].hits, { free: 0, trial: 0, paid: 0, plan: 0 });
  const some = await entriesFor('acme', policy, async () => pageOf('There is a free trial.'), opts);
  assert.match(some.problems.join(), /says something about the whole page.*free/); assert.deepEqual(some.entries, []);
  const scoped = await entriesFor('acme', { ...policy, note: 'The sentence names no plan.' }, async () => pageOf('There is a free trial.'), opts);
  assert.deepEqual([scoped.problems, scoped.entries], [[], []], 'a claim about the sentence needs no check');
  const zh = await entriesFor('acme', policy, async () => pageOf('页面没有提到方案。'), { ...opts, lang: 'zh' });
  assert.match(zh.problems.join(), /absence checks are English-only/); assert.deepEqual(zh.entries, [], 'a Chinese page cannot certify the English absence terms');
});
test('entriesFor: a page that cannot be read gives the reason, and nothing is written', async () => {
  const { entries, problems } = await entriesFor('acme', { source: 'https://a.example/t', quote: 'x', note: '' }, async () => ({ ok: false, why: 'https://a.example/t answered HTTP 403' }), opts);
  assert.deepEqual(entries, []); assert.match(problems[0], /HTTP 403/);
});
test('mergeRegistry: only the entries of that provider change, the order is the dataset order', () => {
  const data = { providers: [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }] };
  const e = (slug, kind, n = '') => ({ id: `${slug}.${kind}${n}`, slug, kind });
  const registry = { version: 1, note: 'n', entries: [e('a', 'sentence'), e('c', 'sentence'), e('c', 'note_passage', '.1')] };
  const out = mergeRegistry(registry, data, 'b', [e('b', 'note_passage', '.2'), e('b', 'sentence'), e('b', 'note_passage', '.1')]);
  assert.deepEqual(out.entries.map((x) => x.id), ['a.sentence', 'b.sentence', 'b.note_passage.1', 'b.note_passage.2', 'c.sentence', 'c.note_passage.1']);
  assert.equal(out.note, 'n');
  const replaced = mergeRegistry(out, data, 'c', [e('c', 'sentence')]);
  assert.deepEqual(replaced.entries.filter((x) => x.slug === 'c').map((x) => x.id), ['c.sentence'], 'the old entries of the provider are replaced, not added to');
});
test('noExpiryEntriesFor: the no_expiry quote read on its source, with day, hash and method; refused when it is not on the page', async () => {
  const ne = { source: 'https://a.example/pricing', checked: '2026-10-01', quote: 'Your credits never expire.' };
  const asked = [];
  const { entries, problems } = await noExpiryEntriesFor('acme', ne, async (u) => { asked.push(u); return pageOf('Pricing. Your credits never expire.'); }, opts);
  assert.deepEqual(problems, []); assert.deepEqual(asked, ['https://a.example/pricing']);
  assert.deepEqual(Object.keys(entries[0]), ['id', 'slug', 'kind', 'text', 'source_url', 'read_on', 'lang', 'method', 'page_sha256']);
  assert.deepEqual([entries[0].id, entries[0].kind, entries[0].text, entries[0].source_url, entries[0].read_on], ['acme.no_expiry.sentence', 'no_expiry_sentence', ne.quote, ne.source, '2026-10-15']);
  const missing = await noExpiryEntriesFor('acme', ne, async () => pageOf('Credits expire after 30 days.'), opts);
  assert.match(missing.problems[0], /no_expiry quote of acme is not literally on/); assert.deepEqual(missing.entries, []);
  const unread = await noExpiryEntriesFor('acme', ne, async () => ({ ok: false, why: 'https://a.example/pricing answered HTTP 403' }), opts);
  assert.match(unread.problems[0], /HTTP 403/); assert.deepEqual(unread.entries, []);
});
test('mergeRegistry --no-expiry: only that entry changes; other runs keep it, and every other entry keeps its read_on', () => {
  const data = { providers: [{ slug: 'acme' }, { slug: 'beta' }] };
  const e = (id, slug, kind, read_on = '2026-09-01') => ({ id, slug, kind, read_on });
  const reg = { version: 1, entries: [e('acme.sentence', 'acme', 'sentence'), e('acme.card_required.sentence', 'acme', 'field_sentence'), e('acme.speed.m.output_tokens_per_second', 'acme', 'speed_quote'), e('acme.no_expiry.sentence', 'acme', 'no_expiry_sentence'), e('beta.sentence', 'beta', 'sentence')] };
  const out = mergeRegistry(reg, data, 'acme', [e('acme.no_expiry.sentence', 'acme', 'no_expiry_sentence', '2026-10-15')], { noExpiry: true });
  assert.deepEqual(out.entries.map((x) => [x.id, x.read_on]), [['acme.sentence', '2026-09-01'], ['acme.card_required.sentence', '2026-09-01'], ['acme.speed.m.output_tokens_per_second', '2026-09-01'], ['acme.no_expiry.sentence', '2026-10-15'], ['beta.sentence', '2026-09-01']]);
  assert.ok(mergeRegistry(reg, data, 'acme', []).entries.some((x) => x.id === 'acme.no_expiry.sentence'), 'a data_policy run keeps the no_expiry sentence');
  assert.ok(mergeRegistry(reg, data, 'acme', [], { speed: true }).entries.some((x) => x.id === 'acme.no_expiry.sentence'), 'a --speed run keeps it');
  assert.ok(mergeRegistry(reg, data, 'acme', [], { field: 'card_required' }).entries.some((x) => x.id === 'acme.no_expiry.sentence'), 'a --field run keeps it');
});
test('--field on a flag that is no longer stated: no page is read, no problem, and the merge removes its sentence; stated with no quote is still refused', async () => {
  const read = async () => { throw new Error('no page may be read'); };
  for (const check of [undefined, { status: 'source_silent', checked: '2026-10-15', sources: ['https://a.example/p'], note: 'Silent.' }, { status: 'needs_account', checked: '2026-10-15', sources: ['https://a.example/p'] }]) {
    assert.deepEqual(await fieldEntriesFor('acme', 'card_required', check, read, opts), { entries: [], problems: [] }, JSON.stringify(check));
  }
  const refused = await fieldEntriesFor('acme', 'card_required', { status: 'stated', checked: '2026-10-15', sources: ['https://a.example/p'], quote: null }, read, opts);
  assert.match(refused.problems.join(), /field_checks\.card_required has no quote/);
  const data = { providers: [{ slug: 'acme', card_required: null, field_checks: { card_required: { status: 'source_silent', checked: '2026-10-15', sources: ['https://a.example/p'] } } }] };
  const sentence = { id: 'acme.card_required.sentence', slug: 'acme', kind: 'field_sentence', field: 'card_required', text: 'No card.', source_url: 'https://a.example/p', read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: 'c'.repeat(64) };
  const reg = { version: 1, entries: [sentence] };
  assert.match(quoteErrors(data, reg).join('\n'), /has no field_checks\.card_required quote/, 'before the run, the old sentence is an orphan');
  const next = mergeRegistry(reg, data, 'acme', [], { field: 'card_required' });
  assert.deepEqual(next.entries, []); assert.deepEqual(quoteErrors(data, next), []);
});
const LIMITS = { requests_per_day: 50, source: 'https://acme.example/limits', checked: '2026-10-15' };
const limitsStated = { status: 'stated', checked: '2026-10-15', sources: [LIMITS.source, 'https://acme.example/faq'], quote: 'Free accounts get 50 requests per day.' };
const limitsSentence = { id: 'acme.free_limits.sentence', slug: 'acme', kind: 'field_sentence', field: 'free_limits', text: limitsStated.quote, source_url: LIMITS.source, read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: null };
test('--field free_limits: a stated check gives the sentence read on its first source, and the register accepts it; a sentence that is not on the page is refused', async () => {
  const asked = [];
  const { entries, problems } = await fieldEntriesFor('acme', 'free_limits', limitsStated, async (u) => { asked.push(u); return pageOf(`Limits. ${limitsStated.quote}`); }, opts);
  assert.deepEqual(problems, []); assert.deepEqual(asked, [LIMITS.source]);
  const data = { providers: [{ slug: 'acme', free_limits: LIMITS, field_checks: { free_limits: limitsStated } }] };
  const next = mergeRegistry({ version: 1, entries: [limitsSentence] }, data, 'acme', entries, { field: 'free_limits' });
  assert.deepEqual(next.entries, [{ ...limitsSentence, read_on: '2026-10-15', page_sha256: sha256(pageOf(`Limits. ${limitsStated.quote}`).text) }], 'the entry written by hand is replaced');
  assert.deepEqual(quoteErrors(data, next), []);
  const missing = await fieldEntriesFor('acme', 'free_limits', limitsStated, async () => pageOf('Free accounts get 20 requests per day.'), opts);
  assert.deepEqual(missing.entries, []); assert.match(missing.problems.join(), /field_checks\.free_limits is not literally on https:\/\/acme\.example\/limits/);
});
/** Runs the real command in a private copy of scripts/ with its own data. No test here reaches the network. */
function runIn(providers, entries, ...args) {
  const root = makeTmpDir('quotes-add-');
  mkdirSync(join(root, 'data'));
  cpSync(join(ROOT, 'scripts/quotes-add.mjs'), join(root, 'scripts/quotes-add.mjs'));
  cpSync(join(ROOT, 'scripts/lib'), join(root, 'scripts/lib'), { recursive: true });
  writeFileSync(join(root, 'data/providers.json'), JSON.stringify({ providers: [providers].flat() }));
  writeFileSync(join(root, 'data/quotes.json'), JSON.stringify({ version: 1, entries }));
  const r = spawnSync(process.execPath, [join(root, 'scripts/quotes-add.mjs'), ...args], { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, entries: JSON.parse(readFileSync(join(root, 'data/quotes.json'), 'utf8')).entries };
}
test('the command: --field free_limits with no entry or a reason removes the sentence without reading a page', () => {
  const silent = { status: 'source_silent', checked: '2026-10-15', sources: [LIMITS.source] };
  for (const field_checks of [undefined, { free_limits: silent }]) {
    const r = runIn({ slug: 'acme', free_limits: null, field_checks }, [limitsSentence], 'acme', '--field', 'free_limits');
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /acme\.free_limits\.sentence removed from data\/quotes\.json \(no page read\)/);
    assert.deepEqual(r.entries, []);
  }
});
test('the command: --field free_limits with a stated check reads its first source, and writes nothing when it cannot', () => {
  const source = 'https://127.0.0.1/limits'; // refused before any request: not a public address
  const r = runIn({ slug: 'acme', free_limits: { ...LIMITS, source }, field_checks: { free_limits: { ...limitsStated, sources: [source] } } }, [limitsSentence], 'acme', '--field', 'free_limits');
  assert.equal(r.status, 1, r.stderr); assert.match(r.stderr, /https:\/\/127\.0\.0\.1\/limits/); assert.match(r.stderr, /nothing was written/);
  assert.deepEqual(r.entries, [limitsSentence]);
});
test('the command: a data_policy, published_speed or no_expiry that is gone has its entries removed without reading a page, and only those', () => {
  const entry = (id, kind, more = {}) => ({ id: `acme.${id}`, slug: 'acme', kind, ...more, text: 'Words.', source_url: 'https://acme.example/p', read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: null });
  const mine = {
    data_policy: [entry('sentence', 'sentence'), entry('note_passage.1', 'note_passage')],
    published_speed: [entry('speed.m.output_tokens_per_second', 'speed_quote', { model: 'm', metric: 'output_tokens_per_second' })],
    no_expiry: [entry('no_expiry.sentence', 'no_expiry_sentence')],
  };
  const field_checks = { free_limits: limitsStated };
  for (const [key, ...flags] of [['data_policy'], ['published_speed', '--speed'], ['no_expiry', '--no-expiry']]) {
    for (const gone of [{}, { [key]: null }]) {
      const r = runIn({ slug: 'acme', free_limits: LIMITS, field_checks, ...gone }, [...mine[key], limitsSentence], 'acme', ...flags);
      assert.equal(r.status, 0, r.stderr);
      for (const e of mine[key]) assert.ok(r.stdout.includes(e.id), r.stdout);
      assert.match(r.stdout, /removed from data\/quotes\.json \(no page read\)/);
      assert.deepEqual(r.entries, [limitsSentence], `${key}: the other entries stay`);
    }
  }
  const nothing = runIn({ slug: 'acme' }, [], 'acme');
  assert.equal(nothing.status, 0, nothing.stderr); assert.match(nothing.stdout, /acme: .*nothing to remove from data\/quotes\.json/);
  const noQuote = runIn({ slug: 'acme', no_expiry: { source: 'https://acme.example/p', checked: '2026-10-01' } }, mine.no_expiry, 'acme', '--no-expiry');
  assert.equal(noQuote.status, 1); assert.match(noQuote.stderr, /no_expiry has no quote/); assert.deepEqual(noQuote.entries, mine.no_expiry, 'a no_expiry that is set without its quote is refused, not removed');
});
test('the command: errors of other providers do not stop a data_policy run, and it says how many there are; an error of its own does', () => {
  const sentence = (slug, text) => ({ id: `${slug}.sentence`, slug, kind: 'sentence', text, source_url: 'https://acme.example/p', read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: null });
  const row = (quote) => ({ trains_on_prompts: false, source: 'https://acme.example/p', checked: '2026-10-15', quote });
  const mine = { slug: 'acme', data_policy: row(null) }; // no quote, so no page is read
  // Rows changed in the same pull request, still waiting for their own run. Two slugs contain "acme".
  const others = ['acme-ai', 'my-acme', 'other'].map((slug) => ({ slug, data_policy: row('New words.') }));
  const waiting = others.map((p) => sentence(p.slug, 'Old words.'));
  const r = runIn([mine, ...others], [sentence('acme', 'Old words.'), ...waiting], 'acme');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.entries, waiting, 'its own entry is gone and the others are as they were');
  assert.match(r.stdout, /3 other problems in data\/quotes\.json, for npm test to list/);
  assert.doesNotMatch(runIn(mine, [], 'acme').stdout, /other problem/);

  const before = [...waiting, { ...sentence('acme', 'Words.'), id: 'acme.card_required.sentence', kind: 'field_sentence', field: 'card_required' }];
  const own = runIn([mine, ...others], before, 'acme');
  assert.equal(own.status, 1); assert.match(own.stderr, /provider "acme" has no field_checks\.card_required quote/); assert.match(own.stderr, /nothing was written/);
  assert.doesNotMatch(own.stderr, /acme-ai|my-acme|other/, 'only its own errors are listed');
  assert.deepEqual(own.entries, before);
  const missing = runIn({ ...mine, field_checks: { free_limits: limitsStated } }, [], 'acme');
  assert.equal(missing.status, 1); assert.match(missing.stderr, /acme: the quote of field_checks\.free_limits has no field_sentence entry/);
  const noId = runIn(mine, [{ slug: 'other', kind: 'sentence' }], 'acme');
  assert.equal(noId.status, 1, 'an error that names no provider still stops it'); assert.match(noId.stderr, /an entry has no id/);
});
test('the command: --field data_policy is refused and names the command that registers it', () => {
  const r = runIn({ slug: 'acme' }, [limitsSentence], 'acme', '--field', 'data_policy');
  assert.equal(r.status, 2); assert.match(r.stderr, /data_policy has no field sentence.*npm run quotes:add -- <slug>/);
  assert.deepEqual(r.entries, [limitsSentence]);
});
test('the committed register is in the order mergeRegistry gives, so a run for one provider moves no other entry', () => {
  const data = JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8'));
  const registry = JSON.parse(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8'));
  const merged = mergeRegistry(registry, data, '\u0000no provider', []);
  assert.deepEqual(merged.entries.map((e) => e.id), registry.entries.map((e) => e.id));
});
// Tests of reading that are not about robots.txt: a gate that requests every page as asked (robots.txt is tested in robots-readers.test.mjs).
const noRobots = (fetchImpl) => ({ robots: { fetch: (url, options) => fetchImpl(url, options) } });
const readEn = (url, fetchImpl) => readText(url, fetchImpl, 'en', noRobots(fetchImpl));
test('readText: refuses a page in another language, a page with no text and an error status; accepts an English one', async () => {
  const res = (status, body, lang = '') => async () => new Response(body, { status, headers: lang ? { 'Content-Language': lang } : {} });
  const html = (lang, t) => `<html lang="${lang}"><body><p>${t} ${filler}</p></body></html>`;
  assert.equal((await readEn('https://x.example', res(200, html('en', 'We do not train.')))).ok, true);
  assert.match((await readEn('https://x.example', res(200, html('es-419', 'No entrenamos.')))).why, /not en/);
  assert.match((await readEn('https://x.example', res(200, '<html><div id="root"></div></html>'))).why, /needs scripts/);
  assert.match((await readEn('https://x.example', res(403, 'no'))).why, /HTTP 403/);
  assert.match((await readEn('https://x.example', async () => { throw new Error('ECONNRESET'); })).why, /ECONNRESET/);
});
test('readText and entriesFor: a requested non-English language keeps the bounded transport options and is recorded', async () => {
  const html = `<html lang="zh"><body><p>我们不会使用客户内容训练模型。 ${filler}</p></body></html>`;
  const seen = [];
  const read = async (url, options) => { seen.push({ url, options }); return new Response(html, { status: 200 }); };
  const page = await readText('https://x.example/zh', read, 'zh', noRobots(read));
  assert.equal(page.ok, true);
  assert.deepEqual(seen, [{ url: 'https://x.example/zh', options: { headers: readHeaders('zh'), timeoutMs: 30000 } }]);
  const { entries, problems } = await entriesFor('acme', { source: 'https://x.example/zh', quote: '我们不会使用客户内容训练模型。', note: '' }, async () => page, { today: '2026-10-15', lang: 'zh' });
  assert.deepEqual(problems, []);
  assert.equal(entries[0].lang, 'zh');
  assert.equal(entries[0].method, methodFor('zh'));
});
test('readText: a bounded-body or encoding failure remains a per-page read error', async () => {
  const result = await readEn('https://x.example', async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => { throw new Error('response exceeds 2097152-byte limit'); },
  }));
  assert.deepEqual(result, {
    ok: false,
    why: 'could not read https://x.example: response exceeds 2097152-byte limit',
  });
});
test('readText: an HTTP failure cancels its still-open response body', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    cancel() { cancelled = true; },
  }), { status: 403 });
  const result = await readEn('https://x.example', async () => response);
  assert.deepEqual(result, { ok: false, why: 'https://x.example answered HTTP 403' });
  assert.equal(cancelled, true);
});

// the whole path of the command, with the page stubbed: read, make, merge, check
test('the whole path: entries made from a page, merged into the register, pass the consistency check; a row nobody wrote entries for does not', async () => {
  const url = 'https://acme.example/terms';
  const data = { version: '2.11.0', generated: '2026-10-15', providers: [
    { slug: 'other', data_policy: { trains_on_prompts: false, source: 'https://other.example/t', checked: '2026-10-15', quote: 'Other sentence.', note: null } },
    { slug: 'acme', data_policy: { trains_on_prompts: false, source: url, checked: '2026-10-15', quote: 'We do not train on your content.', note: 'Section «Opt out». The page names no plan.' } }] };
  const other = { id: 'other.sentence', slug: 'other', kind: 'sentence', text: 'Other sentence.', source_url: 'https://other.example/t', read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: 'b'.repeat(64) };
  const registry = { version: 1, note: 'x', entries: [other] };
  assert.match(quoteErrors(data, registry).join('\n'), /acme: the quote of its data_policy has no sentence entry/, 'before the tool, the register is missing the row');
  const { entries, problems } = await entriesFor('acme', data.providers[1].data_policy, async () => pageOf('We do not train on your content. Section Opt out. Nothing else.'), opts);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => e.kind), ['sentence', 'note_passage', 'absence_check']);
  const next = mergeRegistry(registry, data, 'acme', entries);
  assert.deepEqual(quoteErrors(data, next), []);
  assert.deepEqual(next.entries[0], other, 'the entries of the other provider are untouched, byte for byte');
});
test('the command: usage errors do not touch the register', () => {
  const run = (...a) => spawnSync('node', [join(ROOT, 'scripts/quotes-add.mjs'), ...a], { encoding: 'utf8' });
  const before = readFileSync(join(ROOT, 'data/quotes.json'), 'utf8');
  const none = run(); assert.equal(none.status, 2); assert.match(none.stderr, /--lang <code>/);
  const badLang = run('acme', '--lang', 'x'); assert.equal(badLang.status, 2); assert.match(badLang.stderr, /--lang <code>/);
  const nobody = run('nobody-at-all'); assert.equal(nobody.status, 2); assert.match(nobody.stderr, /no provider with that slug/);
  const both = run('acme', '--speed', '--no-expiry'); assert.equal(both.status, 2); assert.match(both.stderr, /--no-expiry/);
  for (const flag of [['--speed'], ['--no-expiry'], ['--field', 'card_required']]) {
    const r = run('nobody-at-all', ...flag, '--passage-url', 'a passage=https://x.example/'); assert.equal(r.status, 2); assert.match(r.stderr, /^usage: /, `--passage-url with ${flag[0]}`);
  }
  const noNe = run('nobody-at-all', '--no-expiry'); assert.equal(noNe.status, 2); assert.match(noNe.stderr, /no provider with that slug/);
  const noField = run('nobody-at-all', '--field', 'card_required'); assert.equal(noField.status, 2); assert.match(noField.stderr, /no provider with that slug/);
  assert.equal(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8'), before);
});
test('the real register agrees with the data', () => {
  assert.deepEqual(quoteErrors(JSON.parse(readFileSync(join(ROOT, 'data/providers.json'), 'utf8')), JSON.parse(readFileSync(join(ROOT, 'data/quotes.json'), 'utf8'))), []);
});

test('quotes:add is strict about robots.txt: a page it may not request is not requested, the reason is said and nothing is made', async () => {
  for (const [robots, detail] of [
    [new Response('', { status: 403 }), 'robots.txt answered HTTP 403'],
    [new Response('', { status: 429 }), 'robots.txt answered HTTP 429'],
    [new Response('<html><body>hi</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'robots.txt is an HTML page'],
    [new Response('User-agent: Claude-Web\nDisallow: /terms\n', { status: 200 }), 'robots.txt has a group that names claude-web and disallows this path'],
  ]) {
    const asked = [];
    const fetchImpl = async (url) => { asked.push(url); if (url.endsWith('/robots.txt')) return robots.clone(); throw new Error('the page must not be requested'); };
    const page = await readText('https://acme.example/terms', fetchImpl);
    assert.equal(page.ok, false); assert.equal(page.status, 'person_only');
    assert.match(page.why, new RegExp(`person_only: ${detail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    assert.deepEqual(asked, ['https://acme.example/robots.txt']);
    const { entries, problems } = await entriesFor('acme', { source: 'https://acme.example/terms', quote: 'We do not train.', note: '' }, (u) => readText(u, fetchImpl), { today: '2026-12-01' });
    assert.deepEqual(entries, []);
    assert.match(problems[0], /was not requested \(person_only/);
  }
  const fetchImpl = async (url) => url.endsWith('/robots.txt') ? new Response('', { status: 404 }) : new Response(`<html lang="en"><body><p>We do not train. ${filler}</p></body></html>`, { status: 200 });
  assert.equal((await readText('https://acme.example/terms', fetchImpl)).ok, true, 'a 404 robots.txt means no rules');
});
