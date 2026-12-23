// The one readPage shared by source-watch and verify-quotes (scripts/lib/read-page.mjs): a non-2xx answer gives no html,
// a 200 page gives status, html and contentLanguage, and a rejection never throws. Fake gates only: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readPage, onlyFromArgs } from './lib/read-page.mjs';
import { judgeReading } from './lib/page-text.mjs';
import { judge } from './lib/source-watch.mjs';

/** A gate whose fetch answers with the given Response, whatever the URL. */
const gateAnswering = (response) => ({ fetch: async () => response });

test('readPage: a 404 gives { status: 404 } with no html', async () => {
  const reading = await readPage(gateAnswering(new Response('Not found', { status: 404 })), 'https://a.example/missing');
  assert.deepEqual(reading, { status: 404 });
  assert.equal(reading.html, undefined, 'no html for a non-2xx response');
});

test('readPage: a 200 HTML page gives status, html and contentLanguage', async () => {
  const reading = await readPage(gateAnswering(new Response('<html lang="en"><body><p>Hello</p></body></html>', {
    status: 200, headers: { 'content-type': 'text/html', 'content-language': 'en' },
  })), 'https://a.example/page');
  assert.equal(reading.status, 200);
  assert.equal(reading.html, '<html lang="en"><body><p>Hello</p></body></html>');
  assert.equal(reading.contentLanguage, 'en');
});

const noWait = { wait: async () => {} };
const SHELL = '<!doctype html><html lang="en"><body><div id="root"></div></body></html>';
const answer = (body, type, status = 200) => new Response(body, { status, headers: { 'content-type': type } });
/** A site that negotiates like aistudio.google.com: `html` for a browser's Accept, `markdown()` for text/markdown. */
const negotiating = (html, markdown, asked = []) => ({ fetch: async (url, { headers }) => {
  asked.push(headers.Accept);
  return headers.Accept === 'text/markdown' ? markdown() : answer(html, 'text/html');
} });

test('readPage: a script-only page is asked for once more as Markdown, and a quote across a link is found in it', async () => {
  const asked = [];
  const md = `# OpenAI compatibility\n\nUpdate three lines\nof code and use your [Gemini API key](https://a.example/apikey). ${'More text. '.repeat(20)}`;
  const reading = await readPage(negotiating(SHELL, () => answer(md, 'text/markdown; charset=utf-8'), asked), 'https://a.example/docs', 'en', noWait);
  assert.equal(asked.length, 2);
  assert.equal(judgeReading(reading, 'Update three lines of code and use your Gemini API key.'), 'ok');
  // Read in a browser before (page_sha256: null), but Markdown needs no scripts: a quote that is gone is drift, not "not checkable".
  const entry = { id: 'a.sentence', slug: 'a', kind: 'sentence', text: 'Gone.', source_url: 'https://a.example/docs', read_on: '2026-12-01', lang: 'en', method: 'html-text-v1', page_sha256: null };
  assert.equal((await judge([entry], new Map([['en\0https://a.example/docs', reading]])))[0].status, 'missing');
});

test('readPage: a page with text is read once, as before; without a Markdown answer the script-only page stays as it was', async () => {
  const asked = [];
  const full = `<html lang="en"><body><p>${'Plenty of text. '.repeat(20)}</p></body></html>`;
  assert.equal((await readPage(negotiating(full, () => assert.fail('not asked'), asked), 'https://a.example/p', 'en', noWait)).html, full);
  assert.equal(asked.length, 1);
  for (const markdown of [() => answer(SHELL, 'text/html'), () => answer('no', 'text/markdown', 406), () => { throw new Error('boom'); }]) {
    const reading = await readPage(negotiating(SHELL, markdown), 'https://a.example/p', 'en', noWait);
    assert.deepEqual(reading, { status: 200, html: SHELL, contentLanguage: '' });
    assert.equal(judgeReading(reading, 'Anything'), 'unreachable');
  }
});

const markdownReading = (text) => ({ status: 200, markdown: `${text}\n\n${'More text. '.repeat(20)}` });

test('a Markdown page: formatting inside a sentence does not hide a quote that is still there', () => {
  for (const [markdown, quote] of [
    ['We do **not** train on your data.', 'We do not train on your data.'],
    ['We do *not* train on _your_ data.', 'We do not train on your data.'],
    ['You **can *never*\nresell** it.', 'You can never resell it.'],
    ['可以使用**免费**额度。', '可以使用免费额度。'],
    ['Use the `gemini-pro` model.', 'Use the gemini-pro model.'],
    ['Up to 1\\_000 requests \\*.', 'Up to 1_000 requests *.'],
    ['See the [terms](https://a.example/x "Terms") and [plans](https://a.example/x_(y)).', 'See the terms and plans.'],
    ['Limits: < 200k tokens apply. We keep logs for 30 days.\n> Note', 'We keep logs for 30 days.'],
    ['Use the `gemini-pro` model.', 'Use the `gemini-pro` model.'], // recorded with its marks: found before, found now
  ]) assert.equal(judgeReading(markdownReading(markdown), quote), 'ok', markdown);
});

test('a Markdown page: a mark that carries meaning is kept, so a changed sentence is not taken for the quote', () => {
  for (const [markdown, quote] of [
    ['We ~~do not~~ train on your data.', 'We do not train on your data.'],
    ['Free* for all users, Pro* for teams.', 'Free for all users'],
    ['Free** for all users, Pro** for teams.', 'Free for all users'],
    ['*Until 31 December.\n\nFree* for all users.', 'Free for all users'],
    ['Set base_url and api_key.', 'Set baseurl and apikey.'],
    ['Limit: 2 * 3 * 4 calls.', 'Limit: 2 3 4 calls.'],
    ['Up to \\*5\\* calls.', 'Up to 5 calls.'],
    ['We do **not** train on your data.', 'We do train on your data.'],
    ['<!-- We keep logs for 30 days. -->', 'We keep logs for 30 days.'],
  ]) assert.equal(judgeReading(markdownReading(markdown), quote), 'expired', markdown);
});

test('a Markdown page that names no language: the language of its HTML explains a quote that is not there, and never hides one that is', async () => {
  const read = (type, language = {}) => readPage(negotiating('<html lang="zh"><div id="root"></div></html>', () => new Response(`We keep logs. ${'更多内容。'.repeat(60)}`, { headers: { 'content-type': type, ...language } })), 'https://a.example/p', 'en', noWait);
  const undeclared = await read('text/markdown');
  assert.equal(judgeReading(undeclared, 'Gone.'), 'other_language');
  assert.equal(judgeReading(undeclared, 'We keep logs.'), 'ok');
  assert.equal(judgeReading(undeclared, '没有了', 'zh'), 'expired');
  assert.equal(judgeReading(await read('text/markdown', { 'content-language': 'en' }), 'Gone.'), 'expired', 'its own header wins');
});

test('readPage: a rejection gives { error }, never throws', async () => {
  const reading = await readPage({ fetch: async () => { throw new Error('boom'); } }, 'https://a.example/page');
  assert.deepEqual(reading, { error: 'boom' });
});

test('--only: the slug that follows it, null without it, and an error when the slug is missing', () => {
  assert.equal(onlyFromArgs(['--json', '--only', 'groq']), 'groq');
  assert.equal(onlyFromArgs(['--json']), null);
  for (const bad of [['--only'], ['--only', ''], ['--only', '--json'], ['--only=groq']]) assert.throws(() => onlyFromArgs(bad), /usage: --only <slug>/, bad.join(' '));
});

test('source-watch and verify-quotes exit 2 on --only without a slug, before reading any page', () => {
  // The second argument keeps the network out of this test even if the check is lost.
  for (const args of [['scripts/source-watch.mjs', '--only', '--json'], ['scripts/verify-quotes.mjs', '--offline', '--only']]) {
    const r = spawnSync(process.execPath, args, { cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /usage: --only <slug>/);
  }
});
