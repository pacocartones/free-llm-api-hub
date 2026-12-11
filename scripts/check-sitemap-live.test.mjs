// The live sitemap check (scripts/check-sitemap-live.mjs): fixtures only, no network. The CLI runs against a local server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CANONICAL, MIN_SITEMAP_URLS, liveSitemapProblems, sitemapLocs, xmlProblem } from './check-sitemap-live.mjs';

const SCRIPT = fileURLToPath(new URL('./check-sitemap-live.mjs', import.meta.url));
const urlset = (locs) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs.map((l) => `  <url><loc>${l}</loc><lastmod>2026-12-01</lastmod></url>`).join('\n')}\n</urlset>\n`;
const pages = (n, host = CANONICAL) => Array.from({ length: n }, (_, i) => `${host}/p/provider-${i}`);
const STATE = urlset([`${CANONICAL}/state/2026-10/`, `${CANONICAL}/state/2026-11/`]);
const ROBOTS = `User-agent: *\nAllow: /\nSitemap: ${CANONICAL}/sitemap.xml\nSitemap: ${CANONICAL}/sitemap-state.xml\n`;
const ok = (text) => ({ status: 200, text });
const answers = (main, state = STATE) => ({ 'sitemap.xml': ok(main), 'sitemap-state.xml': ok(state) });

test('the floor is a named constant of at least 200 URLs', () => {
  assert.ok(Number.isInteger(MIN_SITEMAP_URLS) && MIN_SITEMAP_URLS >= 200);
});

test('xmlProblem: a sitemap is well formed; broken markup is named', () => {
  assert.equal(xmlProblem(urlset(pages(3))), null);
  assert.equal(xmlProblem('<?xml version="1.0"?>\n<!-- c --><a x="1" y=\'2\'><b/><![CDATA[<x>]]>&amp;&#38;&#x26;</a>\n'), null);
  assert.match(xmlProblem(''), /no root element/);
  assert.match(xmlProblem('<urlset><url></urlset>'), /closes <url>/);
  assert.match(xmlProblem('<urlset>'), /never closed/);
  assert.match(xmlProblem('<a/><b/>'), /more than one root/);
  assert.match(xmlProblem('<a>x & y</a>'), /unescaped &/);
  assert.match(xmlProblem('<a href=x/>'), /malformed attribute/);
  assert.match(xmlProblem('<a x="1" x="2"/>'), /repeated attribute/);
  assert.match(xmlProblem('text<a/>'), /outside the root/);
  assert.match(xmlProblem('<!DOCTYPE html><html></html>'), /DTD/);
  assert.match(xmlProblem(' <?xml version="1.0"?><a/>'), /not at the start/);
  assert.match(xmlProblem('<html><body>Just a moment...</body>'), /never closed/, 'a challenge page is not a sitemap');
});

test('sitemapLocs reads every <loc>, entities decoded', () => {
  assert.deepEqual(sitemapLocs(urlset([`${CANONICAL}/`, `${CANONICAL}/compare/?a=1&amp;b=2`])), [`${CANONICAL}/`, `${CANONICAL}/compare/?a=1&b=2`]);
  assert.deepEqual(sitemapLocs('<urlset/>'), []);
});

test('liveSitemapProblems: two healthy sitemaps pass and are counted together', () => {
  const r = liveSitemapProblems(answers(urlset(pages(MIN_SITEMAP_URLS - 2))), { robots: ROBOTS });
  assert.deepEqual(r.problems, []);
  assert.equal(r.urls, MIN_SITEMAP_URLS);
  assert.deepEqual(r.stateLocs, [`${CANONICAL}/state/2026-10/`, `${CANONICAL}/state/2026-11/`]);
});

test('liveSitemapProblems: too few URLs together fail with the count and the floor', () => {
  const r = liveSitemapProblems(answers(urlset(pages(MIN_SITEMAP_URLS - 3))), { robots: ROBOTS });
  assert.deepEqual(r.problems, [`the sitemaps list ${MIN_SITEMAP_URLS - 1} URLs together, fewer than ${MIN_SITEMAP_URLS}`]);
});

test('liveSitemapProblems: a <loc> on another host fails, also when the origin that serves the file is another one', () => {
  const locs = [...pages(MIN_SITEMAP_URLS), 'https://staging.example.com/p/x', 'http://freellmapihub.com/p/y'];
  const r = liveSitemapProblems(answers(urlset(locs)), { robots: ROBOTS });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /^sitemap\.xml: 2 <loc> not under https:\/\/freellmapihub\.com\/ \(first: https:\/\/staging\.example\.com\/p\/x\)$/);
});

test('liveSitemapProblems: a sitemap that does not answer 200 or is not XML fails by name', () => {
  const main = urlset(pages(MIN_SITEMAP_URLS));
  const down = liveSitemapProblems({ 'sitemap.xml': { status: 503, text: '' }, 'sitemap-state.xml': ok(STATE) }, { robots: ROBOTS });
  assert.ok(down.problems.includes('sitemap.xml → HTTP 503'));
  const timeout = liveSitemapProblems({ 'sitemap.xml': ok(main), 'sitemap-state.xml': { status: 0, text: '', err: 'timeout' } }, { robots: ROBOTS });
  assert.deepEqual(timeout.problems, ['sitemap-state.xml → timeout']);
  const broken = liveSitemapProblems(answers(main.replace('</urlset>', '')), { robots: ROBOTS });
  assert.ok(broken.problems.some((p) => /^sitemap\.xml is not well-formed XML: <urlset> is never closed$/.test(p)), broken.problems.join('\n'));
  assert.ok(liveSitemapProblems({}, { robots: ROBOTS }).problems.includes('sitemap.xml → not requested'));
});

test('liveSitemapProblems keeps the state sitemap rules: report URLs only, advertised by robots.txt', () => {
  const main = urlset(pages(MIN_SITEMAP_URLS));
  const odd = liveSitemapProblems(answers(main, urlset([`${CANONICAL}/state/latest/`])), { robots: ROBOTS });
  assert.ok(odd.problems.includes(`sitemap-state.xml: unexpected URL ${CANONICAL}/state/latest/`));
  assert.deepEqual(odd.stateLocs, [], 'no report is fetched from a state sitemap with problems');
  const hidden = liveSitemapProblems(answers(main), { robots: 'User-agent: *\nAllow: /\n' });
  assert.ok(hidden.problems.includes('sitemap-state.xml: robots.txt does not advertise /sitemap-state.xml'));
});

test('the check reads nothing from the working tree and says nothing of a committed copy', () => {
  const src = readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(src, /['"`]site\//);
  assert.doesNotMatch(src, /from 'node:fs'/);
  assert.doesNotMatch(src, /parity/i);
});

// Runs the CLI against a local server; returns its exit code and output.
async function runAgainst(routes) {
  const server = createServer((req, res) => {
    const body = routes[new URL(req.url, 'http://x').pathname];
    res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/xml' });
    res.end(body ?? '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = { ...process.env, FLLM_SITE: `http://127.0.0.1:${server.address().port}`, FLLM_LIVE_ATTEMPTS: '1', FLLM_LIVE_RETRY_DELAY: '0' };
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('exit', (code) => resolve({ code, text }));
  });
  server.close();
  return out;
}

test('the CLI passes a healthy origin and fails one whose monthly report is missing', async () => {
  const routes = { '/sitemap.xml': urlset(pages(MIN_SITEMAP_URLS)), '/sitemap-state.xml': STATE, '/robots.txt': ROBOTS, '/state/2026-10/': 'report', '/state/2026-11/': 'report' };
  const good = await runAgainst(routes);
  assert.equal(good.code, 0, good.text);
  assert.match(good.text, new RegExp(`${MIN_SITEMAP_URLS + 2} URLs together`));
  const missing = await runAgainst({ ...routes, '/state/2026-11/': undefined });
  assert.equal(missing.code, 1, missing.text);
  assert.match(missing.text, /\/state\/2026-11\/ → HTTP 404/);
});

// Moved from scripts/build.test.mjs when the website left this repository (#1280).
test('the live state-sitemap check accepts a well-formed file and names every defect', async () => {
  const { stateSitemapProblems } = await import('./lib/state-sitemap-data.mjs');
  const site = 'https://freellmapihub.com';
  const ok = `<urlset xmlns="x"><url><loc>${site}/state/2026-10/</loc></url></urlset>`;
  const robots = `Sitemap: ${site}/sitemap.xml\nSitemap: ${site}/sitemap-state.xml\n`;
  assert.deepEqual(stateSitemapProblems(ok, robots, site).problems, []);
  assert.equal(stateSitemapProblems('<urlset></urlset>', robots, site).problems.length, 1);
  assert.equal(stateSitemapProblems(ok.replace('/state/2026-10/', '/p/groq'), robots, site).problems.length, 1);
  assert.equal(stateSitemapProblems(ok, `Sitemap: ${site}/sitemap.xml\n`, site).problems.length, 1);
});
