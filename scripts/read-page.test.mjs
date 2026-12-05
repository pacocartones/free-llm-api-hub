// The one readPage shared by source-watch and verify-quotes (scripts/lib/read-page.mjs): a non-2xx answer gives no html,
// a 200 page gives status, html and contentLanguage, and a rejection never throws. Fake gates only: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPage } from './lib/read-page.mjs';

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

test('readPage: a rejection gives { error }, never throws', async () => {
  const reading = await readPage({ fetch: async () => { throw new Error('boom'); } }, 'https://a.example/page');
  assert.deepEqual(reading, { error: 'boom' });
});
