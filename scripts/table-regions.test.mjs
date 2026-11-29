// table-regions.test.mjs — every scrollable table wrapper on the built site is a focusable, named region (#885).
//
// A wide table sits in a scrolling wrapper (`.table-scroll` or `.table-wrap`). A keyboard user can only scroll it if the
// wrapper takes focus (tabindex="0"), and a screen reader only announces it if it is a named region (role="region" and
// a non-empty aria-label). This reads EVERY built page under site/, so a new generator cannot ship a bare wrapper.
// Run `npm run build` first: most pages under site/ are not committed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SITE = join(ROOT, 'site');

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return htmlFiles(p);
    return e.name.endsWith('.html') ? [p] : [];
  });
}

/** The value of attribute `name` in an opening tag, or null when it is absent. */
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
};

/** The problems of one wrapper's opening tag: [] when it is a focusable, named region. */
export function wrapperProblems(tag) {
  const out = [];
  if (attr(tag, 'role') !== 'region') out.push('role="region"');
  if (!(attr(tag, 'aria-label') ?? '').trim()) out.push('a non-empty aria-label');
  if (attr(tag, 'tabindex') !== '0') out.push('tabindex="0"');
  return out;
}

/** Every <div> opening tag whose class contains table-scroll or table-wrap. */
export function scrollWrappers(html) {
  return [...html.matchAll(/<div\b[^>]*>/gi)].map((m) => m[0]).filter((tag) => /\btable-(?:scroll|wrap)\b/.test(attr(tag, 'class') ?? ''));
}

test('the check itself: a bare wrapper and each missing attribute fail, a complete one passes', () => {
  const good = '<div class="table-scroll" role="region" aria-label="Agreements in force" tabindex="0">';
  assert.deepEqual(scrollWrappers(`<p>x</p>${good}<table></table></div><div class="other">`), [good]);
  assert.deepEqual(scrollWrappers('<div class="table-wrap x">'), ['<div class="table-wrap x">']);
  assert.deepEqual(wrapperProblems(good), []);
  assert.deepEqual(wrapperProblems('<div class="table-scroll">'), ['role="region"', 'a non-empty aria-label', 'tabindex="0"']);
  assert.deepEqual(wrapperProblems(good.replace(' role="region"', '')), ['role="region"']);
  assert.deepEqual(wrapperProblems(good.replace('Agreements in force', ' ')), ['a non-empty aria-label']);
  assert.deepEqual(wrapperProblems(good.replace('tabindex="0"', 'tabindex="-1"')), ['tabindex="0"']);
});

test('every .table-scroll and .table-wrap on every built page is a focusable, named region', () => {
  const files = htmlFiles(SITE);
  assert.ok(files.length > 0, 'no built page under site/: run `npm run build` first');
  let seen = 0;
  const failures = [];
  for (const file of files) {
    const rel = relative(SITE, file).split(sep).join('/');
    for (const tag of scrollWrappers(readFileSync(file, 'utf8'))) {
      seen++;
      const missing = wrapperProblems(tag);
      if (missing.length) failures.push(`${rel}: ${tag.slice(0, 80)} (missing ${missing.join(', ')})`);
    }
  }
  assert.ok(seen > 0, 'no table wrapper found on the built site: the check would pass on nothing');
  assert.deepEqual(failures, [], `table wrappers that are not a focusable, named region:\n${failures.join('\n')}`);
});
