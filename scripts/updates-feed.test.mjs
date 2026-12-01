// site/feed.xml (lib/updates-feed.mjs): the RSS feed of published updates lists changes to the dataset and the site,
// not maintenance commits, and keeps the item identity it always had (the commit URL), on a fixed commit list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { FEED_ITEMS, MAINTENANCE_TYPES, UPDATES_GIT_LOG, feedCommits, isMaintenanceSubject, updatesRss } from './lib/updates-feed.mjs';

const SITE = 'https://example.test';
const REPO = 'https://github.com/example/repo';

// Newest first, as UPDATES_GIT_LOG gives it (the real hashes are full 40-character hashes).
const FIXTURE = [
  { hash: 'a000001', date: '2026-11-29', subject: 'docs: remove the dated agent plans' },
  { hash: 'a000002', date: '2026-11-29', subject: 'chore(generated): regenerate derived files for 6306e20' },
  { hash: 'a000003', date: '2026-11-29', subject: 'docs(changelog): fragment for the browser-read flag quotes' },
  { hash: 'a000004', date: '2026-11-29', subject: 'data: register browser-read quotes for four flags' },
  { hash: 'a000005', date: '2026-11-28', subject: 'test(mcp): cover provider answers through MCP tools' },
  { hash: 'a000006', date: '2026-11-28', subject: 'ci(verify): shard the Windows job' },
  { hash: 'a000007', date: '2026-11-28', subject: 'chore: drop an unused reserved branch name' },
  { hash: 'a000008', date: '2026-11-28', subject: 'fix(validate): address review feedback on staleClaimErrors' },
  { hash: 'a000009', date: '2026-11-27', subject: 'feat(api): add status.json & its schema (#1001)' },
  { hash: 'a000010', date: '2026-11-27', subject: 'data: document prompt data policy for SambaNova (#744)' },
];

const items = (xml) => [...xml.matchAll(/<item>(.*?)<\/item>/g)].map((m) => ({
  title: m[1].match(/<title>(.*?)<\/title>/)[1],
  link: m[1].match(/<link>(.*?)<\/link>/)[1],
  guid: m[1].match(/<guid isPermaLink="true">(.*?)<\/guid>/)[1],
  pubDate: m[1].match(/<pubDate>(.*?)<\/pubDate>/)[1],
}));

test('maintenance subjects are recognised by their conventional-commit type, scoped or not', () => {
  assert.deepEqual([...MAINTENANCE_TYPES], ['chore', 'docs', 'test', 'ci']);
  for (const s of ['chore(generated): regenerate derived files for abc1234', 'docs(changelog): cite #1093', 'test(mcp): x', 'ci(verify): y',
    'chore(validate): z', 'chore: drop x', 'docs: y', 'test: z', 'ci: w', 'chore!: breaking chore', 'Docs(readme): x']) {
    assert.equal(isMaintenanceSubject(s), true, s);
  }
  for (const s of ['data: add ModelScope', 'fix(validate): x', 'feat(api): y', 'security: z', 'perf: w', 'refactor(build): v',
    'chores are done', 'docsite: x', 'testing(foo): y', 'Revert "docs: x"', '', null, undefined]) {
    assert.equal(isMaintenanceSubject(s), false, String(s));
  }
});

test('feed.xml leaves out maintenance commits and keeps the rest in order, at most `limit` items', () => {
  assert.deepEqual(feedCommits(FIXTURE).map((c) => c.hash), ['a000004', 'a000008', 'a000009', 'a000010']);
  assert.deepEqual(feedCommits(FIXTURE, { limit: 2 }).map((c) => c.hash), ['a000004', 'a000008']);
  assert.equal(FEED_ITEMS, 20);
  // The limit counts kept items, so a run of maintenance commits never empties the feed.
  const many = [...Array.from({ length: 30 }, (_, i) => ({ hash: `c${i}`, date: '2026-11-29', subject: `chore(generated): regenerate ${i}` })), ...FIXTURE];
  assert.deepEqual(feedCommits(many).map((c) => c.hash), ['a000004', 'a000008', 'a000009', 'a000010']);
});

test('feed.xml keeps its URL, format and item identity: the guid and link are the commit URL', () => {
  const xml = updatesRss(FIXTURE, { site: SITE, repo: REPO });
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<rss version="2\.0" xmlns:atom="http:\/\/www\.w3\.org\/2005\/Atom"><channel>\n/);
  assert.match(xml, /<atom:link href="https:\/\/example\.test\/feed\.xml" rel="self" type="application\/rss\+xml"\/>/);
  assert.match(xml, /<title>Free LLM API Hub — updates<\/title>/);
  assert.deepEqual(items(xml), [
    { title: 'data: register browser-read quotes for four flags', link: `${REPO}/commit/a000004`, guid: `${REPO}/commit/a000004`, pubDate: 'Sun, 29 Nov 2026 00:00:00 GMT' },
    { title: 'fix(validate): address review feedback on staleClaimErrors', link: `${REPO}/commit/a000008`, guid: `${REPO}/commit/a000008`, pubDate: 'Sat, 28 Nov 2026 00:00:00 GMT' },
    { title: 'feat(api): add status.json &amp; its schema (#1001)', link: `${REPO}/commit/a000009`, guid: `${REPO}/commit/a000009`, pubDate: 'Fri, 27 Nov 2026 00:00:00 GMT' },
    { title: 'data: document prompt data policy for SambaNova (#744)', link: `${REPO}/commit/a000010`, guid: `${REPO}/commit/a000010`, pubDate: 'Fri, 27 Nov 2026 00:00:00 GMT' },
  ]);
  assert.doesNotMatch(xml, /chore\(generated\)|docs\(changelog\)|test\(mcp\)|ci\(verify\)/);
});

test('an item that was in the feed before is byte-identical after: readers do not see it as new', () => {
  // The line the build wrote for a kept commit before the filter existed.
  const before = `    <item><title>data: register browser-read quotes for four flags</title><link>${REPO}/commit/a000004</link><guid isPermaLink="true">${REPO}/commit/a000004</guid><pubDate>Sun, 29 Nov 2026 00:00:00 GMT</pubDate></item>`;
  assert.ok(updatesRss(FIXTURE, { site: SITE, repo: REPO }).split('\n').includes(before));
});

test('the feed is deterministic and valid with no item to list', () => {
  assert.equal(updatesRss(FIXTURE, { site: SITE, repo: REPO }), updatesRss(FIXTURE, { site: SITE, repo: REPO }));
  const empty = updatesRss(FIXTURE.filter((c) => isMaintenanceSubject(c.subject)), { site: SITE, repo: REPO });
  assert.equal(items(empty).length, 0);
  assert.match(empty, /<\/channel><\/rss>\n$/);
});

test('a leading [Tag] does not hide the conventional-commit type', () => {
  // Tagged and untagged maintenance subjects are left out alike.
  for (const s of ['[Muse] docs: tidy the guide', '[Muse] chore(generated): regenerate', '[Bot] test(mcp): x', '[A b] ci: y', 'docs: tidy the guide']) {
    assert.equal(isMaintenanceSubject(s), true, s);
  }
  // Tagged and untagged changes stay; only one leading `[Tag] ` is stripped.
  for (const s of ['[Muse] data: add ModelScope', '[Muse] fix(validate): x', 'data: add ModelScope',
    '[Muse]docs: no space after the tag', '[Muse] [Other] docs: two tags', 'docs [Muse]: x']) {
    assert.equal(isMaintenanceSubject(s), false, s);
  }
  assert.deepEqual(feedCommits([{ hash: 'h1', date: '2026-11-30', subject: '[Muse] docs: x' }, { hash: 'h2', date: '2026-11-30', subject: '[Muse] feat: y' }]).map((c) => c.hash), ['h2']);
});

test('feed ids use the full commit hash, so an id never changes for the same commit', () => {
  assert.match(UPDATES_GIT_LOG, /--pretty=format:%H%x1f/);
  assert.doesNotMatch(UPDATES_GIT_LOG, /%h/);
  let raw = '';
  try { raw = execSync(`${UPDATES_GIT_LOG} -n 5`, { cwd: new URL('..', import.meta.url), encoding: 'utf8' }); } catch { return; } // no git: build.mjs skips the feed too
  for (const line of raw.split('\n').filter(Boolean)) assert.match(line.split('\x1f')[0], /^[0-9a-f]{40}$/);
});
