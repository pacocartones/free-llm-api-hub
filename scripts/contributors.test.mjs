import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  noreplyLogin, coAuthors, parseMergeSubject, squashPr, pathKind, parseGitLog, GIT_LOG_FORMAT, collectContributors,
  knownPrAuthors, initials, latestRelease, newThisCycle, contributorsMarkdown, isBotLogin,
} from './lib/contributors.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const REPO = 'https://github.com/owner/repo';

const commit = (sha, name, email, date, files = ['data/providers.json'], extra = {}) =>
  ({ sha, name, email, date, subject: `commit ${sha}`, coAuthors: [], files, ...extra });

// ---------- identities ----------

test('contributors: a GitHub noreply address names its handle; any other address does not', () => {
  assert.equal(noreplyLogin('12345+alice-b@users.noreply.github.com'), 'alice-b');
  assert.equal(noreplyLogin('alice@users.noreply.github.com'), 'alice');
  assert.equal(noreplyLogin('9+dependabot[bot]@users.noreply.github.com'), 'dependabot[bot]');
  assert.equal(noreplyLogin('alice@example.com'), null);
  assert.equal(noreplyLogin('noreply@anthropic.com'), null);
});

test('contributors: Co-authored-by trailers and pull request subjects are read', () => {
  assert.deepEqual(coAuthors('fix: x\n\nCo-authored-by: Bob B <1+bob@users.noreply.github.com>\nco-authored-by: C <c@x.org>'),
    [{ name: 'Bob B', email: '1+bob@users.noreply.github.com' }, { name: 'C', email: 'c@x.org' }]);
  assert.deepEqual(parseMergeSubject('Merge pull request #948 from Aadithya-kl/fix/x'), { pr: 948, owner: 'Aadithya-kl' });
  assert.equal(parseMergeSubject("Merge branch 'main' into fix/x"), null);
  assert.equal(squashPr('docs: add walkthrough (#193)'), 193);
  assert.equal(squashPr('docs: see #193 later'), null);
});

test('contributors: malformed and adversarial trailer and subject lines are ignored quickly', () => {
  assert.deepEqual(coAuthors('Co-authored-by: no address\nCo-authored-by: <>\nCo-authored-by: A <a@x.org> trailing'), []);
  const long = 'Co-authored-by:' + ' '.repeat(50000) + 'x';
  const t0 = Date.now();
  assert.deepEqual(coAuthors(long), []);
  assert.equal(squashPr('(#' + '1'.repeat(50000)), null);
  assert.equal(latestRelease('## [1.0.0]' + ' '.repeat(50000)), null);
  assert.ok(Date.now() - t0 < 500, 'linear time on long lines');
  assert.equal(squashPr('fix: x (#12)  '), 12);
  assert.equal(squashPr('fix: x (#12a)'), null);
});

test('contributors: bots, apps and coding assistants are not people', () => {
  for (const l of ['dependabot[bot]', 'app/renovate', 'Copilot', 'github-actions', 'claude']) assert.ok(isBotLogin(l), l);
  assert.ok(!isBotLogin('alice'));
});

test('contributors: parseGitLog reads the record format the script asks git for', () => {
  assert.ok(GIT_LOG_FORMAT.startsWith('%x1e'));
  const text = '\x1eabc\x1fAlice\x1f1+alice@users.noreply.github.com\x1f2026-11-02T10:00:00+00:00\x1fdata: x (#5)\x1fdata: x (#5)\n\nCo-authored-by: Bob <2+bob@users.noreply.github.com>\n\x1f\n\ndata/providers.json\nscripts/x.test.mjs\n';
  const [c] = parseGitLog(text);
  assert.equal(c.sha, 'abc');
  assert.equal(c.date, '2026-11-02');
  assert.equal(c.subject, 'data: x (#5)');
  assert.deepEqual(c.files, ['data/providers.json', 'scripts/x.test.mjs']);
  assert.deepEqual(c.coAuthors.map((a) => a.name), ['Bob']);
});

test('contributors: kinds of work come from the changed paths; generated pages are not site work', () => {
  assert.equal(pathKind('data/providers.json'), 'data');
  assert.equal(pathKind('scripts/build.mjs'), 'site');
  assert.equal(pathKind('site/styles.css'), 'site');
  assert.equal(pathKind('site/p/groq.html'), null);
  assert.equal(pathKind('collections/no-card.md'), null);
  assert.equal(pathKind('CONTRIBUTING.md'), 'docs');
  assert.equal(pathKind('docs/api.md'), 'docs');
  assert.equal(pathKind('changes/unreleased/x.md'), 'docs');
  assert.equal(pathKind('scripts/build.test.mjs'), 'tests');
  assert.equal(pathKind('.github/workflows/verify.yml'), 'ci');
});

// ---------- aggregation ----------

test('contributors: commits carried over from a fork into another pull request keep their author', () => {
  // #948 was opened from the maintainer's branch but carries a contributor's commit.
  const commits = [
    commit('a1', 'K L', '193328253+Aadithya-kl@users.noreply.github.com', '2026-11-26', ['scripts/x.mjs', 'scripts/x.test.mjs']),
    commit('m1', 'Paco', '253313177+pacocartones@users.noreply.github.com', '2026-11-27', ['data/providers.json']),
  ];
  const prOf = new Map([['a1', 948], ['m1', 948]]);
  const prs = new Map([[948, { merged: '2026-11-27', owner: 'pacocartones' }]]);
  const { contributors } = collectContributors({ commits, prOf, prs });
  assert.deepEqual(contributors, [{ login: 'Aadithya-kl', contributions: 1, prs: [948], first: '2026-11-27', last: '2026-11-27', kinds: ['site', 'tests'] }]);
});

test('contributors: maintainers, bots and assistants are left out; co-authors are credited', () => {
  const commits = [
    commit('a', 'Paco', '253313177+pacocartones@users.noreply.github.com', '2026-01-01', ['docs/x.md'], {
      coAuthors: [{ name: 'Claude', email: 'noreply@anthropic.com' }, { name: 'Bob', email: '7+bob@users.noreply.github.com' }],
    }),
    commit('b', 'dependabot[bot]', '49699333+dependabot[bot]@users.noreply.github.com', '2026-01-02'),
    commit('c', 'Copilot', '223556219+Copilot@users.noreply.github.com', '2026-01-03'),
    commit('d', 'Leon', '1+LeonMAG@users.noreply.github.com', '2026-01-04'),
  ];
  const { contributors, unresolved } = collectContributors({ commits });
  assert.deepEqual(contributors.map((c) => c.login), ['bob']);
  assert.equal(contributors[0].kinds.join(), 'docs');
  assert.equal(unresolved, 1, 'the assistant has no handle and is counted as unresolved');
});

test('contributors: another address takes the handle of the fork its pull requests come from, never a maintainer branch', () => {
  const commits = [
    commit('a', 'Alice', 'alice@example.com', '2026-02-01'),
    commit('b', 'Alice', 'alice@example.com', '2026-03-01'),
    commit('c', 'Alice', 'alice@example.com', '2026-04-01'), // a direct commit, no pull request: the address is known now
    commit('d', 'pacocartones', 'maintainer@example.com', '2026-02-01'), // the maintainer, under a personal address, in Alice's fork
    commit('e', 'Someone', 'someone@example.com', '2026-05-01'), // nothing tells us who this is
  ];
  const prOf = new Map([['a', 10], ['b', 11], ['d', 10]]);
  const prs = new Map([[10, { merged: '2026-02-02', owner: 'alice-gh' }], [11, { merged: '2026-03-02', owner: 'alice-gh' }]]);
  const { contributors, unresolved } = collectContributors({ commits, prOf, prs });
  assert.equal(contributors.length, 1);
  assert.deepEqual(contributors[0], { login: 'alice-gh', contributions: 3, prs: [10, 11], first: '2026-02-02', last: '2026-04-01', kinds: ['data'] });
  assert.equal(unresolved, 1);
});

test('contributors: a squash-merged pull request is credited to its known author, who opened it', () => {
  const commits = [commit('s', 'Dream', 'dream@example.com', '2026-10-13', ['docs/live-testing.md'])];
  const prOf = new Map([['s', 193]]);
  const prs = new Map([[193, { merged: '2026-10-13', author: 'TrueFurina' }]]);
  const { contributors } = collectContributors({ commits, prOf, prs });
  assert.deepEqual(contributors.map((c) => [c.login, c.contributions, c.kinds.join()]), [['TrueFurina', 1, 'docs']]);
  // and the next run reads the author back from the written file
  assert.equal(knownPrAuthors({ contributors }).get(193), 'TrueFurina');
});

test('contributors: ordered by first contribution, ties by handle, case-insensitively', () => {
  const commits = [
    commit('1', 'z', '1+zoe@users.noreply.github.com', '2026-03-01'),
    commit('2', 'c', '2+Carol@users.noreply.github.com', '2026-02-01'),
    commit('3', 'b', '3+bob@users.noreply.github.com', '2026-02-01'),
    commit('4', 'z', '1+zoe@users.noreply.github.com', '2026-01-15'),
  ];
  assert.deepEqual(collectContributors({ commits }).contributors.map((c) => c.login), ['zoe', 'bob', 'Carol']);
});

// ---------- the cycle, initials, Markdown ----------

test('contributors: the latest release in the changelog, and who is new in the cycle by pull request, not by date', () => {
  const rel = latestRelease('# Changelog\n\n## [Unreleased]\n\n## [2.14.2] — 2026-11-20\n\n## [2.14.1] — 2026-11-19\n');
  assert.deepEqual(rel, { version: '2.14.2', date: '2026-11-20' });
  const list = [
    { login: 'old', prs: [5, 30], first: '2026-11-20' }, // an older pull request, merged on the release day before the tag
    { login: 'same-day', prs: [31], first: '2026-11-20' }, // merged on the release day, after the tag
    { login: 'new', prs: [32, 33], first: '2026-11-21' },
    { login: 'direct', prs: [], first: '2026-11-22' },
  ];
  assert.deepEqual(newThisCycle(list, new Set([30, 31, 32, 33])).map((c) => c.login), ['same-day', 'new']);
  assert.deepEqual(newThisCycle(list, null), []);
});

test('contributors: initials stand in for avatars', () => {
  assert.equal(initials('alvaroalonsoparrondo-a11y'), 'AA');
  assert.equal(initials('BloosomNet'), 'BL');
  assert.equal(initials('Aadithya-kl'), 'AK');
  assert.equal(initials('aaas72'), 'AA');
});

test('contributors: CONTRIBUTORS.md lists every person with links to their pull requests', () => {
  const md = contributorsMarkdown({ contributors: [
    { login: 'alice', contributions: 8, prs: [1, 2, 3, 4, 5, 6, 7, 8], first: '2026-01-01', last: '2026-02-01', kinds: ['data', 'docs'] },
  ] }, { repo: REPO, site: 'https://example.org' });
  assert.match(md, /\| \[@alice\]\(https:\/\/github\.com\/alice\) \| 8: \[#1\]\(https:\/\/github\.com\/owner\/repo\/pull\/1\), .*, and 2 more \| 2026-01-01 \| data, docs \|/);
  assert.match(md, /\[example\.org\/contributors\/\]\(https:\/\/example\.org\/contributors\/\)/);
});

// ---------- the page ----------

const DATA = {
  generated: '2026-11-27',
  contributors: [
    { login: 'alice', contributions: 3, prs: [1, 2, 3], first: '2026-10-01', last: '2026-11-01', kinds: ['data', 'tests'] },
    { login: 'newbie', contributions: 1, prs: [9], first: '2026-11-25', last: '2026-11-25', kinds: ['docs'] },
    { login: '<script>', contributions: 1, prs: [], first: '2026-11-25', last: '2026-11-25', kinds: [] },
  ],
};
const RELEASE = { version: '2.14.2', date: '2026-11-20' };

// ---------- the committed data ----------

test('contributors: data/contributors.json holds handles only, in order, without the maintainers or bots', () => {
  const data = JSON.parse(read('data/contributors.json'));
  assert.match(data.generated, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!read('data/contributors.json').includes('@'), 'no email address');
  const logins = data.contributors.map((c) => c.login.toLowerCase());
  for (const l of ['pacocartones', 'leonmag']) assert.ok(!logins.includes(l), l);
  assert.ok(data.contributors.every((c) => !isBotLogin(c.login)));
  assert.equal(new Set(logins).size, logins.length, 'one entry per person');
  for (const c of data.contributors) {
    assert.match(String(c.login), /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, `${c.login}: a GitHub handle`);
    assert.ok(Number.isInteger(c.contributions) && c.contributions > 0, `${c.login}: contributions`);
    assert.match(String(c.first), /^\d{4}-\d{2}-\d{2}$/, `${c.login}: first`);
  }
  const firsts = data.contributors.map((c) => c.first);
  assert.deepEqual(firsts, [...firsts].sort());
});
