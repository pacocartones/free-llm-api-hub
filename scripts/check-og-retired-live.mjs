#!/usr/bin/env node
// check-og-retired-live.mjs — a retired provider must not keep its OG image on the live site.
//
//   node scripts/check-og-retired-live.mjs --origin https://freellmapihub.com           # warn (the watch's default)
//   node scripts/check-og-retired-live.mjs --origin https://freellmapihub.com --error   # fail instead
//
// The retired providers are the sources /p/<slug> of data/redirects.json (lib/redirects.mjs). For each, it requests
// <origin>/og/p/<slug>.png past the edge cache (lib/live-fetch.mjs) and reports every one that answers HTTP 200. Other
// statuses and network errors pass: a 404 is the goal, and a site that is down is the other watch steps' finding.
//
// By default a 200 is a warning (a GitHub annotation, ::warning) and the exit code stays 0, so the web watch does not
// fail on it: those images are removed by a separate change. After that, the maintainers pass --error in web-watch.yml;
// each 200 is then an ::error, the exit code is 1, and the watch's report job opens or updates its issue as for any
// other failed step. Exit 2 on a usage error. Exit codes are set through process.exitCode, never process.exit().

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { redirectEntries } from './lib/redirects.mjs';
import { makeLiveFetch } from './lib/live-fetch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROVIDER_SOURCE = /^\/p\/([a-z0-9][a-z0-9-]*)$/;
const TIMEOUT_MS = 20000;

/** The retired provider slugs: the sources /p/<slug> of the redirects document, sorted, without duplicates. */
export function retiredSlugs(doc) {
  const slugs = new Set();
  for (const [from] of redirectEntries(doc)) {
    const m = PROVIDER_SOURCE.exec(from);
    if (m) slugs.add(m[1]);
  }
  return [...slugs].sort();
}

/** [{ slug, path, status }] for every retired slug; status 0 on a network error or a timeout. */
export async function checkOrigin(origin, slugs, { fetchFn = makeLiveFetch() } = {}) {
  const out = [];
  for (const slug of slugs) {
    const path = `/og/p/${slug}.png`;
    let status = 0;
    try {
      const res = await fetchFn(`${origin}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      await res.arrayBuffer();
      status = res.status;
    } catch { status = 0; }
    out.push({ slug, path, status });
  }
  return out;
}

export function parseArgs(argv) {
  const opts = { error: false, redirects: join(ROOT, 'data/redirects.json') };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--origin') opts.origin = argv[++i];
    else if (arg === '--redirects') opts.redirects = argv[++i];
    else if (arg === '--error') opts.error = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!/^https?:\/\/[^/]+\/?$/.test(opts.origin || '')) throw new Error('--origin needs an http(s) origin with no path');
  opts.origin = opts.origin.replace(/\/$/, '');
  return opts;
}

async function main(argv) {
  let opts;
  let slugs;
  try {
    opts = parseArgs(argv);
    slugs = retiredSlugs(JSON.parse(readFileSync(resolve(opts.redirects), 'utf8')));
  } catch (e) {
    console.error(`check-og-retired-live: ${e.message}`);
    console.error('usage: node scripts/check-og-retired-live.mjs --origin <origin> [--error] [--redirects data/redirects.json]');
    process.exitCode = 2;
    return;
  }
  const results = await checkOrigin(opts.origin, slugs);
  const live = results.filter((r) => r.status === 200);
  const level = opts.error ? 'error' : 'warning';
  for (const r of results) console.log(`${r.status === 200 ? '✗' : '✓'} ${r.path}: HTTP ${r.status || 'no answer'}`);
  for (const r of live) console.log(`::${level} title=Retired provider OG image::${opts.origin}${r.path} answers 200; ${r.slug} is retired (data/redirects.json)`);
  console.log(`${live.length} of ${results.length} retired provider OG image(s) still answer 200 on ${opts.origin}${live.length && !opts.error ? ' (reported as warnings)' : ''}.`);
  if (live.length && opts.error) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
