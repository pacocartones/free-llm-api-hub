#!/usr/bin/env node
// indexnow.mjs — announce the URLs the live site added or changed to IndexNow (Bing, Yandex and the other participating
// engines). Best effort by design: every path ends with exit code 0, so it can never fail the watch.
//
//   node scripts/indexnow.mjs --submit   read a JSON array of URLs from INDEXNOW_URLS (web-watch.yml computes it with
//                                        changedUrls of lib/indexnow.mjs), check the key file is live, POST them to
//                                        api.indexnow.org
//
// The pure logic is in lib/indexnow.mjs.

import { fileURLToPath } from 'node:url';
import { INDEXNOW_ENDPOINT, INDEXNOW_KEY, SITE, describeStatus, indexNowBody, ownUrl } from './lib/indexnow.mjs';

const TIMEOUT_MS = 15000;

async function fetchText(url, { fetchFn = fetch, init = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    return { error: e?.name === 'AbortError' ? 'timeout' : String(e?.message || e) };
  } finally {
    clearTimeout(t);
  }
}

/** POST the URLs; returns the HTTP status, or null when nothing was sent. Never throws. */
export async function submit(urls, { fetchFn = fetch, log = console.log } = {}) {
  const list = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === 'string' && ownUrl(u));
  if (!list.length) { log('indexnow: nothing to submit'); return null; }
  const keyFile = await fetchText(`${SITE}/${INDEXNOW_KEY}.txt`, { fetchFn });
  if (keyFile.error || keyFile.status !== 200 || keyFile.text.trim() !== INDEXNOW_KEY) {
    log(`indexnow: the key file is not live yet (${keyFile.error || `HTTP ${keyFile.status}`}), nothing submitted`);
    return null;
  }
  const res = await fetchText(INDEXNOW_ENDPOINT, {
    fetchFn,
    init: { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(indexNowBody(list)) },
  });
  if (res.error) { log(`indexnow: the request failed (${res.error}); the watch is not affected`); return null; }
  log(`indexnow: ${list.length} URL(s) → ${res.status} ${describeStatus(res.status)}`);
  return res.status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  try {
    if (mode === '--submit') {
      let urls = [];
      try { urls = JSON.parse(process.env.INDEXNOW_URLS || '[]'); } catch { console.log('indexnow: INDEXNOW_URLS is not a JSON array, nothing submitted'); }
      await submit(urls);
    } else {
      console.log('usage: node scripts/indexnow.mjs --submit');
    }
  } catch (e) {
    console.log(`indexnow: unexpected error (${e?.message || e}); the watch is not affected`);
  }
  process.exit(0);
}
