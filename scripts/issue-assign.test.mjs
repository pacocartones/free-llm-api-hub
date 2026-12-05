import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTmpDir } from './lib/tmp.mjs';
import { shellSkip } from './lib/test-tools.mjs';

const skip = shellSkip('workflow shell', ['jq']);
const workflow = readFileSync(new URL('../.github/workflows/issue-assign.yml', import.meta.url), 'utf8');
const contributing = readFileSync(new URL('../CONTRIBUTING.md', import.meta.url), 'utf8');
const script = workflow.split('        run: |\n')[1].split('\n').map((line) => line.replace(/^          /, '')).join('\n');
const MAX_OPEN = Number(workflow.match(/^\s+MAX_OPEN: '(\d+)'$/m)?.[1]);
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];

// Runs the workflow's own shell with a local gh double: `gh issue list` answers OPEN (the commenter's open assigned issues),
// and every gh call is logged. No GitHub calls. The comment reaches the script the way it does on GitHub, in the event file
// at GITHUB_EVENT_PATH; `event` replaces that file's content (null: no file at all).
function exec(body, { labels = [], type = '', assignees = [], open = 0, author = 'newcomer', event } = {}) {
  const dir = makeTmpDir('assign-workflow-');
  const log = join(dir, 'calls');
  const eventPath = join(dir, 'event.json');
  if (event === undefined) writeFileSync(eventPath, JSON.stringify({ comment: { body, user: { login: author } }, issue: { number: 7 } }));
  else if (event !== null) writeFileSync(eventPath, event);
  writeFileSync(join(dir, 'gh'), [
    '#!/usr/bin/env bash',
    'printf "%s\\n" "$*" >> "$CALL_LOG"',
    'if [ "$1 $2" = "issue list" ]; then printf "%s\\n" "$OPEN"; fi',
    '',
  ].join('\n'), { mode: 0o755 });
  const env = { ...process.env };
  delete env.BODY;
  const result = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: {
    ...env, PATH: `${dir}:${process.env.PATH}`, CALL_LOG: log, OPEN: String(open), GITHUB_EVENT_PATH: eventPath,
    GH_TOKEN: '', REPO: 'test/repo', ISSUE: '7', AUTHOR: author,
    LABELS: JSON.stringify(labels), ISSUE_TYPE: type, ASSIGNEES: JSON.stringify(assignees),
    MAX_OPEN: String(MAX_OPEN), RULES: 'https://example.test/rules',
  } });
  return { ...result, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

function run(body, options) {
  const result = exec(body, options);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.calls;
}

test('the per-person limit is set once in the workflow and matches CONTRIBUTING', () => {
  assert.ok(Number.isInteger(MAX_OPEN) && MAX_OPEN > 0, 'issue-assign.yml sets MAX_OPEN in its step env');
  const word = WORDS[MAX_OPEN];
  assert.match(contributing, new RegExp(`fewer than ${word} open issues assigned`), 'Claiming an issue states the limit');
  assert.match(contributing, new RegExp(`at most ${word} open assigned issues`), 'the Programs section states the limit');
  assert.doesNotMatch(script, /-ge\s+\d/, 'the script compares against $MAX_OPEN, not a number of its own');
});

test('/take assigns while the commenter is under the limit', { skip }, () => {
  const log = run('/take', { open: MAX_OPEN - 1 });
  assert.match(log, /issue edit 7 --repo test\/repo --add-assignee newcomer/);
  assert.match(log, /assigned to you/);
  assert.match(log, /7 days during a program/);
});

test('/take refuses at the limit and says what the limit is', { skip }, () => {
  const log = run('/TAKE please', { open: MAX_OPEN });
  assert.doesNotMatch(log, /--add-assignee/);
  assert.match(log, new RegExp(`the limit is ${MAX_OPEN} per person`));
});

test('/take never assigns a good first issue of type Data or an issue that already has an assignee', { skip }, () => {
  const data = run('/take', { labels: ['good first issue'], type: 'Data' });
  assert.doesNotMatch(data, /--add-assignee|issue list/);
  assert.match(data, /first correct, sourced PR is merged/);
  assert.match(run('/take', { labels: ['good first issue', 'data'] }), /--add-assignee newcomer/, 'the old data label no longer decides');
  assert.match(run('/take', { labels: ['help wanted'], type: 'Data' }), /--add-assignee newcomer/, 'a Data issue that is not a good first issue is claimed');
  const taken = run('/take', { assignees: ['someone'] });
  assert.doesNotMatch(taken, /--add-assignee/);
  assert.match(taken, /already assigned to @someone/);
  assert.equal(run('/take', { assignees: ['newcomer'] }), '', 'taking your own issue again is silent');
});

test('/release unassigns only the commenter, and other comments do nothing', { skip }, () => {
  assert.match(run('/release', { assignees: ['newcomer'] }), /--remove-assignee newcomer/);
  assert.equal(run('/release', { assignees: ['someone'] }), '');
  assert.equal(run('thanks, I will /take a look'), '', 'the command must be the first word');
});

test('the issue type reaches the script through the environment, never interpolated into it', () => {
  assert.match(workflow, /^ {10}ISSUE_TYPE: \$\{\{ github\.event\.issue\.type\.name \}\}$/m);
  assert.doesNotMatch(script, /\$\{\{/);
});

test('the comment is read from the event file, never passed through env: or printed', () => {
  assert.doesNotMatch(workflow, /^\s+BODY:/m, 'no BODY entry: GitHub prints every env entry of a step in its log');
  assert.match(script, /"\$\{GITHUB_EVENT_PATH:-\}"/);
  assert.match(workflow, /contains\(github\.event\.comment\.body, '\/take'\)/, 'the job condition still tests the body');
  for (const name of ['LABELS', 'ISSUE_TYPE', 'ASSIGNEES']) assert.match(workflow, new RegExp(`^ {10}${name}: \\$\\{\\{`, 'm'));
});

const MARKER = 'zq-marker-5e1c';

test('a body of several lines, with quotes and shell characters, is parsed by its first word and never echoed', { skip }, () => {
  const tricky = `/Take now "${MARKER}" $(touch pwned) \`id\` ; rm -rf / 'x'\r\nsecond line ${MARKER}\n/release`;
  const taken = exec(tricky, { open: 0 });
  assert.equal(taken.status, 0, taken.stderr);
  assert.match(taken.calls, /--add-assignee newcomer/);
  assert.doesNotMatch(taken.stdout + taken.stderr + taken.calls, new RegExp(MARKER));
  const other = exec(`"${MARKER}" /take\n/take`, { open: 0 });
  assert.equal(other.status, 0);
  assert.equal(other.calls, '', 'only the first word of the first line counts');
  assert.doesNotMatch(other.stdout + other.stderr, new RegExp(MARKER));
  assert.equal(run('/release\r\nthanks', { assignees: ['newcomer'] }).includes('--remove-assignee newcomer'), true, 'a CR before the newline is removed');
});

test('a missing or invalid event file ends with one ::error:: line that quotes nothing', { skip }, () => {
  for (const event of [null, `{"comment": {"body": "/take ${MARKER}"`, '']) {
    const result = exec('/take', { event });
    assert.notEqual(result.status, 0, String(event));
    assert.equal(result.calls, '', 'nothing is called');
    const out = (result.stdout + result.stderr).trim().split('\n');
    assert.deepEqual(out, ['::error::Could not read the comment from the event file.']);
  }
});
