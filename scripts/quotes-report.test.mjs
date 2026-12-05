import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { verifyEntries, buildReport, buildJsonReport, humanReportLines, reportErrors, reportCoverage, reportAge, quotesReportHtml, AMBER_DAYS, RED_DAYS, PERSISTENT_RUNS, RESULTS } from './lib/quotes-report.mjs';
import * as pageText from './lib/page-text.mjs';
import { STRICT } from './lib/robots-gate.mjs';

const { METHOD, READ_HEADERS, methodFor, readHeaders, htmlToText, sha256 } = pageText;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const filler = 'filler words so that the page has some text. '.repeat(10);
const page = (lang, body) => `<html${lang ? ` lang="${lang}"` : ''}><body><p>${body}</p><p>${filler}</p></body></html>`;
const entry = (id, text, url = 'https://a.example/x', extra = {}) => ({ id, slug: id.split('.')[0], kind: 'sentence', text, source_url: url, read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: null, ...extra });

test('verifyEntries: the four results, a page read once for many entries, and the hash only as "the page moved"', async () => {
  const pages = {
    'https://a.example/x': { status: 200, html: page('en', 'We do not train on your content. Another sentence.') },
    'https://b.example/x': { status: 200, html: page('en', 'Now it says something else.') },
    'https://c.example/x': { status: 403, html: 'Just a moment...' },
    'https://d.example/x': { status: 200, html: page('es-419', 'Ahora dice otra cosa.') },
    'https://e.example/x': { error: 'ECONNRESET' },
  };
  const reads = []; const readPage = async (u) => { reads.push(u); return pages[u]; };
  const sha = sha256(htmlToText(pages['https://a.example/x'].html));
  const entries = [
    entry('ok.sentence', 'We do not train on your content.', 'https://a.example/x', { page_sha256: sha }),
    entry('ok2.note_passage.1', 'Another sentence.', 'https://a.example/x', { page_sha256: 'f'.repeat(64) }),
    entry('gone.sentence', 'We do not train on your content.', 'https://b.example/x'),
    entry('blocked.sentence', 'x', 'https://c.example/x'),
    entry('spanish.sentence', 'We do not train on your content.', 'https://d.example/x'),
    entry('down.sentence', 'x', 'https://e.example/x'),
  ];
  const r = Object.fromEntries((await verifyEntries(entries, readPage)).map((x) => [x.id, x]));
  assert.deepEqual(['ok', 'ok', 'expired', 'unreachable', 'other_language', 'unreachable'], entries.map((e) => r[e.id].result));
  assert.equal(r['ok.sentence'].page_changed, false); assert.equal(r['ok2.note_passage.1'].page_changed, true, 'a different hash only says the page moved');
  assert.equal(r['ok.sentence'].observed_page_sha256, sha);
  assert.equal(r['spanish.sentence'].observed_page_sha256, sha256(htmlToText(pages['https://d.example/x'].html)), 'a readable page in another language still has an observed hash');
  assert.equal(r['blocked.sentence'].page_changed, null);
  assert.equal(r['blocked.sentence'].observed_page_sha256, null);
  assert.equal(reads.filter((u) => u === 'https://a.example/x').length, 1, 'one request for two entries of the same page');
});
test('verifyEntries: an absence check holds only while the four words stay at zero in a page that was really read', async () => {
  const mk = (html, status = 200) => async () => ({ status, html });
  const abs = { id: 'x.absence_check', slug: 'x', kind: 'absence_check', terms: ['free', 'trial', 'paid', 'plan'], hits: { free: 0, trial: 0, paid: 0, plan: 0 }, source_url: 'https://a.example/x', read_on: '2026-10-01', lang: 'en', method: METHOD, page_sha256: 'a'.repeat(64) };
  assert.equal((await verifyEntries([abs], mk(page('en', 'Nothing about money here'))))[0].result, 'ok');
  assert.equal((await verifyEntries([abs], mk(page('en', 'Now there is a free plan'))))[0].result, 'expired', 'the claim no longer holds');
  assert.equal((await verifyEntries([abs], mk('blocked', 403)))[0].result, 'unreachable', 'an unread page proves nothing, in either direction');
  assert.equal((await verifyEntries([abs], mk(page('es', 'Nada'))))[0].result, 'other_language');
});
test('verifyEntries: the same address is read once per language, not once for every entry', async () => {
  const pages = {
    en: { status: 200, html: page('en', 'We do not train.') },
    zh: { status: 200, html: page('zh', '我们不会使用客户内容训练模型。') },
  };
  const reads = []; const readPage = async (url, lang) => { reads.push([url, lang]); return pages[lang]; };
  const entries = [
    entry('a.sentence', 'We do not train.', 'https://a.example/x'),
    entry('b.sentence', '我们不会使用客户内容训练模型。', 'https://a.example/x', { lang: 'zh', method: methodFor('zh') }),
  ];
  assert.deepEqual((await verifyEntries(entries, readPage)).map((x) => x.result), ['ok', 'ok']);
  assert.deepEqual(reads, [['https://a.example/x', 'en'], ['https://a.example/x', 'zh']]);
});
test('verifyEntries against a real HTTP server on this machine: the language header is sent and a Spanish answer is not "expired"', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers['accept-language']);
    if (req.url === '/ok') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page('en', 'We do not train.')); }
    else if (req.url === '/lang') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Language': 'es' }); res.end(page('', 'No entrenamos.')); }
    else if (req.url === '/zh') { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Language': 'zh' }); res.end(page('', '我们不会使用客户内容训练模型。')); }
    else { res.writeHead(403); res.end('no'); }
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const readPage = async (u, lang = 'en') => { const res = await fetch(u, { headers: readHeaders(lang) }); return { status: res.status, html: await res.text(), contentLanguage: res.headers.get('content-language') || '' }; };
  try {
    const out = await verifyEntries([
      entry('a.sentence', 'We do not train.', `${base}/ok`),
      entry('b.sentence', 'We do not train.', `${base}/lang`),
      entry('c.sentence', 'x', `${base}/blocked`),
      entry('d.sentence', '我们不会使用客户内容训练模型。', `${base}/zh`, { lang: 'zh', method: methodFor('zh') }),
    ], readPage);
    assert.deepEqual(out.map((o) => o.result), ['ok', 'other_language', 'unreachable', 'ok']);
    assert.deepEqual(seen, ['en-US,en;q=0.9', 'en-US,en;q=0.9', 'en-US,en;q=0.9', 'zh']);
  } finally { server.close(); }
});

const E = (id, slug) => ({ id, slug, kind: 'sentence', source_url: 'https://a.example/x', read_on: '2026-10-01' });
test('buildReport: a streak counts only the same non-ok result in a row; ok and a different result restart it', () => {
  const entries = [E('a.sentence', 'a'), E('b.sentence', 'b'), E('c.sentence', 'c')];
  const run = (results, previous) => buildReport({ ranAt: '2026-10-19T12:00:00Z', results: results.map(([id, result]) => ({ id, result, page_changed: null })), entries, previous });
  const r1 = run([['a.sentence', 'unreachable'], ['b.sentence', 'expired'], ['c.sentence', 'ok']]);
  assert.deepEqual(r1.results.map((r) => r.runs_in_a_row), [1, 1, 0]); assert.deepEqual(r1.summary, { ok: 1, expired: 1, unreachable: 1, other_language: 0, person_only: 0, total: 3 });
  const r2 = run([['a.sentence', 'unreachable'], ['b.sentence', 'unreachable'], ['c.sentence', 'ok']], r1);
  assert.deepEqual(r2.results.map((r) => r.runs_in_a_row), [2, 1, 0], 'a changed result is run 1 again');
  const r3 = run([['a.sentence', 'unreachable'], ['b.sentence', 'ok'], ['c.sentence', 'unreachable']], r2);
  assert.deepEqual(r3.results.map((r) => r.runs_in_a_row), [3, 0, 1]);
  assert.equal(r3.runner, 'server');
});
test('buildJsonReport: emits the agreed fields, observed hashes, and partial-run summary', () => {
  const entries = [
    { ...E('a.sentence', 'a'), read_on: '2026-10-01' },
    { ...E('b.card_required.sentence', 'b'), kind: 'field_sentence', field: 'card_required', read_on: '2026-10-02' },
  ];
  const results = [
    { id: 'a.sentence', result: 'ok', page_changed: false, observed_page_sha256: 'a'.repeat(64) },
    { id: 'b.card_required.sentence', result: 'unreachable', page_changed: null, observed_page_sha256: null },
  ];
  const report = buildReport({ ranAt: '2026-10-19T12:00:00Z', runner: 'test', results, entries });
  assert.deepEqual(buildJsonReport({ report, results, entries }), {
    version: 1,
    ran_at: '2026-10-19T12:00:00Z',
    runner: 'test',
    summary: { ok: 1, expired: 0, unreachable: 1, other_language: 0, person_only: 0, total: 2 },
    results: [
      { id: 'a.sentence', provider: 'a', field: null, source_url: 'https://a.example/x', result: 'ok', read_on: '2026-10-01', observed_page_sha256: 'a'.repeat(64) },
      { id: 'b.card_required.sentence', provider: 'b', field: 'card_required', source_url: 'https://a.example/x', result: 'unreachable', read_on: '2026-10-02', observed_page_sha256: null },
    ],
  });
});
test('buildJsonReport: a person_only result carries its detail (the robots.txt rule) and no observed hash', () => {
  const entries = [{ ...E('a.sentence', 'a'), read_on: '2026-10-01' }, { ...E('b.sentence', 'b'), read_on: '2026-10-02' }];
  const results = [
    { id: 'a.sentence', result: 'person_only', page_changed: null, observed_page_sha256: null, detail: 'robots.txt answered HTTP 403' },
    { id: 'b.sentence', result: 'ok', page_changed: false, observed_page_sha256: 'b'.repeat(64) },
  ];
  const report = buildReport({ ranAt: '2026-10-19T12:00:00Z', runner: 'test', results, entries });
  const json = buildJsonReport({ report, results, entries });
  assert.equal(json.summary.person_only, 1);
  assert.deepEqual(json.results, [
    { id: 'a.sentence', provider: 'a', field: null, source_url: 'https://a.example/x', result: 'person_only', read_on: '2026-10-01', observed_page_sha256: null, detail: 'robots.txt answered HTTP 403' },
    { id: 'b.sentence', provider: 'b', field: null, source_url: 'https://a.example/x', result: 'ok', read_on: '2026-10-02', observed_page_sha256: 'b'.repeat(64) },
  ]);
});
test('humanReportLines preserves the default text output', () => {
  const report = {
    summary: { ok: 1, total: 2, expired: 1, unreachable: 0, other_language: 0, person_only: 0 },
    results: [
      { id: 'a.sentence', source_url: 'https://a.example/x', result: 'expired', runs_in_a_row: 2, page_changed: true },
      { id: 'b.sentence', source_url: 'https://b.example/x', result: 'ok', runs_in_a_row: 0, page_changed: false },
    ],
  };
  assert.deepEqual(humanReportLines(report, 'strict'), [
    'EXPIRED         a.sentence  https://a.example/x  (2 runs in a row)',
    '1 of 2 found; expired 1, unreachable 0, other language 0, person only 0 (robots.txt, strict mode: a person reads these pages)',
    '1 page(s) have a different text from the one in the register (the hash changed): this is not an error, it only says the page moved',
  ]);
});
test('humanReportLines without a mode says the same summary line as with strict', () => {
  const report = { summary: { ok: 1, total: 1, expired: 0, unreachable: 0, other_language: 0, person_only: 0 }, results: [{ id: 'a.sentence', source_url: 'https://a.example/x', result: 'ok', runs_in_a_row: 0, page_changed: false }] };
  const summary = (lines) => lines.find((l) => l.includes(' found; '));
  assert.equal(summary(humanReportLines(report)), summary(humanReportLines(report, STRICT)));
  assert.doesNotMatch(summary(humanReportLines(report)), /undefined/);
});
const registry = { entries: [E('a.sentence', 'a'), E('b.sentence', 'b')] };
const goodReport = () => buildReport({ ranAt: '2026-10-19T12:00:00Z', results: [{ id: 'a.sentence', result: 'ok', page_changed: false }, { id: 'b.sentence', result: 'expired', page_changed: null }], entries: registry.entries });
test('reportErrors: a good report passes and every broken one is caught', () => {
  assert.deepEqual(reportErrors(goodReport(), registry), []);
  const bad = (f) => { const r = goodReport(); f(r); return reportErrors(r, registry).join('\n'); };
  assert.match(bad((r) => { r.version = 2; }), /version 1/);
  assert.match(bad((r) => { r.ran_at = '2026-10-19'; }), /ran_at/);
  assert.match(bad((r) => { r.runner = ''; }), /runner/);
  assert.deepEqual(reportErrors((() => { const r = goodReport(); r.results[0].id = 'z.sentence'; return r; })(), registry), [], 'an entry the register no longer has is a stale result, not an error');
  assert.match(bad((r) => { r.results[1].id = 'a.sentence'; }), /twice/);
  assert.match(bad((r) => { r.results[1].result = 'maybe'; }), /unknown result/);
  assert.match(bad((r) => { r.results[0].runs_in_a_row = 2; }), /runs_in_a_row/);
  assert.match(bad((r) => { r.results[1].runs_in_a_row = 0; }), /runs_in_a_row/);
  assert.deepEqual(reportErrors((() => { const r = goodReport(); r.results.pop(); r.summary.total = 1; r.summary.expired = 0; return r; })(), registry), [], 'an entry added to the register after the run is not an error: the report is a photograph');
  assert.match(bad((r) => { r.summary.ok = 2; }), /summary\.ok/);
  assert.match(bad((r) => { r.summary.total = 5; }), /summary\.total/);
  assert.match(bad((r) => { r.results[0].source_url = 'http://x'; }), /https/);
  assert.match(reportErrors(null, registry).join(), /version 1/);
  assert.deepEqual(RESULTS, ['ok', 'expired', 'unreachable', 'other_language', 'person_only']);
});
test('age of the report: ok until 7 days, amber from 8, red from 15, "none" without a report', () => {
  const at = (d) => reportAge({ ran_at: '2026-10-01T12:00:00Z' }, Date.parse('2026-10-01T12:00:00Z') + d * 86400000 + 3600000);
  assert.deepEqual([at(0), at(7), at(8), at(14), at(15), at(40)].map((x) => x.level), ['ok', 'ok', 'amber', 'amber', 'red', 'red']);
  assert.equal(at(8).days, 8); assert.equal(reportAge(null, 0).level, 'none'); assert.equal(reportAge({ ran_at: 'x' }, 0).level, 'none');
  assert.deepEqual([AMBER_DAYS, RED_DAYS, PERSISTENT_RUNS], [8, 15, 3]);
  const siteJs = readFileSync(join(ROOT, 'site/site.js'), 'utf8');
  assert.match(siteJs, /days >= 15 \? 'red' : days >= 8 \? 'amber'/, 'the script of the page uses the same limits as the build');
});
test('the section of the page: age, only what needs a person, persistence after three runs, HTML escaped, none of our words that promise or rank', () => {
  const reg = { entries: [{ ...E('a.sentence', 'a'), text: 'We do <b>not</b> train.' }, { ...E('b.sentence', 'b'), text: 'x'.repeat(200) }, { ...E('c.absence_check', 'c'), kind: 'absence_check' }, E('d.sentence', 'd')] };
  const now = Date.parse('2026-10-26T12:00:00Z');
  const mk = (rows) => ({ version: 1, ran_at: '2026-10-19T12:00:00Z', runner: 'server', summary: { ok: rows.filter((r) => r.result === 'ok').length, total: rows.length }, results: rows.map((r) => ({ slug: r.id[0], read_on: '2026-10-01', source_url: 'https://a.example/x', ...r })) });
  const html = quotesReportHtml(mk([{ id: 'a.sentence', result: 'expired', runs_in_a_row: 1 }, { id: 'b.sentence', result: 'unreachable', runs_in_a_row: 2 }, { id: 'c.absence_check', result: 'expired', runs_in_a_row: 1 }, { id: 'd.sentence', result: 'ok', runs_in_a_row: 0 }]), reg, now);
  assert.match(html, /<strong>1 of 4<\/strong> found/); assert.match(html, /7 days old/); assert.match(html, /data-level="ok"/);
  assert.match(html, /We do &lt;b&gt;not&lt;\/b&gt; train/, 'the passage is escaped');
  assert.match(html, /Run 2: a block of the server is not yet a lasting problem/);
  assert.match(html, /the claim that the page has none of the four words/);
  assert.match(html, /recorded language/, 'the report describes entries in every supported language');
  assert.doesNotMatch(html, /read in English/, 'the report does not claim every page was read in English');
  assert.doesNotMatch(html, /d\.sentence|<th scope="row">d<\/th>/, 'what is ok is not listed');
  assert.match(html, /&hellip;/, 'a long passage is cut');
  const persistent = quotesReportHtml(mk([{ id: 'b.sentence', result: 'unreachable', runs_in_a_row: 3 }]), reg, now);
  assert.match(persistent, /has not been read for 3 runs in a row/); assert.doesNotMatch(persistent, /not yet a lasting problem/);
  assert.match(quotesReportHtml(mk([{ id: 'a.sentence', result: 'ok', runs_in_a_row: 0 }]), reg, now), /Every passage was found on its page/);
  assert.match(quotesReportHtml(mk([]), reg, Date.parse('2026-10-30T12:00:00Z')), /data-level="amber"/);
  assert.match(quotesReportHtml(mk([]), reg, Date.parse('2026-11-20T12:00:00Z')), /data-level="red"/);
  assert.match(quotesReportHtml(null, reg, now), /No report has been recorded yet/);
  const ours = html.replace(/<blockquote[\s\S]*?<\/blockquote>/g, ' ').replace(/<[^>]*>/g, ' ');
  assert.doesNotMatch(ours, /\b(safe|safer|secure|private|privacy|guarantee[sd]?|trustworthy|best|worst|better|worse|always|never trains)\b/i);
});
test('the real build: /data-policy/ carries the section, and with no report in the repository it says so', () => {
  const html = readFileSync(join(ROOT, 'site/data-policy/index.html'), 'utf8');
  assert.match(html, /<h2 id="quotes-check">Do the quoted pages still say it\?<\/h2>/);
  assert.equal((html.match(/<h3>/g) || []).length, 5, 'the five questions are still five');
});
test('the command: --offline reads no page and agrees with the data', () => {
  const out = execFileSync('node', [join(ROOT, 'scripts/verify-quotes.mjs'), '--offline'], { encoding: 'utf8' });
  assert.match(out, /consistent with the data/); assert.match(out, /this does not read any page/);
});
test('coverage: what the register gained or lost since the run is said, not rejected; the page tells it', () => {
  const full = goodReport();
  const grown = { entries: [...registry.entries, E('c.sentence', 'c')] };
  assert.deepEqual(reportCoverage(full, grown), { notRead: ['c.sentence'], stale: [] });
  assert.deepEqual(reportCoverage(full, { entries: [registry.entries[0]] }), { notRead: [], stale: ['b.sentence'] });
  assert.deepEqual(reportCoverage(full, registry), { notRead: [], stale: [] });
  assert.deepEqual(reportErrors(full, grown), [], 'a new row does not make the committed report fail CI');
  const html = quotesReportHtml(full, grown, Date.parse('2026-10-20T12:00:00Z'));
  assert.match(html, /1 quoted passage was added after that run and has not been read from the server yet/);
  assert.doesNotMatch(quotesReportHtml(full, registry, Date.parse('2026-10-20T12:00:00Z')), /added after that run/);
  const gone = quotesReportHtml(full, { entries: [registry.entries[0]] }, Date.parse('2026-10-20T12:00:00Z'));
  assert.doesNotMatch(gone, /<th scope="row">b<\/th>/, 'the result of an entry that is no longer in the register is not listed');
});

test('person_only: verifyEntries reports a page robots.txt does not let it read, and the report and its checks accept it', async () => {
  const entries = [{ ...E('a.sentence', 'a'), text: 'x', lang: 'en', page_sha256: null }, { ...E('b.absence_check', 'b'), kind: 'absence_check', lang: 'en' }];
  const results = await verifyEntries(entries, async () => ({ person_only: 'robots.txt answered HTTP 403' }));
  assert.deepEqual(results, [
    { id: 'a.sentence', result: 'person_only', page_changed: null, observed_page_sha256: null, detail: 'robots.txt answered HTTP 403' },
    { id: 'b.absence_check', result: 'person_only', page_changed: null, observed_page_sha256: null, detail: 'robots.txt answered HTTP 403' },
  ]);
  const reg = { entries };
  const report = buildReport({ ranAt: '2026-12-01T12:00:00Z', results, entries });
  assert.equal(report.summary.person_only, 2);
  assert.equal(report.results[0].detail, 'robots.txt answered HTTP 403');
  assert.deepEqual(reportErrors(report, reg), []);
  const noDetail = structuredClone(report); delete noDetail.results[0].detail;
  assert.match(reportErrors(noDetail, reg).join('\n'), /detail/);
  const stray = structuredClone(report); stray.results[1].result = 'unreachable'; stray.summary.person_only = 1; stray.summary.unreachable = 1;
  assert.match(reportErrors(stray, reg).join('\n'), /b\.absence_check: a detail/);
  const old = goodReport(); delete old.summary.person_only;
  assert.deepEqual(reportErrors(old, registry), [], 'a report written before person_only existed is still valid');
  assert.match(quotesReportHtml(report, reg, Date.parse('2026-12-02T12:00:00Z')), /robots\.txt does not let this reader request the page/);
});
