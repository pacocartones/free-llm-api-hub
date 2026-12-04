// validate.mjs is the data validator: it checks data/ and the prose that quotes it, and it must stay runnable without the
// website. The site is moving to its own repository, so validate.mjs may not reach a module that renders HTML or read site/.
// This test walks the static import graph of scripts/validate.mjs and fails on any module listed below.
//
// The same holds for the two targets that publish without the site: scripts/dataset.mjs (dist/dataset/) and
// scripts/repo-docs.mjs (the committed repository docs), and for the MCP parity test, which compares the MCP server's
// answer with the site's sentence through lib/answer-first.mjs alone. Their graphs may not reach the modules below either,
// nor the page halves of the modules that were split into a data module and a renderer (SPLIT_PAGE_MODULES).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const VALIDATE = join(ROOT, 'scripts/validate.mjs');

// The modules that write HTML (pages, page fragments, JSON-LD, SVG, the client bundles), by file name under scripts/ or
// scripts/lib/. Listed by hand on purpose: a new renderer is added here when it is written.
const HTML_MODULES = [
  'build.mjs', 'icons.mjs', 'schema-docs.mjs',
  'aura.mjs', 'flags.mjs', 'stamp.mjs', 'rows.mjs',
  'provider-faq.mjs', 'structured-data.mjs', 'page-jsonld.mjs', 'dataset-jsonld.mjs', 'site-entity.mjs',
  'analytics.mjs', 'assets.mjs', 'csp.mjs', 'links.mjs', 'tables.mjs', 'markdown.mjs', 'expiry.mjs',
  'compare.mjs', 'compare-faq.mjs', 'not-free.mjs', 'stale-claims.mjs', 'long-guides.mjs',
  'model-pages.mjs', 'model-families.mjs', 'model-index.mjs', 'provider-sections.mjs', 'provider-badges.mjs',
  'score-bar.mjs', 'coverage.mjs', 'quality.mjs', 'free-gpu.mjs', 'free-coding-tools.mjs', 'data-policy-page.mjs',
  'contributors-page.mjs', 'find-page.mjs', 'home-faq.mjs', 'home-first-use.mjs', 'best-facts.mjs',
  'report-mistake.mjs', 'embed-page.mjs', 'claims-table.mjs', 'badge-svg.mjs', 'og.mjs', 'og-art.mjs', 'wordmark.mjs',
  'longtail-pages.mjs',
];
// Modules whose data half moved to a module of its own (the module re-exports it, so its callers did not change): what is
// left is page markup or page wording. Only the graphs of the publishing targets are checked against them; validate.mjs
// still reads some of them through the re-exports.
const SPLIT_PAGE_MODULES = [
  'agreements.mjs', 'provider-summaries.mjs', 'quotes-report.mjs', 'state-sitemap.mjs', 'provider-meta.mjs',
  'monthly-report.mjs',
];
// scripts/schema-docs.mjs is the generator of docs/schema.md, which is a repository doc: its tables escape their cells as
// HTML entities and <code>, but it writes no page of the site. It stays forbidden to validate.mjs and is allowed only
// to repo-docs.mjs, whose output it is.
const REPO_DOCS_ALLOWED = ['schema-docs.mjs'];
// Every page-* module is a page renderer, except page-text.mjs: it turns a fetched source page into text for the quote
// register (data/quotes.json) and writes no HTML.
const isPageModule = (name) => /^page-/.test(name) && name !== 'page-text.mjs';

/** The modules validate.mjs reaches through static and dynamic imports, as paths relative to the repository root. */
function importGraph(entry) {
  const seen = new Map(); // file -> the file that imported it first
  const queue = [[entry, null]];
  while (queue.length) {
    const [file, from] = queue.shift();
    if (seen.has(file)) continue;
    seen.set(file, from);
    const src = readFileSync(file, 'utf8');
    const specs = [
      ...src.matchAll(/^\s*(?:import|export)\s[^;]*?\bfrom\s*['"]([^'"]+)['"]/gm),
      ...src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm),
      ...src.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((m) => m[1]);
    assert.doesNotMatch(src, /\bimport\s*\(\s*[^'"\s]/, `${relative(ROOT, file)}: a dynamic import with a computed path cannot be checked`);
    for (const spec of specs) if (spec.startsWith('.')) queue.push([resolve(dirname(file), spec), file]);
  }
  return [...seen].map(([file, from]) => ({ file: relative(ROOT, file).split('\\').join('/'), from: from && relative(ROOT, from).split('\\').join('/') }));
}

test('the forbidden list names modules that exist', () => {
  for (const name of [...HTML_MODULES, ...SPLIT_PAGE_MODULES]) {
    assert.ok(existsSync(join(ROOT, 'scripts', name)) || existsSync(join(ROOT, 'scripts/lib', name)), `${name} is listed but not found`);
  }
});

test('validate.mjs reaches no module that writes HTML', () => {
  const graph = importGraph(VALIDATE);
  assert.ok(graph.some((m) => m.file === 'scripts/lib/slug.mjs'), 'the walk should reach scripts/lib/slug.mjs');
  const bad = graph.filter(({ file }) => {
    const name = basename(file);
    return HTML_MODULES.includes(name) || isPageModule(name);
  });
  assert.deepEqual(bad.map(({ file, from }) => `${file} (imported by ${from})`), []);
});

test('validate.mjs does not read site/', () => {
  const src = readFileSync(VALIDATE, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /['"`]site\//, 'validate.mjs checks data/; checks of site/ belong to a test or the build');
});

const forbiddenIn = (entry, { allow = [] } = {}) => importGraph(join(ROOT, entry)).filter(({ file }) => {
  const name = basename(file);
  if (allow.includes(name)) return false;
  return HTML_MODULES.includes(name) || SPLIT_PAGE_MODULES.includes(name) || isPageModule(name);
});

test('dataset.mjs reaches no module that writes HTML or page wording', () => {
  const graph = importGraph(join(ROOT, 'scripts/dataset.mjs')).map(({ file }) => file);
  for (const m of ['scripts/lib/dataset-outputs.mjs', 'scripts/lib/dataset-inputs.mjs', 'scripts/lib/models-api.mjs', 'scripts/lib/model-groups.mjs', 'scripts/lib/monthly-report-data.mjs']) {
    assert.ok(graph.includes(m), `the walk should reach ${m}`);
  }
  assert.deepEqual(forbiddenIn('scripts/dataset.mjs').map(({ file, from }) => `${file} (imported by ${from})`), []);
});

test('repo-docs.mjs reaches no module that writes HTML or page wording', () => {
  const graph = importGraph(join(ROOT, 'scripts/repo-docs.mjs')).map(({ file }) => file);
  for (const m of ['scripts/lib/repo-docs-outputs.mjs', 'scripts/lib/collection-copy.mjs', 'scripts/lib/not-free-data.mjs', 'scripts/schema-docs.mjs']) {
    assert.ok(graph.includes(m), `the walk should reach ${m}`);
  }
  assert.deepEqual(forbiddenIn('scripts/repo-docs.mjs', { allow: REPO_DOCS_ALLOWED }).map(({ file, from }) => `${file} (imported by ${from})`), []);
});

test('the MCP parity test reaches the answer-first sentence without a page renderer', () => {
  const entry = 'scripts/mcp-is-free-parity.test.mjs';
  const graph = importGraph(join(ROOT, entry)).map(({ file }) => file);
  assert.ok(graph.includes('scripts/lib/answer-first.mjs'), 'the walk should reach scripts/lib/answer-first.mjs');
  assert.equal(graph.includes('scripts/lib/provider-faq.mjs'), false, 'the parity test reads answerFirst from lib/answer-first.mjs');
  assert.deepEqual(forbiddenIn(entry).map(({ file, from }) => `${file} (imported by ${from})`), []);
});

test('the publishing targets do not read site/', () => {
  for (const file of ['scripts/dataset.mjs', 'scripts/repo-docs.mjs', 'scripts/lib/dataset-inputs.mjs', 'scripts/lib/dataset-outputs.mjs', 'scripts/lib/repo-docs-outputs.mjs']) {
    const src = readFileSync(join(ROOT, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /['"`]site\//, `${file} writes where it is told; it never reads the site`);
  }
});
