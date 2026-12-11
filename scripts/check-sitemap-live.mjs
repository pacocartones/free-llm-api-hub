// check-sitemap-live.mjs — the live sitemaps of an origin are there, well formed and complete enough.
//
//   node scripts/check-sitemap-live.mjs        # default: freellmapihub.com
//   FLLM_SITE=https://example.com node scripts/check-sitemap-live.mjs
//
// Reads the sitemaps the origin serves (SITEMAPS of lib/indexnow.mjs: sitemap.xml and sitemap-state.xml) and checks:
//   - each answers 200 and is well-formed XML;
//   - together they list at least MIN_SITEMAP_URLS URLs, so a build that lost most of its pages fails loudly;
//   - every <loc> starts with CANONICAL_PREFIX: the sitemaps always carry the canonical host, also when another
//     origin serves them;
//   - sitemap-state.xml has the shape of the monthly reports' sitemap and robots.txt advertises it
//     (stateSitemapProblems), and every report it lists answers 200.
// It reads nothing from the working tree: what the live site should list is not committed here.
//
// FLLM_LIVE_ATTEMPTS (default 1) + FLLM_LIVE_RETRY_DELAY seconds (default 10) drive the retry loop: an edge can take a
// few seconds to serve a new version, so the watch sets FLLM_LIVE_ATTEMPTS=3.

import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { stateSitemapProblems } from './lib/state-sitemap-data.mjs';
import { makeLiveFetch } from './lib/live-fetch.mjs';
import { SITEMAPS } from './lib/indexnow.mjs';

// URLs inside the sitemaps always carry the canonical origin, whatever host serves them.
export const CANONICAL = 'https://freellmapihub.com';
export const CANONICAL_PREFIX = `${CANONICAL}/`;
// The fewest URLs the two sitemaps may list together. The site lists a little over this; far fewer means pages went
// missing from a build, not that the dataset shrank.
export const MIN_SITEMAP_URLS = 200;
export const STATE_SITEMAP = 'sitemap-state.xml';

const NAME_START = /[A-Za-z_:]/;
const NAME = /^[A-Za-z_:][\w.:-]*/;
const ENTITY = /^&(?:lt|gt|amp|quot|apos|#\d+|#x[0-9A-Fa-f]+);/;

/**
 * Why `xml` is not a well-formed XML document, or null when it is. A small checker for what a sitemap contains: one
 * root element, balanced and properly nested tags, quoted attributes, the XML declaration, comments, CDATA, processing
 * instructions and the predefined or numeric entities. It does not read a DTD.
 */
export function xmlProblem(xml) {
  const s = String(xml ?? '').replace(/^﻿/, '');
  const stack = [];
  let roots = 0;
  let i = 0;
  const text = (from, to) => {
    const chunk = s.slice(from, to);
    if (!stack.length && chunk.trim()) return 'text outside the root element';
    for (let k = chunk.indexOf('&'); k !== -1; k = chunk.indexOf('&', k + 1)) {
      if (!ENTITY.test(chunk.slice(k))) return `an unescaped & at offset ${from + k}`;
    }
    return null;
  };
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const problem = text(i, lt === -1 ? s.length : lt);
    if (problem) return problem;
    if (lt === -1) break;
    if (s.startsWith('<?', lt)) {
      const end = s.indexOf('?>', lt + 2);
      if (end === -1) return 'an unterminated processing instruction';
      if (/^<\?xml[\s?]/.test(s.slice(lt, lt + 6)) && lt !== 0) return 'the XML declaration is not at the start';
      i = end + 2;
    } else if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      if (end === -1) return 'an unterminated comment';
      i = end + 3;
    } else if (s.startsWith('<![CDATA[', lt)) {
      if (!stack.length) return 'CDATA outside the root element';
      const end = s.indexOf(']]>', lt + 9);
      if (end === -1) return 'an unterminated CDATA section';
      i = end + 3;
    } else if (s.startsWith('<!', lt)) {
      return 'a DTD or declaration, which a sitemap does not need';
    } else if (s[lt + 1] === '/') {
      const m = NAME.exec(s.slice(lt + 2));
      if (!m) return `a malformed end tag at offset ${lt}`;
      const after = s.indexOf('>', lt + 2 + m[0].length);
      if (after === -1 || s.slice(lt + 2 + m[0].length, after).trim()) return `a malformed end tag </${m[0]}>`;
      const open = stack.pop();
      if (open !== m[0]) return open ? `</${m[0]}> closes <${open}>` : `</${m[0]}> without a start tag`;
      i = after + 1;
    } else {
      if (!NAME_START.test(s[lt + 1] ?? '')) return `a stray < at offset ${lt}`;
      const m = NAME.exec(s.slice(lt + 1));
      let j = lt + 1 + m[0].length;
      const seen = new Set();
      for (;;) {
        const ws = /^\s*/.exec(s.slice(j))[0].length;
        j += ws;
        if (s.startsWith('/>', j) || s[j] === '>') break;
        if (!ws) return `a malformed start tag <${m[0]}>`;
        const attr = /^([A-Za-z_:][\w.:-]*)\s*=\s*("[^"<]*"|'[^'<]*')/.exec(s.slice(j));
        if (!attr) return `a malformed attribute in <${m[0]}>`;
        if (seen.has(attr[1])) return `a repeated attribute ${attr[1]} in <${m[0]}>`;
        seen.add(attr[1]);
        const value = attr[2].slice(1, -1);
        for (let k = value.indexOf('&'); k !== -1; k = value.indexOf('&', k + 1)) {
          if (!ENTITY.test(value.slice(k))) return `an unescaped & in an attribute of <${m[0]}>`;
        }
        j += attr[0].length;
      }
      if (!stack.length) {
        roots++;
        if (roots > 1) return 'more than one root element';
      }
      if (s.startsWith('/>', j)) i = j + 2;
      else { stack.push(m[0]); i = j + 1; }
    }
  }
  if (stack.length) return `<${stack[stack.length - 1]}> is never closed`;
  if (!roots) return 'no root element';
  return null;
}

/** The <loc> values of a sitemap, entities decoded. */
export const sitemapLocs = (xml) => [...String(xml ?? '').matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)]
  .map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'));

/**
 * The problems of one set of live answers. `responses` maps each sitemap name to { status, text, err }; `robots` is
 * the text of robots.txt. Returns { problems, urls, stateLocs }: urls counts the <loc> of every sitemap, stateLocs
 * are the reports sitemap-state.xml lists (each must then answer 200).
 */
export function liveSitemapProblems(responses, { robots = '', names = SITEMAPS, min = MIN_SITEMAP_URLS, canonical = CANONICAL } = {}) {
  const problems = [];
  const prefix = `${canonical}/`;
  let urls = 0;
  let stateLocs = [];
  for (const name of names) {
    const r = responses[name] ?? { status: 0, err: 'not requested' };
    if (r.status !== 200) { problems.push(`${name} → ${r.err || `HTTP ${r.status}`}`); continue; }
    const bad = xmlProblem(r.text);
    if (bad) { problems.push(`${name} is not well-formed XML: ${bad}`); continue; }
    const locs = sitemapLocs(r.text);
    urls += locs.length;
    const foreign = locs.filter((u) => !u.startsWith(prefix));
    if (foreign.length) problems.push(`${name}: ${foreign.length} <loc> not under ${prefix} (first: ${foreign[0]})`);
    if (name === STATE_SITEMAP) {
      const r2 = stateSitemapProblems(r.text, robots, canonical);
      problems.push(...r2.problems.map((p) => `${name}: ${p}`));
      if (!r2.problems.length) stateLocs = r2.locs;
    }
  }
  if (urls < min) problems.push(`the sitemaps list ${urls} URL${urls === 1 ? '' : 's'} together, fewer than ${min}`);
  return { problems, urls, stateLocs };
}

const envInt = (name, fallback) => {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

async function main() {
  const site = (process.env.FLLM_SITE || CANONICAL).replace(/\/$/, '');
  const attempts = Math.max(1, envInt('FLLM_LIVE_ATTEMPTS', 1));
  const retryDelayMs = envInt('FLLM_LIVE_RETRY_DELAY', 10) * 1000;
  // Past the CDN cache: ?deploy=<token per run> on every request and Cache-Control: no-cache (lib/live-fetch.mjs).
  const liveFetch = makeLiveFetch();
  const getText = async (url) => {
    try {
      const res = await liveFetch(url, { signal: AbortSignal.timeout(20000) });
      return { status: res.status, text: res.ok ? await res.text() : '' };
    } catch (e) {
      return { status: 0, text: '', err: e.name === 'TimeoutError' || e.name === 'AbortError' ? 'timeout' : e.message };
    }
  };

  let problems = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const names = SITEMAPS;
    const answers = await Promise.all([...names.map((n) => getText(`${site}/${n}`)), getText(`${site}/robots.txt`)]);
    const responses = Object.fromEntries(names.map((n, k) => [n, answers[k]]));
    const result = liveSitemapProblems(responses, { robots: answers[names.length].text });
    problems = [...result.problems];
    for (const u of result.stateLocs) {
      const page = await getText(site + new URL(u).pathname);
      if (page.status !== 200) problems.push(`${new URL(u).pathname} → ${page.err || 'HTTP ' + page.status}`);
    }
    if (!problems.length) {
      console.log(`✓ ${names.join(' and ')} live on ${site}: well formed, ${result.urls} URLs together (at least ${MIN_SITEMAP_URLS}), all under ${CANONICAL_PREFIX}; ${result.stateLocs.length} monthly report${result.stateLocs.length === 1 ? '' : 's'}, all answer 200, advertised by robots.txt.`);
      return;
    }
    if (attempt < attempts) {
      console.log(`  attempt ${attempt}/${attempts}: ${problems[0]} — retrying in ${retryDelayMs / 1000}s`);
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
  for (const p of problems) console.error(`✗ ${p}`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
