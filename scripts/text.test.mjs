import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { plural } from './lib/text.mjs';

const LIB = join(dirname(fileURLToPath(import.meta.url)), 'lib');

test('plural adds an s by default and takes an irregular plural', () => {
  assert.equal(plural(1, 'provider'), '1 provider');
  assert.equal(plural(0, 'provider'), '0 providers');
  assert.equal(plural(2, 'entry', 'entries'), '2 entries');
  assert.equal(plural(1, 'entry', 'entries'), '1 entry');
});

test('the lib modules import plural instead of defining their own copy', () => {
  const exempt = new Set(['text.mjs']);
  const copies = readdirSync(LIB).filter((f) => f.endsWith('.mjs') && !exempt.has(f))
    .filter((f) => /^const plural = /m.test(readFileSync(join(LIB, f), 'utf8')));
  assert.deepEqual(copies, ['changes.mjs'], 'known copy, left while open pull requests edit that file; a new copy should import lib/text.mjs');
});
