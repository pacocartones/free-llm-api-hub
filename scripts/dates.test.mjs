// dates.mjs is shipped to the browser as source text and is used by the build,
// but had no test of its own. These tests pin every behaviour named in issue
// #1204; each assertion is written so that changing the line it covers fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  humanDate,
  humanDates,
  monthLabel,
  isoDay,
  utcToday,
} from './lib/dates.mjs';

test('humanDate: a normal ISO day becomes "D Mon YYYY"', () => {
  assert.equal(humanDate('2026-11-24'), '24 Nov 2026');
});

test('humanDate: withYear=false drops the year', () => {
  assert.equal(humanDate('2026-11-24', false), '24 Nov');
});

// Passing true is the default path, not the same branch as withYear=false.
test('humanDate: withYear=true keeps the year', () => {
  assert.equal(humanDate('2026-11-24', true), '24 Nov 2026');
});

test('humanDate: month 13 is rejected', () => {
  assert.equal(humanDate('2026-13-24'), null);
});

test('humanDate: month 00 is rejected', () => {
  assert.equal(humanDate('2026-00-10'), null);
});

test('humanDate: an empty string is not an ISO day', () => {
  assert.equal(humanDate(''), null);
});

test('humanDate: null is not an ISO day', () => {
  assert.equal(humanDate(null), null);
});

test('humanDates: rewrites every ISO day inside a text', () => {
  assert.equal(
    humanDates('checked 2026-11-24 and 2026-12-01 ok'),
    'checked 24 Nov 2026 and 1 Dec 2026 ok',
  );
});

test('humanDates: null is treated as empty text', () => {
  assert.equal(humanDates(null), '');
});

test('monthLabel: full English month and year', () => {
  assert.equal(monthLabel('2026-11'), 'November 2026');
});

test('isoDay: a timestamp is read in UTC', () => {
  // 13:45 UTC on 24 Nov must not roll into the next day in any timezone.
  assert.equal(isoDay(Date.UTC(2026, 10, 24, 13, 45, 0)), '2026-11-24');
});

test('utcToday: an override fixes the day', () => {
  assert.equal(utcToday('2026-02-03'), '2026-02-03');
});
