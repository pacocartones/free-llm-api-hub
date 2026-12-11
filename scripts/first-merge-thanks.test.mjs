import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTmpDir } from './lib/tmp.mjs';
import { shellSkip } from './lib/test-tools.mjs';

const skip = shellSkip('workflow shell', ['jq']);
const workflow = readFileSync(new URL('../.github/workflows/first-merge-thanks.yml', import.meta.url), 'utf8');
const script = workflow.split('        run: |\n')[1].split('\n').map((line) => line.replace(/^          /, '')).join('\n');
// Open good first issues as the API lists them: #1 code, #2 Data, #3 Data but assigned, #4 Data but blocked,
// #5 a pull request, #6 Data, #7 code that still carries the old type label. Only #1, #2, #6 and #7 may be suggested.
const DATA = { name: 'Data' };
const GFI = { name: 'good first issue' };
const HW = { name: 'help wanted' };
const ISSUES = JSON.stringify([
  { number: 1, type: { name: 'Task' }, labels: [GFI], assignees: [] },
  { number: 2, type: DATA, labels: [GFI], assignees: [] },
  { number: 3, type: DATA, labels: [GFI], assignees: [{ login: 'someone' }] },
  { number: 4, type: DATA, labels: [GFI, { name: 'blocked' }], assignees: [] },
  { number: 5, labels: [GFI], assignees: [], pull_request: {} },
  { number: 6, type: DATA, labels: [GFI], assignees: [] },
  { number: 7, type: null, labels: [GFI, { name: 'data' }], assignees: [] },
]);
// Open help wanted issues as the API lists them: #10 Data but also a good first issue, #11 Data tracker,
// #12 Data but blocked, #13 Data but assigned, #14 a pull request, #15 code, #16 Data.
// Only #15 and #16 may be suggested.
const HELP = [
  { number: 10, type: DATA, labels: [HW, GFI], assignees: [] },
  { number: 11, type: DATA, labels: [HW, { name: 'tracker' }], assignees: [] },
  { number: 12, type: DATA, labels: [HW, { name: 'blocked' }], assignees: [] },
  { number: 13, type: DATA, labels: [HW], assignees: [{ login: 'someone' }] },
  { number: 14, type: DATA, labels: [HW], assignees: [], pull_request: {} },
  { number: 15, type: { name: 'Task' }, labels: [HW], assignees: [] },
  { number: 16, type: DATA, labels: [HW], assignees: [] },
];
const DATA_PR = 'README.md\ndata/providers.json';
function run(author, type = 'User', { files = 'scripts/x.mjs', failIssues = false, failFiles = false, failHelp = false,
  issues = ISSUES, help = JSON.stringify(HELP) } = {}) {
  const dir = makeTmpDir('thanks-workflow-');
  const log = join(dir, 'calls');
  // Run the actual workflow shell with a local gh double; no GitHub calls.
  writeFileSync(join(dir, 'issues.json'), issues);
  writeFileSync(join(dir, 'help.json'), help);
  writeFileSync(join(dir, 'gh'), [
    '#!/usr/bin/env bash',
    'printf "%s\n" "$*" >> "$CALL_LOG"',
    'if [[ "$*" == *"labels=good"* ]]; then [ -n "$FAIL_ISSUES" ] && exit 1; cat "$ISSUES_FILE"; exit 0; fi',
    'if [[ "$*" == *"labels=help"* ]]; then [ -n "$FAIL_HELP" ] && exit 1; cat "$HELP_FILE"; exit 0; fi',
    'if [[ "$*" == *"/pulls/1/files"* ]]; then [ -n "$FAIL_FILES" ] && exit 1; printf "%s\n" "$PR_FILES"; exit 0; fi',
    'if [[ "$*" == *"--paginate"* ]]; then printf \'[{"user":{"login":"outside-contributor"},"merged_at":"2026-01-01"}]\'; fi',
    '',
  ].join('\n'), { mode: 0o755 });
  const result = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: {
    ...process.env, PATH: `${dir}:${process.env.PATH}`, CALL_LOG: log, ISSUES_FILE: join(dir, 'issues.json'),
    HELP_FILE: join(dir, 'help.json'), FAIL_ISSUES: failIssues ? '1' : '', FAIL_FILES: failFiles ? '1' : '',
    FAIL_HELP: failHelp ? '1' : '', PR_FILES: files,
    AUTHOR: author, AUTHOR_TYPE: type, GH_TOKEN: '', REPO: 'test/repo', NUMBER: '1',
  } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return existsSync(log) ? readFileSync(log, 'utf8') : '';
}
/** The body of the comment the workflow posted, from the call log. */
function comment(log) {
  const at = log.indexOf('-X POST repos/test/repo/issues/1/comments -f body=');
  assert.ok(at >= 0, 'a comment is posted');
  return log.slice(at + '-X POST repos/test/repo/issues/1/comments -f body='.length).replace(/\n$/, '');
}
for (const author of ['pacocartones', 'LeonMAG']) {
  test(`first-merge thanks makes no API call for maintainer ${author}`, { skip }, () => {
    assert.equal(run(author), '');
  });
}
test('first-merge thanks skips bots and still thanks a first external contribution', { skip }, () => {
  assert.equal(run('dependabot[bot]', 'Bot'), '');
  assert.match(run('outside-contributor'), /-X POST repos\/test\/repo\/issues\/1\/comments/);
});
test('first-merge thanks suggests up to three good first issues of the same kind first, filled from the other kind', { skip }, () => {
  const code = run('outside-contributor');
  assert.match(code, /- #1\n- #7\n- #2\n\n/, 'a code pull request gets the code issues first, then Data');
  assert.doesNotMatch(code, /- #[3456]\b/, 'never assigned, blocked or pull requests, and at most three');
  assert.match(code, /CONTRIBUTORS\.md/);
  const data = run('outside-contributor', 'User', { files: DATA_PR });
  assert.match(data, /- #2\n- #6\n- #1\n\n/, 'a pull request that changes data/ gets Data issues first; a type label does not count');
  assert.doesNotMatch(data, /- #[3457]\b/);
  assert.match(data, /repos\/test\/repo\/pulls\/1\/files/);
  assert.match(run('outside-contributor', 'User', { files: 'docs/data/x.md' }), /- #1\n- #7\n- #2\n/, 'only files under the top-level data/ count');
});
test('first-merge thanks says how what it lists is claimed, as CONTRIBUTING.md does', { skip }, () => {
  assert.match(run('outside-contributor'), /\n\nComment `\/take` to claim #1 or #7; #2 is a data issue, not claimed: the first correct pull request is merged\.\n/);
  assert.match(run('outside-contributor', 'User', { files: DATA_PR }), /\n\nComment `\/take` to claim #1; #2 and #6 are data issues, not claimed: the first correct pull request is merged\.\n/);
  const onlyData = JSON.stringify(JSON.parse(ISSUES).filter((i) => i.type?.name === 'Data'));
  const d = comment(run('outside-contributor', 'User', { issues: onlyData }));
  assert.match(d, /- #2\n- #6\n\nData issues are not claimed: open a pull request, and the first correct one is merged\.\n/);
  assert.doesNotMatch(d, /\/take/, 'no /take for issues that are not claimed');
  const onlyCode = JSON.stringify(JSON.parse(ISSUES).filter((i) => i.type?.name !== 'Data'));
  assert.match(comment(run('outside-contributor', 'User', { issues: onlyCode })), /- #1\n- #7\n\nComment `\/take` on one to claim it\.\n/);
});
test('first-merge thanks adds one help wanted issue of the same kind, skipping what is not open to take', { skip }, () => {
  const line = (n) => `Ready for something bigger? #${n} is open and marked help wanted; questions there are welcome.`;
  const code = comment(run('outside-contributor'));
  assert.ok(code.includes(`merged.\n\n${line(15)}\n\nOr pick any good first issue from the [full list](`), code);
  assert.match(code, /^Merged, thank you! You will be listed in CONTRIBUTORS\.md and thanked in the next release notes\. To show your work, \[this link\]\(https:\/\/github\.com\/test\/repo\/pulls\?q=is%3Apr\+is%3Amerged\+author%3Aoutside-contributor\) lists your merged pull requests here\. If the project is useful to you, a star helps others find it\.\n\n/);
  assert.ok(comment(run('outside-contributor', 'User', { files: DATA_PR })).includes(line(16)), 'a data pull request gets the Data one');
  // With no issue of the same kind left, the first other one in the API's order.
  const noCode = JSON.stringify(HELP.filter((i) => i.number !== 15));
  assert.ok(comment(run('outside-contributor', 'User', { help: noCode })).includes(line(16)));
  // Good first issue, tracker, blocked, assigned and pull requests are never the pick.
  const none = JSON.stringify(HELP.filter((i) => i.number < 15));
  assert.doesNotMatch(comment(run('outside-contributor', 'User', { help: none })), /help wanted|#1[0-4]\b/);
});
test('first-merge thanks posts the comment without the help wanted line when that lookup fails', { skip }, () => {
  const log = run('outside-contributor', 'User', { failHelp: true });
  assert.match(log, /labels=help%20wanted/);
  const body = comment(log);
  assert.match(body, /- #1\n- #7\n- #2\n/);
  assert.doesNotMatch(body, /help wanted/);
});
test('first-merge thanks still suggests issues when the changed-files lookup fails', { skip }, () => {
  assert.match(run('outside-contributor', 'User', { failFiles: true }), /- #1\n- #7\n- #2\n/);
});
test('first-merge thanks falls back to the filtered list when the issue lookup fails', { skip }, () => {
  const log = run('outside-contributor', 'User', { failIssues: true });
  assert.doesNotMatch(log, /- #\d/);
  assert.match(log, /label%3A%22good\+first\+issue%22\+no%3Aassignee/);
  assert.match(log, /-X POST repos\/test\/repo\/issues\/1\/comments/);
  const body = comment(log);
  assert.match(body, /the \[open good first issues\]\(.*\) are a good place to start \(comment `\/take` on one to claim it; data issues are not claimed: open a pull request, and the first correct one is merged\)\./);
  assert.ok(body.endsWith('\n\nReady for something bigger? #15 is open and marked help wanted; questions there are welcome.'), 'the help wanted line stays');
  const neither = comment(run('outside-contributor', 'User', { failIssues: true, failHelp: true }));
  assert.ok(neither.endsWith('(comment `/take` on one to claim it; data issues are not claimed: open a pull request, and the first correct one is merged).'), 'the fallback names both claim rules');
});
