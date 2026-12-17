// No workflow hands people's text to a step through `env:` (or `with:`) or pastes it into a `run:` script. GitHub prints
// every env entry of a step, value included, in the job's log, and the log of a public repository is public: a body passed
// that way stays readable there after its author edits or deletes it. A step that needs the text reads it itself, from the
// event file ($GITHUB_EVENT_PATH) or the API, into a file, and never prints it (issue-assign.yml; the shared
// ai-footer-strip and pr-description workflows of pacocartones/.github, which ai-footer.yml and pr-description.yml call).
// An `if:` condition may test the text (contains(github.event.comment.body, '/take')): it is evaluated, not printed.
//
// Text here means an event body or title (github.event.*.body, github.event.*.title, github.event.*.display_title), a commit
// message (github.event.head_commit.message, also under another object: github.event.workflow_run.head_commit.message;
// github.event.commits) and a review text, in every spelling: dotted, with brackets, or
// inside toJSON(), including toJSON() of a whole object that holds one (toJSON(github.event), toJSON(github.event.issue)).
// The guard sees only direct references: a step or job output (steps.*.outputs.*, needs.*.outputs.*) that copies a body or a
// title and is then passed through env: would get past it, so a step that needs such text reads it itself, as said above.
// Plain line parsing, like workflow-policy.test.mjs: the workflows here are written in one consistent block style.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, '.github/workflows');
const WORKFLOWS = readdirSync(DIR).filter((n) => /\.ya?ml$/.test(n)).sort()
  .map((name) => ({ name, lines: readFileSync(join(DIR, name), 'utf8').replace(/\r\n/g, '\n').split('\n') }));

const indent = (line) => line.match(/^ */)[0].length;

/** Each `${{ … }}` expression of a line, with brackets turned into dots: github.event['issue']["body"] -> github.event.issue.body. */
export function expressions(line) {
  return [...line.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => m[1].replace(/\[\s*['"]([^'"\]]+)['"]\s*\]/g, '.$1').replace(/\[\s*\*\s*\]/g, '.*'));
}

// display_title (a workflow_run's title) and head_commit.message at any depth (github.event.workflow_run.head_commit.message);
// commits only as github.event.commits, the list of a push event: github.event.pull_request.commits is a number.
const TEXT_LEAF = /\bgithub\.event(?:\.[\w*-]+)*\.(?:body|title|display_title)\b|\bgithub\.event(?:\.[\w*-]+)*\.head_commit\.message\b|\bgithub\.event\.commits\b/;
// toJSON() of a whole context or event object serialises every body and title inside it, and toJSON() of a whole head_commit,
// at any depth, its message; head_commit.id and head_commit.timestamp alone are not text.
const WHOLE_OBJECT = /\btoJSON\(\s*(?:github|github\.event|github\.event\.[\w-]+|github\.event(?:\.[\w*-]+)*\.head_commit)\s*\)/i;

/** The first reference to people's text in an expression, or null. */
export function textReference(expression) {
  return expression.match(TEXT_LEAF)?.[0] ?? expression.match(WHOLE_OBJECT)?.[0] ?? null;
}

/** For each line: 'if' (an if: condition and its continuation lines), 'run' (a run: script), 'env' (an entry of an env: map), or 'other'. */
export function classify(lines) {
  const kind = lines.map(() => 'other');
  lines.forEach((line, i) => {
    const m = line.match(/^( *)(- )?(if|run|env):(.*)$/);
    if (!m) return;
    const what = m[3];
    kind[i] = what;
    const base = indent(line) + (m[2] ? 2 : 0);
    const block = what === 'env' || /^\s*[|>][-+]?\s*(#.*)?$/.test(m[4]);
    if (!block) return;
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || indent(lines[j]) > base); j++) kind[j] = what;
  });
  return kind;
}

/** Every place a workflow passes text outside an if: condition, and every env entry with an expression that it allowed. */
export function scan(workflows) {
  const bad = [];
  const allowedEnv = [];
  for (const { name, lines } of workflows) {
    const kind = classify(lines);
    lines.forEach((line, i) => {
      if (kind[i] !== 'run' && /^\s*#/.test(line)) return; // GitHub pastes ${{ }} into a run script, comments included
      const exprs = expressions(line);
      if (!exprs.length) return;
      const ref = exprs.map(textReference).find(Boolean);
      if (ref && kind[i] !== 'if') bad.push(`${name}:${i + 1} (${kind[i]}) ${ref}`);
      else if (!ref && kind[i] === 'env' && /^\s+[\w-]+:\s/.test(line)) allowedEnv.push(`${name}:${i + 1} ${line.trim()}`);
    });
  }
  return { bad, allowedEnv };
}

test('no workflow passes a body, title, commit message or review text through env: or into a run: script', () => {
  const { bad, allowedEnv } = scan(WORKFLOWS);
  assert.deepEqual(bad, [], 'read the text inside the step from $GITHUB_EVENT_PATH or the API, into a file, and never print it');
  assert.ok(allowedEnv.length > 10, `the guard looked at ${allowedEnv.length} env entries`);
  if (process.env.SHOW_ALLOWED_ENV) console.log(allowedEnv.join('\n'));
});

test('the guard recognises every spelling, and leaves if: conditions and other fields alone', () => {
  const caught = [
    '${{ github.event.comment.body }}', '${{ github.event.issue.body }}', '${{ github.event.issue.title }}',
    '${{ github.event.pull_request.title }}', '${{ github.event.pull_request.body }}', '${{ github.event.review.body }}',
    '${{ github.event.review_comment.body }}', '${{ github.event.discussion.title }}', '${{ github.event.release.body }}',
    '${{ github.event.head_commit.message }}', '${{ join(github.event.commits.*.message, \' \') }}',
    "${{ github.event['comment']['body'] }}", '${{ github.event.comment.body || github.event.issue.body }}',
    '${{ toJSON(github.event.comment.body) }}', '${{ toJSON(github.event) }}', '${{ toJSON(github) }}',
    '${{ toJSON(github.event.issue) }}', '${{ toJson(github.event.pull_request) }}', '${{ toJSON(github.event.commits) }}',
    '${{ toJSON(github.event.review) }}', '${{ format(\'{0}\', github.event.issue.title) }}',
    '${{ github.event.workflow_run.display_title }}', '${{ github.event.workflow_run.head_commit.message }}',
    '${{ toJSON(github.event.workflow_run.head_commit) }}',
  ];
  for (const value of caught) assert.ok(textReference(expressions(`X: ${value}`)[0]), value);
  const allowed = [
    '${{ github.event.issue.number }}', '${{ github.event.comment.id }}', '${{ github.event.comment.user.login }}',
    '${{ toJSON(github.event.issue.labels.*.name) }}', '${{ toJSON(github.event.issue.assignees.*.login) }}',
    '${{ github.event.issue.type.name }}', '${{ github.event.pull_request.number }}', '${{ github.event.review.state }}',
    '${{ github.event.pull_request.head.sha }}', '${{ github.token }}', '${{ github.event_name }}',
    '${{ github.event.workflow_run.head_branch }}', '${{ github.event.workflow_run.head_sha }}',
    '${{ github.event.workflow_run.conclusion }}', '${{ github.event.workflow_run.head_commit.id }}',
    '${{ github.event.workflow_run.head_commit.timestamp }}', '${{ github.event.pull_request.commits }}',
  ];
  for (const value of allowed) assert.equal(textReference(expressions(`X: ${value}`)[0]), null, value);

  const sample = [
    'jobs:', '  a:', "    if: contains(github.event.comment.body, '/take')", '    env:',
    '      ID: ${{ github.event.comment.id }}', '      B: ${{ github.event.comment.body }}', '    steps:',
    '      - if: >-', "          contains(github.event.issue.title, 'x') &&", "          ${{ github.event.issue.body != '' }}",
    '        env:', '          T: ${{ toJSON(github.event.issue) }}', '        run: |', '          echo "${{ github.event.issue.title }}"',
    '          # ${{ github.event.issue.body }} in a shell comment is still pasted', '      - run: echo ${{ github.event.head_commit.message }}',
    '      # ${{ github.event.issue.body }} a YAML comment is not', '      - uses: a/b@0123456789abcdef0123456789abcdef01234567 # v1',
    '        with:', '          text: ${{ github.event.pull_request.body }}',
  ];
  const { bad, allowedEnv } = scan([{ name: 's.yml', lines: sample }]);
  assert.deepEqual(bad.map((b) => b.split(' ')[0] + ' ' + b.split(' ')[1]), [
    's.yml:6 (env)', 's.yml:12 (env)', 's.yml:14 (run)', 's.yml:15 (run)', 's.yml:16 (run)', 's.yml:20 (other)',
  ]);
  assert.deepEqual(allowedEnv, ['s.yml:5 ID: ${{ github.event.comment.id }}']);
});
