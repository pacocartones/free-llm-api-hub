// "What other sources get wrong" (data/stale-claims.json, lib/stale-claims-data.mjs): the stale claims are data, not
// prose, and validate.mjs refuses an entry it cannot back with the provider's current value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { privateTree } from './lib/private-tree.mjs';
import { staleClaimErrors, staleClaimsFor, resolveEvidence, freeLimitsWords } from './lib/stale-claims-data.mjs';

const REPO = join(import.meta.dirname, '..');
const ROOT = privateTree(REPO);
const json = (rel) => JSON.parse(readFileSync(join(REPO, rel), 'utf8'));
const FILE = json('data/stale-claims.json');
const PROVIDERS = json('data/providers.json').providers;
const QUOTES = json('data/quotes.json').entries;
const ctx = { providers: PROVIDERS, quotes: QUOTES, today: '2999-12-31' };
const clone = (o) => JSON.parse(JSON.stringify(o));

// The AEO baseline (assistant answers) and the third-party lists read on 27 Nov 2026.
const COVERED = ['cerebras', 'google-gemini', 'groq', 'openrouter', 'huggingface', 'nvidia-nim', 'jina-ai', 'cloudflare-workers-ai', 'fireworks-ai', 'assemblyai', 'deepgram'];

test('the file covers every provider a stale figure was found for, and passes its own guard', () => {
  assert.deepEqual(staleClaimErrors(FILE, ctx), []);
  for (const slug of COVERED) assert.ok(staleClaimsFor(FILE, slug).length >= 1, `${slug}: a claim`);
  assert.deepEqual([...new Set(FILE.claims.map((c) => c.slug))].sort(), [...COVERED].sort(), 'no provider without a claim found');
  // Third-party pages are described, never named or linked (owner's decision, 27 Nov 2026): no seen_url in the data and
  // no owner/repository or address in seen_in.
  for (const c of FILE.claims) {
    assert.equal(c.seen_url, undefined, `${c.slug}: third-party pages are not linked`);
    assert.doesNotMatch(c.seen_in, /https?:|[A-Za-z0-9-]+\/[A-Za-z0-9._-]+/, `${c.slug}: third-party pages are not named`);
  }
  for (const c of FILE.claims) {
    assert.match(c.noted, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(c.claim && c.seen_in, `${c.slug}: claim and where it was seen`);
  }
});

test('staleClaimErrors: unknown provider, missing text, bad or future date, and evidence that does not resolve', () => {
  const base = { slug: 'groq', claim: 'x', seen_in: 'y', noted: '2026-11-27', evidence: [{ field: 'free_limits' }] };
  const one = (patch) => staleClaimErrors({ claims: [{ ...clone(base), ...patch }] }, { ...ctx, today: '2026-11-27' });
  assert.deepEqual(one({}), []);
  assert.match(one({ slug: 'no-such-provider' })[0], /not a provider/);
  assert.match(one({ claim: ' ' })[0], /claim must be/);
  assert.match(one({ seen_in: '' })[0], /seen_in must/);
  assert.match(one({ noted: '27 Nov' })[0], /noted must be YYYY-MM-DD/);
  assert.match(one({ noted: '2026-11-28' })[0], /after today/);
  assert.match(one({ evidence: [] })[0], /at least one/);
  assert.match(one({ evidence: [{ field: 'notes' }] })[0], /must be one of/);
  assert.match(one({ evidence: [{ quote: 'no.such.quote' }] })[0], /does not resolve/);
  assert.match(one({ evidence: [{ quote: 'cerebras.card_required.sentence' }] })[0], /does not resolve/, 'a quote of another provider');
  const unverified = PROVIDERS.find((p) => p.verified !== true);
  if (unverified) assert.ok(one({ slug: unverified.slug, evidence: [{ field: 'rate_limits' }] }).some((e) => /not verified/.test(e)));
  assert.deepEqual(staleClaimErrors({}, ctx), ['stale-claims.json: claims must be an array']);
  assert.match(one({ seen_date: '2026-05-01' })[0], /seen_date is not allowed.*seen_in/);
  assert.ok(one({ seen_url: 'https://example.com/list', seen_date: 'May 2026' }).some((e) => /seen_date must be YYYY-MM-DD/.test(e)));
  assert.ok(one({ seen_url: 'https://example.com/list', seen_date: '2026-11-28', noted: '2026-11-27' }).some((e) => /after noted/.test(e)));
});

test('resolveEvidence reads the value from the data, never from the claims file', () => {
  const groq = PROVIDERS.find((p) => p.slug === 'groq');
  const fl = resolveEvidence({ field: 'free_limits' }, groq, QUOTES);
  assert.ok(fl.text.startsWith(freeLimitsWords(groq)));
  assert.equal(fl.date, groq.free_limits.checked);
  assert.equal(fl.source, groq.free_limits.source);
  const changed = { ...clone(groq), free_limits: { ...groq.free_limits, requests_per_day: 123456 } };
  assert.match(resolveEvidence({ field: 'free_limits' }, changed, QUOTES).text, /123,456 requests per day/, 'a re-verified figure flows through');
  const q = QUOTES.find((x) => x.id === 'cerebras.card_required.sentence');
  const cerebras = PROVIDERS.find((p) => p.slug === 'cerebras');
  assert.deepEqual(resolveEvidence({ quote: q.id }, cerebras, QUOTES), { label: 'In the provider’s words', text: q.text, quoted: true, source: q.source_url, date: q.read_on });
});

test('validate fails on a claim it cannot back', () => {
  const file = join(ROOT, 'data/stale-claims.json');
  const saved = readFileSync(file, 'utf8');
  try {
    const bad = clone(FILE);
    bad.claims[0].evidence = [{ quote: 'no.such.quote' }];
    writeFileSync(file, JSON.stringify(bad));
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/validate.mjs')], { cwd: ROOT, encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /stale-claims\.json[\s\S]*does not resolve/);
  } finally {
    writeFileSync(file, saved);
  }
});

test('staleClaimErrors rejects third-party links and named pages with the claim slug in the message', () => {
  const base = { slug: 'groq', claim: 'x', seen_in: 'a third-party GitHub list, page dated March 2026', noted: '2026-11-27', evidence: [{ field: 'free_limits' }] };
  const one = (patch) => staleClaimErrors({ claims: [{ ...clone(base), ...patch }] }, { ...ctx, today: '2026-11-27' });
  assert.deepEqual(one({}), []);
  assert.deepEqual(one({ seen_in: 'a third-party list updated 24/7 and/or weekly' }), []);

  const withUrl = one({ seen_url: 'https://example.com/list' });
  assert.equal(withUrl.length, 1);
  assert.match(withUrl[0], /\(groq\)/);
  assert.match(withUrl[0], /seen_url is not allowed/);

  const withRepo = one({ seen_in: 'listed in some-owner/free-llm-list' });
  assert.equal(withRepo.length, 1);
  assert.match(withRepo[0], /\(groq\)/);
  assert.match(withRepo[0], /owner\/repo or address/);

  const withHttps = one({ seen_in: 'see https://example.com/list for details' });
  assert.equal(withHttps.length, 1);
  assert.match(withHttps[0], /\(groq\)/);
  assert.match(withHttps[0], /owner\/repo or address/);

  const withDomain = one({ seen_in: 'listed on example.com' });
  assert.equal(withDomain.length, 1);
  assert.match(withDomain[0], /\(groq\)/);
  assert.match(withDomain[0], /owner\/repo or address/);
});
