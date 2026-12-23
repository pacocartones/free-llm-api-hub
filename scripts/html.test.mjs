// The shared HTML escaper in scripts/lib/html.mjs: which characters it escapes, and what it does with values that are
// not strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml } from './lib/html.mjs';

const ALL = `a & b < c > d " e ' f`;

test('escapeHtml escapes & < > " and \'', () => {
  assert.equal(escapeHtml(ALL), 'a &amp; b &lt; c &gt; d &quot; e &#39; f');
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml(`<a href='x'>`), '&lt;a href=&#39;x&#39;&gt;');
});

test('& is escaped first, so an existing entity is escaped once, not twice', () => {
  assert.equal(escapeHtml('&lt;'), '&amp;lt;');
  assert.equal(escapeHtml('&amp;'), '&amp;amp;');
});

test('non-string input: null and undefined become empty, anything else goes through String()', () => {
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(), '');
  assert.equal(escapeHtml(0), '0');
  assert.equal(escapeHtml(42), '42');
  assert.equal(escapeHtml(false), 'false');
  assert.equal(escapeHtml(['a', '<b>']), 'a,&lt;b&gt;');
  assert.equal(escapeHtml({ toString: () => '<x>' }), '&lt;x&gt;');
});

test('plain text without special characters comes back unchanged', () => {
  assert.equal(escapeHtml('Free LLM API Hub — 2026'), 'Free LLM API Hub — 2026');
});

test('escapeHtml survives serialisation: its source text alone is a working function (client bundles rely on it)', () => {
  const copy = new Function(`return (${escapeHtml.toString()});`)();
  assert.equal(copy(ALL), escapeHtml(ALL));
  assert.equal(copy(null), '');
});
