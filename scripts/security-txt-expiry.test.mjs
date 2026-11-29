// The Expires check of the post-deploy smoke test (scripts/lib/security-txt-expiry.mjs, scripts/smoke-live.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSecurityTxtExpiry, MIN_DAYS } from './lib/security-txt-expiry.mjs';

const NOW = new Date('2026-11-29T12:00:00Z');
const file = (expires) => `# comment\nContact: mailto:admin@example.com\n${expires}\nPreferred-Languages: en\n`;
const inDays = (d) => new Date(NOW.getTime() + d * 86400000).toISOString();

test('a date far ahead passes with the date and the days left', () => {
  assert.deepEqual(checkSecurityTxtExpiry(file('Expires: 2027-11-24T00:00:00Z'), NOW), { ok: true, expires: '2027-11-24T00:00:00Z', daysLeft: 359 });
});

test('exactly 30 days left passes; 29 fails', () => {
  assert.equal(MIN_DAYS, 30);
  assert.deepEqual(checkSecurityTxtExpiry(file(`Expires: ${inDays(30)}`), NOW), { ok: true, expires: inDays(30), daysLeft: 30 });
  const r = checkSecurityTxtExpiry(file(`Expires: ${inDays(29)}`), NOW);
  assert.equal(r.ok, false);
  assert.equal(r.daysLeft, 29);
  assert.match(r.error, /29 day\(s\) left \(less than 30\)/);
});

test('a past date fails as expired', () => {
  const r = checkSecurityTxtExpiry(file('Expires: 2026-01-01T00:00:00Z'), NOW);
  assert.equal(r.ok, false);
  assert.match(r.error, /^expired on 2026-01-01T00:00:00Z$/);
});

test('a missing Expires field fails', () => {
  assert.deepEqual(checkSecurityTxtExpiry('Contact: mailto:admin@example.com\n# Expires: 2099-01-01T00:00:00Z\n', NOW), { ok: false, error: 'no Expires field' });
});

test('two Expires lines fail', () => {
  const r = checkSecurityTxtExpiry(`Expires: 2027-11-24T00:00:00Z\nexpires: 2027-12-24T00:00:00Z\n`, NOW);
  assert.equal(r.ok, false);
  assert.match(r.error, /^2 Expires fields/);
});

test('an unparseable or non-RFC 3339 date fails', () => {
  for (const v of ['soon', '2027-11-24', 'Wed, 24 Nov 2027 00:00:00 GMT', '']) {
    const r = checkSecurityTxtExpiry(file(`Expires: ${v}`), NOW);
    assert.equal(r.ok, false, v);
    assert.match(r.error, /not an RFC 3339 date-time/, v);
  }
});

test('the published file parses, and smoke-live runs the check on it', () => {
  const r = checkSecurityTxtExpiry(readFileSync(new URL('../site/.well-known/security.txt', import.meta.url), 'utf8'), NOW);
  assert.ok(r.expires, r.error);
  assert.match(readFileSync(new URL('./smoke-live.mjs', import.meta.url), 'utf8'), /checkSecurityTxtExpiry\(/);
});
