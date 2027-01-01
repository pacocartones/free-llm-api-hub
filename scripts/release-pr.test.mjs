// Unit tests of scripts/lib/release-pr.mjs: the pure rules of the release pull request (script 1), the markers the
// `draft` job and scripts/release-publish.sh parse, and the preconditions with injected git and gh runners (no fake gh
// on PATH: it would not work on Windows, and the real gh would run).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_BREAKING, PRECONDITIONS, buildNotes, bumpKind, changelogSection, checkOk, checkSummary, checkTitle, checksGreen, compareVersions,
  contributorsStep, creditSentences, creditsWithStar, STAR_LINE, daysBetween, editSection, fillPlaceholders, findReleasePr, hasBreaking, insertSummary,
  latestNonBotCommit, missingThanks, missingThanksWarning, notesProblems, parseArgs, parsePrBody, prBody, proseOnly, queueState, releaseBranch, releaseCredits, releasePrTitle,
  removeAgentAssisted, repoFromUrl, rule9, runPreconditions, sectionProblems, splitSection, splitVerify, summaryWithCredits,
  thankedHandles, verifySection,
} from './lib/release-pr.mjs';
import { prNumbersFromSubjects } from './lib/changelog-fragments.mjs';

const ARGS = ['2.15.1', '--reason', 'a', '--ok-file', 'ok.txt', '--title-file', 't.txt', '--summary-file', 's.txt'];

test('parseArgs reads the documented command line and refuses anything else', () => {
  const o = parseArgs([...ARGS, '--date', '2026-12-04', '--dry-run']);
  assert.deepEqual([o.version, o.reason, o.okFile, o.titleFile, o.summaryFile, o.date, o.dryRun, o.keepGoing], ['2.15.1', 'a', 'ok.txt', 't.txt', 's.txt', '2026-12-04', true, false]);
  assert.throws(() => parseArgs(ARGS.slice(1)), /Usage/);
  assert.throws(() => parseArgs(['2.15', ...ARGS.slice(1)]), /Usage/);
  assert.throws(() => parseArgs([...ARGS.slice(0, 2), 'd', ...ARGS.slice(3)]), /--reason must be a, b or c/);
  assert.throws(() => parseArgs([...ARGS, '--date', '04-12-2026']), /YYYY-MM-DD/);
  assert.throws(() => parseArgs([...ARGS, '--keep-going']), /only for --dry-run/);
  assert.throws(() => parseArgs([...ARGS, '--push']), /unknown option/);
  assert.throws(() => parseArgs([...ARGS.slice(0, 3), '--title-file', 't', '--summary-file', 's']), /Usage/, 'no --ok-file');
});

test('the OK names exactly the reason given with --reason', () => {
  assert.equal(checkOk('OK for v2.16.0, rule 9 (c): 30 days and new providers.', 'c').ok, true);
  assert.match(checkOk('  \n', 'c').detail, /empty/);
  assert.match(checkOk('OK, release it', 'c').detail, /names no rule-9 reason/);
  assert.match(checkOk('OK (b) or (c)', 'c').detail, /several/);
  assert.match(checkOk('OK under (a)', 'c').detail, /names \(a\) but --reason is \(c\)/);
  assert.equal(checkOk('OK (a)\r\nsecond line', 'a').ok, true, 'CRLF is fine');
});

test('the title is one line "vX.Y.Z — <one line>" with no AI attribution', () => {
  assert.equal(checkTitle('v2.15.1 — Poolside verified again\n', '2.15.1').ok, true);
  assert.equal(checkTitle('v2.15.1 — x', '2.15.1').title, 'v2.15.1 — x');
  assert.equal(checkTitle('v2.15.1 - x', '2.15.1').ok, false, 'an em dash');
  assert.equal(checkTitle('v2.15.2 — x', '2.15.1').ok, false, 'the version');
  assert.equal(checkTitle('v2.15.1 — ', '2.15.1').ok, false);
  assert.equal(checkTitle('v2.15.1 — a\nb', '2.15.1').ok, false);
  assert.equal(checkTitle('v2.15.1 — notes generated with Claude', '2.15.1').ok, false);
});

test('the summary is one paragraph', () => {
  assert.equal(checkSummary('One paragraph\nover two lines.').ok, true);
  assert.equal(checkSummary('').ok, false);
  assert.equal(checkSummary('One.\n\nTwo.').ok, false);
  assert.equal(checkSummary('- a list').ok, false);
  assert.equal(checkSummary('### Heading').ok, false);
});

test('versions, days and the branch name', () => {
  assert.ok(compareVersions('2.15.10', '2.15.9') > 0);
  assert.equal(compareVersions('2.15.0', '2.15.0'), 0);
  assert.equal(daysBetween('2026-11-30', '2026-12-04'), 4);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2, 'UTC days, no daylight-saving drift');
  assert.equal(releaseBranch('2.15.1'), 'chore/release-2-15-1');
  assert.equal(releasePrTitle('2.16.0'), 'chore(release): v2.16.0', 'the subject of the release commit, which the commit policy accepts');
  assert.equal(repoFromUrl('https://github.com/pacocartones/free-llm-api-hub'), 'pacocartones/free-llm-api-hub');
  assert.equal(repoFromUrl('git@github.com:pacocartones/free-llm-api-hub.git'), 'pacocartones/free-llm-api-hub');
  assert.equal(repoFromUrl('https://example.com/x/y'), null);
});

test('bumpKind classifies major, minor and patch version bumps', () => {
  assert.equal(bumpKind('2.15.1', '3.0.0'), 'major');
  assert.equal(bumpKind('2.15.1', '2.16.0'), 'minor');
  assert.equal(bumpKind('2.15.1', '2.15.2'), 'patch');
});

const RELEASES = [
  { version: '2.14.0', date: '2026-11-19' }, { version: '2.14.1', date: '2026-11-20' },
  { version: '2.14.2', date: '2026-11-20' }, { version: '2.15.0', date: '2026-12-04' },
];

test('rule 9: same day only under (a), no weekly limit, (c) after 30 days, never before the last release', () => {
  const r = (version, date, reason) => rule9({ version, date, reason, releases: RELEASES });
  assert.equal(r('2.15.1', '2026-12-04', 'a').ok, true, 'a correction the same day');
  assert.match(r('2.15.1', '2026-12-04', 'b').detail, /needs reason \(a\)/);
  assert.match(r('2.15.1', '2026-12-03', 'a').detail, /before the previous release/);
  assert.match(r('2.16.0', '2026-12-04', 'b').detail, /needs reason \(a\)/, 'a minor release too');
  assert.equal(r('2.16.0', '2026-12-05', 'b').ok, true, 'a minor release the day after another');
  assert.match(r('2.16.0', '2026-12-11', 'c').detail, /\(c\) needs 30 days/);
  assert.equal(r('2.16.0', '2027-01-02', 'c').ok, false, '29 days');
  assert.equal(r('2.16.0', '2027-01-03', 'c').ok, true, '30 days');
  assert.equal(r('3.0.0', '2026-12-05', 'b').ok, true, 'a major release the day after a minor one');
  assert.equal(r('2.15.1', '2026-12-05', 'b').ok, true, 'a patch the next day');
  assert.equal(rule9({ version: '1.0.0', date: '2026-01-01', reason: 'b', releases: [] }).ok, true);
  // Only releases before this version count: a later tag is not "the previous release".
  assert.equal(rule9({ version: '2.15.1', date: '2026-12-05', reason: 'b', releases: [...RELEASES, { version: '2.16.0', date: '2026-12-05' }] }).ok, true);
});

test('the latest non-bot commit skips the regeneration bot but not a queue merge', () => {
  const log = [
    ['a'.repeat(40), 'free-llm-api-hub-regen[bot]', 'chore(generated): regenerate derived files for 28d2915'],
    ['b'.repeat(40), 'free-llm-api-hub-regen[bot]', 'Merge pull request #1237 from pacocartones/feat/x'],
    ['c'.repeat(40), 'Paco Cartones', 'older'],
  ].map((x) => x.join('\x1f')).join('\n');
  assert.equal(latestNonBotCommit(log).sha, 'b'.repeat(40));
  assert.equal(latestNonBotCommit(log.split('\n')[0]), null);
  assert.equal(latestNonBotCommit(['d'.repeat(40), 'dependabot[bot]', 'chore(deps): bump'].join('\x1f') + '\n' + log.split('\n')[2]).sha, 'c'.repeat(40));
});

test('checks are green when every name finished and none failed, whatever their number', () => {
  const run = (name, status, conclusion = null) => ({ name, status, conclusion });
  assert.equal(checksGreen([run('Dataset integrity', 'completed', 'success'), run('An optional check', 'completed', 'skipped')]).ok, true);
  assert.equal(checksGreen([run('Dispatch', 'completed', 'cancelled'), run('Dispatch', 'completed', 'success')]).ok, true, 'a run a concurrency group cancelled next to one that finished');
  const failing = checksGreen([run('Dataset integrity', 'completed', 'failure'), run('Windows tests', 'in_progress')]);
  assert.equal(failing.ok, false);
  assert.match(failing.detail, /failed: Dataset integrity \(failure\)/);
  assert.match(checksGreen([run('Windows tests (shard 1/3)', 'in_progress')]).detail, /still running: Windows tests/);
  assert.match(checksGreen([run('X', 'completed', 'cancelled')]).detail, /failed: X \(cancelled\)/);
  assert.match(checksGreen([]).detail, /no check ran/);
  assert.equal(checksGreen([run('X', 'completed', 'success')], { state: 'pending', total_count: 0 }).ok, true, 'no commit status at all');
  assert.equal(checksGreen([run('X', 'completed', 'success')], { state: 'failure', total_count: 1 }).ok, false);
});

test('the queue is idle only with no train branch and no approved pull request', () => {
  assert.equal(queueState({ trainBranches: [], pulls: [{ number: 1, labels: [{ name: 'bug' }], auto_merge: null }] }).ok, true);
  const busy = queueState({ trainBranches: ['ci/merge-train-20261204-101010'], pulls: [
    { number: 2, labels: [{ name: 'merge-train' }], auto_merge: null }, { number: 3, labels: [], auto_merge: { merge_method: 'merge' } }] });
  assert.equal(busy.ok, false);
  assert.match(busy.detail, /ci\/merge-train-20261204-101010.*#3 \(auto-merge\)/);
  assert.doesNotMatch(busy.detail, /#2/, 'the retired merge-train label alone is no approval');
  assert.equal(queueState({ trainBranches: [], pulls: [{ number: 2, labels: [{ name: 'merge-train' }], auto_merge: null }] }).ok, true, 'only the merge-train label, no auto-merge: idle');
});

const CHANGELOG = `# Changelog

## [Unreleased]

## [2.15.1] — 2026-12-05

### Added

- Provider X (agent-assisted, #1300). Thanks @alice.

### Fixed

- Re-verified Y (agent-assisted, official pages only, read 2026-12-04) (#1301).
- Fixed Z (agent-assisted) (#1302). Thanks alvaro (@bob-a11y) and @alice.

## [2.15.0] — 2026-12-04

Old summary (agent-assisted).
`;

test('the summary goes first in the new section, and agent-assisted is removed there only', () => {
  let text = insertSummary(CHANGELOG, '2.15.1', 'A small correction.\n');
  let count = 0;
  text = editSection(text, '2.15.1', (b) => { const r = removeAgentAssisted(b); count = r.count; return r.text; });
  assert.equal(count, 3);
  const s = changelogSection(text, '2.15.1');
  assert.equal(s.date, '2026-12-05');
  assert.ok(s.body.startsWith('\nA small correction.\n\n### Added'), JSON.stringify(s.body.slice(0, 40)));
  assert.match(s.body, /Provider X \(#1300\)\. Thanks @alice\./);
  assert.match(s.body, /Re-verified Y \(official pages only, read 2026-12-04\) \(#1301\)/);
  assert.match(s.body, /Fixed Z \(#1302\)/);
  assert.match(text, /Old summary \(agent-assisted\)\./, 'older sections are untouched');
  assert.throws(() => changelogSection(CHANGELOG, '9.9.9'), /no "## \[9\.9\.9\]/);
  assert.deepEqual(removeAgentAssisted('- A (agent-assisted reading) (#1).'), { text: '- A (agent-assisted reading) (#1).', count: 0 });
});

test('the section checks stop on uncited entries, AI attribution, placeholders and HTML comments', () => {
  const ok = 'Summary.\n\n### Added\n\n- Thing (#12). Thanks @a.\n- `<slug>` pages and "Is <Provider> API free?" (#13).\n- Files generated by `scripts/x.mjs` (#14).';
  assert.deepEqual(sectionProblems(ok), []);
  const bad = (extra) => sectionProblems(`Summary.\n\n### Added\n\n- Thing (#12).\n${extra}`);
  assert.match(bad('- No number.').join(), /no pull request number \(rule 5\): CHANGELOG\.md: No number/);
  assert.match(bad('- Generated with Claude Code (#1).').join(), /AI attribution/);
  assert.match(bad('- X (#1).\n  Co-authored-by: someone').join(), /Co-authored-by/);
  assert.match(bad('- Ships in vX.Y.Z (#1).').join(), /vX\.Y\.Z/);
  assert.match(bad('- Count is [RECOUNT] (#1).').join(), /RECOUNT/);
  assert.match(bad('- <one-line summary> (#1).').join(), /<…>/);
  assert.match(bad('- X (#1). <!-- note -->').join(), /HTML comment/);
  assert.match(bad('- X (agent-assisted reading) (#1).').join(), /agent-assisted/);
  assert.match(bad('Loose text (#1).').join(), /neither an entry/, 'the #1192 check');
  assert.match(sectionProblems('Summary.\n\n### Added\n\n- X (#5).', { prs: new Set([7]) }).join(), /only issue numbers/);
  assert.deepEqual(sectionProblems('Summary.\n\n### Added\n\n- X (#7).', { prs: new Set([7]) }), []);
});

test('thanked handles come from "Thanks"/"Thank you" clauses, in order, once each', () => {
  assert.deepEqual(thankedHandles('- A (#1). Thanks @a.\n- B (#2). Thanks alvaro (@b-1) and @a.\n- C mentions @c (#3).\n- D (#4). Thank you\n  @d.'), ['a', 'b-1', 'd']);
});

test('the notes are the CHANGELOG section as it is, then ### Verify with its four placeholders', () => {
  const body = 'Summary line. Returning contributors: @bob (#2). No breaking changes.\n\n### Added\n\n- New (#1).\n\n### Removed\n\n- Gone (#3).\n\n### Fixed\n\n- Fix (#2). Thanks @bob.\n';
  const { notes } = buildNotes({ version: '2.15.1', from: '2.15.0', body });
  const { before, verify } = splitVerify(notes);
  assert.equal(before, body.trim(), 'nothing added, removed or moved before ### Verify');
  assert.equal(verify, verifySection('2.15.1'));
  assert.equal(notes.split(NO_BREAKING).length, 2, '"No breaking changes." once, from the summary');
  assert.doesNotMatch(notes, /### Contributors/);
  assert.equal(buildNotes({ version: '2.15.1', from: '2.15.0', body: 'S.\n\n### Added\n\n- X (#1).' }).notes.includes(NO_BREAKING), false, 'buildNotes never adds it');
  assert.deepEqual(notesProblems(notes, { allowPlaceholders: true }), []);
  assert.match(notesProblems(notes).join(), /unfilled placeholder/);
  assert.match(notes, /git switch --detach refs\/remotes\/origin\/tags\/v2\.15\.1\n/, 'Verify uses the fetched origin tag');
  assert.throws(() => buildNotes({ version: '3.0.0', from: '2.15.0', body }), /major version: the section needs a "### Changed" entry starting with "\*\*BREAKING:\*\* "/);
  const majorBody = 'S.\n\n### Changed\n\n- **BREAKING:** Renamed (#9).\n\n### Added\n\n- X (#1).';
  assert.equal(hasBreaking(majorBody), true);
  assert.equal(splitVerify(buildNotes({ version: '3.0.0', from: '2.15.0', body: majorBody }).notes).before, majorBody);
  assert.throws(() => buildNotes({ version: '2.16.0', from: '2.15.0', body: 'S.\n\n### Changed\n\n- **BREAKING:** X (#1).' }), /not a major version but an entry of "### Changed" starts with/);
  assert.throws(() => buildNotes({ version: '2.16.0', from: '2.15.0', body: 'S.\n\n### Changed and fixed\n\n- X (#1).' }), /unknown section\(s\)[^\n]*Changed and fixed/);
  assert.throws(() => buildNotes({ version: '2.16.0', from: '2.15.0', body: '### Added\n\n- X (#1).' }), /no summary/);
});

const CONTRIBUTORS = [ // as data/contributors.json lists them: maintainers and bots are already left out
  { login: 'old-hand', prs: [40, 120], first: '2026-08-01' },
  { login: 'zed', prs: [131, 125], first: '2026-12-06' },
  { login: 'amy', prs: [133], first: '2026-12-06' },
  { login: 'Bea', prs: [70, 128], first: '2026-09-02' },
  { login: 'idle', prs: [50], first: '2026-08-20' },
];
const CYCLE_BODY = '### Added\n\n- A (#125, #131). Thanks @zed.\n- B (#140). Thanks @ghost-writer and @pacocartones.\n\n### Fixed\n\n- C (#133). Thanks @amy and @dependabot[bot].';

test('the credits name every author of the cycle, first-time (every pull request in the cycle) then returning, sorted by first contribution then handle', () => {
  const cyclePrs = prNumbersFromSubjects('Merge pull request #140 from x/y\nMerge pull request #133 from amy/c\nfix: a (#131)\nMerge pull request #128 from Bea/b\nMerge pull request #125 from zed/a\nchore: regenerate');
  assert.deepEqual([...cyclePrs].sort((a, b) => a - b), [125, 128, 131, 133, 140]);
  const credits = creditSentences({ contributors: CONTRIBUTORS, cyclePrs, body: CYCLE_BODY });
  assert.equal(credits, 'First-time contributors: @amy (#133), @zed (#125, #131) and @ghost-writer (#140). Returning contributors: @Bea (#128).');
  assert.doesNotMatch(credits, /old-hand|idle|pacocartones|dependabot/, 'no pull request this cycle, a maintainer, a bot');
  assert.equal(creditSentences({ contributors: CONTRIBUTORS, cyclePrs: new Set([128]) }), 'Returning contributors: @Bea (#128).');
  assert.equal(creditSentences({ contributors: CONTRIBUTORS, cyclePrs: new Set([133]) }), 'First-time contributors: @amy (#133).');
});

test('first-time is decided by pull requests, not dates: a first pull request merged on the previous release\'s day after its tag', () => {
  const sameDay = [ // the previous release is dated 2026-12-11; its tag came before #1359 merged that day
    { login: 'Daron', prs: [1359], first: '2026-12-11' },
    { login: 'early', prs: [1300, 1360], first: '2026-12-11' }, // #1300 merged that day before the tag
  ];
  assert.equal(creditSentences({ contributors: sameDay, cyclePrs: new Set([1359, 1360]) }),
    'First-time contributors: @Daron (#1359). Returning contributors: @early (#1360).');
});

test('a thanked handle data/contributors.json does not know is first-time, unless an earlier section thanks it or its pull request is not of this cycle', () => {
  const credits = (over = {}) => creditSentences({ contributors: [], cyclePrs: new Set([1566]), body: '### Added\n\n- T (#1561, #1566). Thanks @new-hand.', ...over });
  assert.equal(credits(), 'First-time contributors: @new-hand (#1566).');
  assert.equal(credits({ thankedBefore: ['New-Hand'] }), 'Returning contributors: @new-hand (#1566).');
  assert.equal(credits({ cyclePrs: new Set([9]) }), 'Returning contributors: @new-hand (#1561, #1566).');
  assert.equal(credits({ body: '### Added\n\n- T (#1566). Thanks @new-hand.\n- U (#40). Thanks @new-hand.' }), 'Returning contributors: @new-hand (#40, #1566).');
  const known = [{ login: 'new-hand', prs: [40, 1566], first: '2026-08-01' }];
  assert.equal(credits({ contributors: known }), 'Returning contributors: @new-hand (#1566).', 'the file decides for a handle it knows');
});

test('release:pr reads who was thanked before from CHANGELOG.md on origin/main', () => {
  const credits = (changelog) => releaseCredits({
    git: (args) => { assert.deepEqual(args, ['show', 'refs/remotes/origin/main:CHANGELOG.md']); return changelog; },
    contributors: [], cyclePrs: new Set([1566]), body: '### Added\n\n- T (#1566). Thanks @new-hand.',
  });
  assert.equal(credits('## [2.17.0] — 2026-12-22\n\n### Fixed\n\n- C (#9). Thanks @amy.\n'), `First-time contributors: @new-hand (#1566). ${STAR_LINE}`);
  assert.equal(credits('## [2.17.0] — 2026-12-22\n\n### Fixed\n\n- C (#9). Thanks @new-hand.\n'), `Returning contributors: @new-hand (#1566). ${STAR_LINE}`);
});

test('the release notes add the star line after the credits, and only when someone is credited', () => {
  assert.equal(STAR_LINE, 'Thank you all. If the project is useful to you, a ⭐ on the repository helps other people find it.');
  assert.equal(creditsWithStar('Returning contributors: @Bea (#128).'), `Returning contributors: @Bea (#128). ${STAR_LINE}`);
  assert.equal(creditsWithStar(''), '', 'nobody credited: the notes ask for nothing');
});

test('no credit sentence when nobody is credited, and "No breaking changes." exactly once at the end of the summary', () => {
  const none = creditSentences({ contributors: CONTRIBUTORS, cyclePrs: new Set([999]), body: '### Fixed\n\n- C (#999). Thanks @pacocartones.' });
  assert.equal(none, '');
  assert.equal(summaryWithCredits({ summary: 'Data only.\n', credits: none }), 'Data only. No breaking changes.');
  assert.equal(summaryWithCredits({ summary: 'Data only. No breaking changes.', credits: 'Returning contributors: @Bea (#128).' }),
    'Data only. Returning contributors: @Bea (#128). No breaking changes.', 'the credits go before it, the sentence is not repeated');
  assert.equal(summaryWithCredits({ summary: 'No breaking changes. Ten providers updated.', credits: 'Returning contributors: @Bea (#128).' }),
    'Ten providers updated. Returning contributors: @Bea (#128). No breaking changes.', 'moved to the end from wherever it stands');
  assert.equal(summaryWithCredits({ summary: 'A major release.', credits: 'Returning contributors: @Bea (#128).', breaking: true }),
    'A major release. Returning contributors: @Bea (#128).', 'not added when an entry is breaking');
  const body = insertSummary('## [2.16.0] — 2026-12-11\n\n### Added\n\n- A (#125).\n\n## [2.15.0] — 2026-12-04\n\nOld.\n', '2.16.0',
    summaryWithCredits({ summary: 'S. No breaking changes.', credits: 'Returning contributors: @Bea (#128).' }));
  const notes = buildNotes({ version: '2.16.0', from: '2.15.0', body: changelogSection(body, '2.16.0').body }).notes;
  assert.equal(notes.split(NO_BREAKING).length, 2, notes);
});

test('rule 5: an outside contributor\'s entry without "Thanks @<author>" gets one warning naming the file and the pull request', () => {
  const contributors = [...CONTRIBUTORS, { login: 'LeonMAG', prs: [900] }, { login: 'dependabot[bot]', prs: [901] }];
  const fragments = [
    { name: 'thanked.md', text: '### Added\n\n- A (#125). Thanks @zed.\n' },
    { name: 'thanked-other-case.md', text: '### Added\n\n- B (#128). Thanks @bea.\r\n' },
    { name: 'unthanked.md', text: '### Fixed\n\n- C, a fix to the limits (#133).\n- E (#131). Thanks @zed.\n' },
    { name: 'maintainer.md', text: '### Changed\n\n- D (#900).\n- F (#901).\n- G (#999), by nobody listed.\n' },
  ];
  const list = missingThanks(fragments, contributors);
  assert.deepEqual(list, ['unthanked.md: C, a fix to the limits (#133).… (#133 by @amy)']);
  assert.equal(missingThanksWarning(list),
    'release:pr: warning: 1 changelog entry cites a pull request by an outside contributor without "Thanks @<author>" (RELEASING.md rule 5); add it in a normal pull request:\n  - unthanked.md: C, a fix to the limits (#133).… (#133 by @amy)');
  assert.deepEqual(missingThanks(fragments.slice(0, 2), contributors), [], 'thanked, also in another letter case');
  assert.deepEqual(missingThanks([fragments[3]], contributors), [], 'a maintainer\'s, a bot\'s and an unknown author\'s entry');
  assert.equal(missingThanks([{ name: 'thanks-someone-else.md', text: '- H (#133). Thanks @zed.' }], contributors).length, 1, 'thanking someone else is not thanking the author');
  assert.equal(missingThanksWarning([]), '');
});

test('the checklist line of npm run contributors never carries gh\'s error, which goes to the terminal', () => {
  const error = 'gh: HTTP 401: Bad credentials (https://api.github.com/graphql)';
  const step = contributorsStep({ gh: { status: 1, out: `> contributors\n${error}\n` }, plain: { status: 0, out: 'contributors: wrote data/contributors.json and CONTRIBUTORS.md: 12 people, 900 commits' } });
  assert.deepEqual([step.ok, step.detail], [true, 'without --gh (GitHub data unavailable); 12 people']);
  assert.ok(step.log.includes(error), 'the whole error is printed for whoever runs it');
  const body = prBody({ version: '2.15.1', reason: 'a', ok: 'OK (a)', title: 'v2.15.1 — A fix', notes: `S.\n\n${verifySection('2.15.1')}\n`,
    checklist: [{ label: 'npm run contributors', ok: step.ok, detail: step.detail }] });
  assert.doesNotMatch(body, /401|credentials|graphql/i);
  assert.match(body, /^- OK npm run contributors: without --gh \(GitHub data unavailable\); 12 people$/m);
  const ok = contributorsStep({ gh: { status: 0, out: 'contributors: wrote data/contributors.json and CONTRIBUTORS.md: 12 people' } });
  assert.deepEqual([ok.ok, ok.detail, ok.log], [true, 'with --gh; 12 people', '']);
  // Without --gh it can fail too; its output may carry local paths or git messages, so it goes to the terminal only.
  const local = 'fatal: not a git repository: /home/publisher/src/hub/.git';
  const failed = contributorsStep({ gh: { status: 1, out: `${error}\n` }, plain: { status: 1, out: `> contributors\n${local}\nError: exit 128\n` } });
  assert.deepEqual([failed.ok, failed.detail], [false, 'failed; see the terminal']);
  assert.ok(failed.log.includes(local) && failed.log.includes(error), 'both outputs are printed for whoever runs it');
  const failedBody = prBody({ version: '2.15.1', reason: 'a', ok: 'OK (a)', title: 'v2.15.1 — A fix', notes: `S.\n\n${verifySection('2.15.1')}\n`,
    checklist: [{ label: 'npm run contributors', ok: failed.ok, detail: failed.detail }] });
  assert.doesNotMatch(failedBody, /publisher|not a git repository|exit 128|401/);
  assert.match(failedBody, /npm run contributors: failed; see the terminal$/m);
});

test('placeholders are filled once each, with valid values, and nothing else may remain', () => {
  const notes = `S.\n\n${verifySection('2.15.1')}\n`;
  const values = { commit: 'a'.repeat(40), toolingCommit: 'b'.repeat(40), nodeVersion: '24.22.3', providersSha256: 'c'.repeat(64) };
  const filled = fillPlaceholders(notes, values);
  assert.match(filled, new RegExp(`Data commit: \`${'a'.repeat(40)}\`\\.`));
  assert.match(filled, /Node: `24\.22\.3`/);
  assert.doesNotMatch(filled, /\{\{/);
  assert.deepEqual(notesProblems(filled), []);
  assert.throws(() => fillPlaceholders(notes, { ...values, nodeVersion: 'v24' }), /nodeVersion/);
  assert.throws(() => fillPlaceholders(notes.replace('{{commit}}', 'x'), values), /\{\{commit\}\} appears 0 time/);
  assert.throws(() => fillPlaceholders(`${notes}{{commit}}`, values), /appears 2 time/);
  assert.throws(() => fillPlaceholders(`${notes}{{other}}`, values), /unknown/);
});

const BODY_ARGS = { version: '2.15.1', reason: 'a', ok: 'OK v2.15.1 under rule 9 (a).\nSecond line.', title: 'v2.15.1 — A fix',
  checklist: [{ label: 'full clone', ok: true, detail: 'yes' }, { label: 'contributors', ok: null, detail: 'without --gh' }], notes: `S.\n\nNo breaking changes.\n\n${verifySection('2.15.1')}\n` };

test('the pull request body carries the markers in order and parses back', () => {
  const body = prBody(BODY_ARGS);
  const at = ['Release reason: (a)', '> OK v2.15.1', 'Release title: v2.15.1 — A fix', '## Checklist', '- OK full clone: yes', '- NOTE contributors', '## Release notes (v2.15.1)', '<!-- end of release notes -->', '## After merge'].map((m) => body.indexOf(m));
  assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])), at.join());
  assert.match(body, /merge queue stays held until the tag `v2\.15\.1` exists/);
  const p = parsePrBody(body, '2.15.1');
  assert.deepEqual([p.reason, p.ok, p.title], ['a', BODY_ARGS.ok, 'v2.15.1 — A fix']);
  assert.equal(p.notes, BODY_ARGS.notes);
  assert.equal(parsePrBody(body.replace(/\n/g, '\r\n'), '2.15.1').title, 'v2.15.1 — A fix', 'CRLF');
  assert.equal(parsePrBody(`${body}\n---\n_A footer added later_\n`, '2.15.1').notes, BODY_ARGS.notes, 'text after the end marker is ignored');
  const { before, verify } = splitVerify(p.notes);
  assert.equal(before, 'S.\n\nNo breaking changes.');
  assert.ok(verify.startsWith('### Verify\n'));
});

test('the body parser stops on a missing, repeated or empty marker', () => {
  const body = prBody(BODY_ARGS);
  assert.throws(() => parsePrBody(body.replace('Release reason: (a)', 'Reason: (a)'), '2.15.1'), /missing marker: Release reason/);
  assert.throws(() => parsePrBody(`${body}\nRelease title: again\n`, '2.15.1'), /appears 2 times: Release title/);
  assert.throws(() => parsePrBody(body.replace('## Release notes (v2.15.1)', '## Release notes (v2.15.2)'), '2.15.1'), /missing marker: ## Release notes \(v2\.15\.1\)/);
  assert.throws(() => parsePrBody(`${body}\n<!-- end of release notes -->\n`, '2.15.1'), /appears 2 times: <!-- end/);
  assert.throws(() => parsePrBody(body.replace(/^> .*$/gm, '>'), '2.15.1'), /quoted OK .* is empty/);
  assert.throws(() => splitVerify('S.\n\n### Verify\n\n### Verify\n'), /appears 2 times: ### Verify/);
  assert.throws(() => splitVerify('S.'), /missing marker: ### Verify/);
});

test('the release pull request is the one merged chore/release-x-y-z whose merge commit is the tag commit', () => {
  const C = 'f'.repeat(40);
  const pr = (number, ref, merged = true, sha = C) => ({ number, head: { ref }, merged_at: merged ? '2026-12-05T10:00:00Z' : null, merge_commit_sha: sha });
  assert.equal(findReleasePr([pr(1, 'feat/x'), pr(2, 'chore/release-2-15-1'), pr(3, 'chore/release-2-15-1', false)], { commit: C, version: '2.15.1' }).number, 2);
  assert.throws(() => findReleasePr([pr(1, 'chore/release-2-15-1', true, 'e'.repeat(40))], { commit: C, version: '2.15.1' }), /no merged pull request/);
  assert.throws(() => findReleasePr([pr(1, 'chore/release-2-15-1'), pr(2, 'chore/release-2-15-1')], { commit: C, version: '2.15.1' }), /2 merged pull requests.*#1, #2/);
});

// --- preconditions with injected runners -----------------------------------------------------------------------

const MAIN = '1'.repeat(40);
const TAGS = { 'v2.14.2': '2026-11-20', 'v2.15.0': '2026-12-04' };
function fakeGit(over = {}) {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    const k = args.join(' ');
    for (const [pattern, answer] of Object.entries(over)) if (k.startsWith(pattern)) { if (answer instanceof Error) throw answer; return answer; }
    if (k === 'rev-parse --is-shallow-repository') return 'false\n';
    if (k === 'status --porcelain --untracked-files=all') return '';
    if (k.startsWith('fetch ')) return '';
    if (k === 'rev-parse refs/remotes/origin/main^{commit}') return `${MAIN}\n`;
    if (k === 'show refs/remotes/origin/main:data/providers.json') return JSON.stringify({ version: '2.15.0', generated: '2026-12-04' });
    if (k === 'for-each-ref --format=%(refname) refs/remotes/origin/tags/') return Object.keys(TAGS).map((t) => `refs/remotes/origin/tags/${t}`).join('\n');
    if (k.startsWith('for-each-ref') || k.startsWith('ls-remote')) return '';
    if (k.startsWith('merge-base --is-ancestor')) return '';
    const shown = /^show refs\/remotes\/origin\/tags\/(v[\d.]+)\^\{commit\}:data\/providers\.json$/.exec(k);
    if (shown) return JSON.stringify({ version: shown[1].slice(1), generated: TAGS[shown[1]] });
    if (k.startsWith('log --first-parent')) return [`${'2'.repeat(40)}\x1fregen[bot]\x1fchore(generated): x`, `${MAIN}\x1fregen[bot]\x1fMerge pull request #9 from a/b`].join('\n');
    if (k === 'ls-tree --name-only refs/remotes/origin/main:changes/unreleased') return '.gitkeep\nREADME.md\na.md\nb.md\n';
    throw new Error(`unexpected git ${k}`);
  };
  return { git, calls };
}
function fakeGh(over = {}) {
  const calls = [];
  const gh = (args) => {
    const k = args.join(' ');
    calls.push(k);
    for (const [pattern, answer] of Object.entries(over)) if (k.includes(pattern)) return JSON.stringify(answer);
    if (/releases\?per_page=100&page=1$/.test(k)) return JSON.stringify([{ tag_name: 'v2.15.0', draft: false }]);
    if (k.includes(`/commits/${MAIN}/check-runs`)) return JSON.stringify({ check_runs: [{ name: 'Dataset integrity', status: 'completed', conclusion: 'success' }] });
    if (k.includes(`/commits/${MAIN}/status`)) return JSON.stringify({ state: 'pending', total_count: 0 });
    if (/pulls\?state=open&per_page=100&page=1$/.test(k)) return JSON.stringify([{ number: 5, labels: [], auto_merge: null }]);
    throw new Error(`unexpected gh ${k}`);
  };
  return { gh, calls };
}
const ctxFor = ({ git = fakeGit().git, gh = fakeGh().gh, reason = 'a', date = null, ok = 'OK (a)' } = {}) => ({
  opts: { version: '2.15.1', reason, date }, git, gh, repo: 'o/r', today: '2026-12-04',
  okText: ok, titleText: 'v2.15.1 — Fix\n', summaryText: 'Summary.',
});

test('every precondition passes on a ready repository, and reads only through the injected runners', () => {
  const g = fakeGit(); const h = fakeGh(); const printed = [];
  const ctx = ctxFor({ git: g.git, gh: h.gh });
  const results = runPreconditions(ctx, { print: (l) => printed.push(l) });
  assert.deepEqual(results.map((r) => [r.id, r.ok]), PRECONDITIONS.map((p) => [p.id, true]), JSON.stringify(results, null, 1));
  assert.ok(printed.every((l) => l.startsWith('OK ')));
  assert.equal(ctx.from, '2.15.0');
  assert.equal(ctx.fragments, 2);
  assert.ok(g.calls.includes('fetch --no-tags --prune origin +refs/heads/main:refs/remotes/origin/main +refs/tags/*:refs/remotes/origin/tags/*'), 'the explicit refspec');
  assert.ok(h.calls.some((c) => c.includes(`commits/${MAIN}/check-runs`)), 'the checks of the merge commit, not of the bot commit');
  assert.ok(!g.calls.some((c) => / refs\/tags\//.test(c) && !c.includes('origin/tags')), 'never a local tag');
});

test('the preconditions stop at the first STOP, or carry on with keepGoing', () => {
  const dirty = fakeGit({ 'status --porcelain': ' M README.md\n' });
  const r = runPreconditions(ctxFor({ git: dirty.git }));
  assert.deepEqual(r.map((x) => [x.id, x.ok]), [['clone', false]]);
  assert.ok(!dirty.calls.some((c) => c.startsWith('fetch')), 'nothing after the first STOP');
  const busy = fakeGh({ 'pulls?state=open': [{ number: 7, labels: [], auto_merge: { merge_method: 'merge' } }] });
  const all = runPreconditions(ctxFor({ gh: busy.gh }), { keepGoing: true });
  assert.equal(all.length, PRECONDITIONS.length);
  assert.deepEqual(all.filter((x) => !x.ok).map((x) => x.id), ['queue']);
});

test('each precondition stops on its own condition', () => {
  const stopAt = (ctx) => runPreconditions(ctx).at(-1);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'rev-parse --is-shallow-repository': 'true' }).git })).detail, /shallow/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'show refs/remotes/origin/main:data/providers.json': JSON.stringify({ version: '2.15.1' }) }).git })).detail, /not greater/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'for-each-ref --format=%(refname) refs/remotes/origin/tags/v2.15.1': 'refs/remotes/origin/tags/v2.15.1\n' }).git })).detail, /tag v2\.15\.1 already exists/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'ls-remote --heads origin refs/heads/chore/release-2-15-1': 'x\trefs/heads/chore/release-2-15-1\n' }).git })).detail, /branch chore\/release-2-15-1 already exists/);
  assert.match(stopAt(ctxFor({ gh: fakeGh({ 'releases?per_page=100&page=1': [{ tag_name: 'v2.15.1', draft: true }] }).gh })).detail, /release for v2\.15\.1 already exists \(draft\)/);
  assert.match(stopAt(ctxFor({ reason: 'b', ok: 'OK (b)' })).detail, /needs reason \(a\)/);
  assert.match(stopAt(ctxFor({ date: '2026-12-05' })).detail, /after today/);
  assert.match(stopAt(ctxFor({ gh: fakeGh({ '/check-runs': { check_runs: [{ name: 'Windows tests', status: 'in_progress', conclusion: null }] } }).gh })).detail, /still running: Windows tests/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'ls-remote --heads origin refs/heads/ci/merge-train-*': 'x\trefs/heads/ci/merge-train-1\n' }).git })).detail, /train branch/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ 'ls-tree': '.gitkeep\nREADME.md\n' }).git })).detail, /no fragment/);
  assert.match(stopAt(ctxFor({ ok: 'OK (c)' })).detail, /names \(c\) but --reason is \(a\)/);
  assert.match(stopAt({ ...ctxFor(), titleText: 'v2.15.1: Fix' }).detail, /title must read/);
  assert.match(stopAt({ ...ctxFor(), summaryText: '' }).detail, /summary file is empty/);
  assert.match(stopAt(ctxFor({ git: fakeGit({ fetch: new Error('could not read from remote') }).git })).detail, /could not read from remote/, 'an exception is a STOP');
});

test('the CHANGELOG heading is matched only for a real version, escaped', () => {
  assert.throws(() => changelogSection(CHANGELOG, '2.15.1|.*'), /not a version/);
  assert.throws(() => changelogSection('## [2x15x1] — 2026-12-05\n', '2.15.1'), /no "## \[2\.15\.1\]/, 'dots are literal');
});

test('splitSection splits summary and ### sections', () => {
  assert.deepEqual(
    splitSection('Intro line.\n\n### Added\n\n- one\n\n### Fixed\n- two\n'),
    {
      summary: 'Intro line.',
      sections: [
        { heading: 'Added', body: '- one' },
        { heading: 'Fixed', body: '- two' },
      ],
    },
  );
  assert.deepEqual(splitSection('### Added\n- one'), {
    summary: '',
    sections: [{ heading: 'Added', body: '- one' }],
  });
  assert.deepEqual(splitSection('Just text'), {
    summary: 'Just text',
    sections: [],
  });
  assert.deepEqual(splitSection('### Empty'), {
    summary: '',
    sections: [{ heading: 'Empty', body: '' }],
  });
});

test('proseOnly strips fenced blocks, empties inline code, and normalizes CRLF', () => {
  assert.equal(proseOnly('a `b <!-- c -->` d'), 'a `` d');

  const fenced = proseOnly('x\n```\n<!-- y -->\n```\nz');
  assert.ok(!fenced.includes('<!-- y -->'));
  assert.ok(fenced.includes('x'));
  assert.ok(fenced.includes('z'));

  assert.equal(proseOnly('e\r\n'), 'e\n');
});
