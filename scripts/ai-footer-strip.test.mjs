// ai-footer-strip.yml: runs the step's script exactly as the workflow writes it, with a gh double on PATH. The double answers
// the GET the way gh does with -i (a status line, headers, a blank line, the JSON), records the body of the PATCH, and fails on
// request. Every case also checks that no part of the text, marked with MARKER, reaches stdout or stderr: GitHub keeps both in
// the job's public log. No GitHub calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTmpDir } from './lib/tmp.mjs';
import { shellSkip } from './lib/test-tools.mjs';

const skip = shellSkip('workflow shell', ['jq', 'perl']);
const workflow = readFileSync(new URL('../.github/workflows/ai-footer-strip.yml', import.meta.url), 'utf8');
const script = workflow.split('        run: |\n')[1].split('\n').map((line) => line.replace(/^ {10}/, '')).join('\n');
const MARKER = 'zq-marker-91b7';
const FOOTER = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';

const GH = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALL_LOG, args.join(' ') + '\\n');
const write = args.includes('PATCH');
const fail = write ? process.env.WRITE_FAIL : process.env.READ_FAIL;
// A failing gh prints its own words on stderr; the double adds the text, so a step that lets stderr through is caught.
if (fail === 'none') { process.stderr.write('connection refused ' + process.env.MARKER + '\\n'); process.exit(1); }
const head = (code, reason) => 'HTTP/2.0 ' + code + ' ' + reason + '\\nContent-Type: application/json\\r\\nX-Test: 1\\r\\n\\r\\n';
if (fail) {
  process.stdout.write(head(fail, 'Error') + JSON.stringify({ message: 'failed ' + process.env.MARKER }));
  process.stderr.write('gh: failed ' + process.env.MARKER + ' (HTTP ' + fail + ')\\n');
  process.exit(1);
}
if (write) {
  const field = args[args.indexOf('-F') + 1];
  fs.copyFileSync(field.slice('body=@'.length), process.env.WRITTEN);
  process.stdout.write(head(200, 'OK') + JSON.stringify({ body: fs.readFileSync(process.env.WRITTEN, 'utf8') }));
} else {
  process.stdout.write(head(200, 'OK') + fs.readFileSync(process.env.READ_JSON, 'utf8'));
}
`;

function run(body, { event = 'issue_comment', readFail, writeFail, json, fakePerl } = {}) {
  const dir = makeTmpDir('footer-strip-');
  const bin = join(dir, 'bin');
  const temp = join(dir, 'runner-temp');
  for (const d of [bin, temp]) spawnSync('mkdir', ['-p', d]);
  writeFileSync(join(bin, 'gh'), GH, { mode: 0o755 });
  if (fakePerl) writeFileSync(join(bin, 'perl'), `#!/usr/bin/env bash\n${fakePerl}\n`, { mode: 0o755 });
  const readJson = join(dir, 'read.json');
  writeFileSync(readJson, json ?? JSON.stringify({ id: 5, body }));
  const log = join(dir, 'calls');
  const written = join(dir, 'written');
  const env = { ...process.env };
  delete env.BODY;
  const result = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: {
    ...env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: temp, CALL_LOG: log, WRITTEN: written, READ_JSON: readJson,
    MARKER, READ_FAIL: readFail ?? '', WRITE_FAIL: writeFail ?? '',
    GH_TOKEN: 'x', REPO: 'test/repo', EVENT: event, COMMENT_ID: event === 'issues' ? '' : '42', ISSUE: '7',
  } });
  const output = result.stdout + result.stderr;
  assert.doesNotMatch(output, new RegExp(MARKER), 'no part of the text reaches the log');
  return {
    status: result.status, output, lines: output.trim().split('\n').filter(Boolean),
    calls: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [],
    written: existsSync(written) ? readFileSync(written, 'utf8') : undefined,
  };
}

const text = `Hello ${MARKER}\n\n"quoted" $(touch pwned) \`id\` ; 'x' & | > <\n`;

test('the body is not passed through env:, and the header says where it comes from', () => {
  assert.doesNotMatch(workflow, /^\s+BODY:/m, 'GitHub prints every env entry in the log');
  assert.doesNotMatch(workflow, /through an environment variable/);
  assert.match(workflow, /reads the current text from the\n# API into a file under \$RUNNER_TEMP/);
  assert.match(script, /gh api -i "\$url" > "\$RUNNER_TEMP\/read\.http" 2> "\$RUNNER_TEMP\/read\.err"/);
  assert.match(script, /jq -e -j '\.body \/\/ ""'/);
  assert.doesNotMatch(script, /\$\{\{/);
});

test('no footer: says so, exits 0 and writes nothing', { skip }, () => {
  const r = run(text);
  assert.equal(r.status, 0, r.output);
  assert.deepEqual(r.lines, ['no AI footer']);
  assert.deepEqual(r.calls, ['api -i repos/test/repo/issues/comments/42'], 'a GET only');
  assert.equal(r.written, undefined);
});

test('an empty or missing body has no footer', { skip }, () => {
  for (const json of [JSON.stringify({ body: '' }), JSON.stringify({ body: null }), JSON.stringify({ id: 1 })]) {
    const r = run('', { json });
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(r.lines, ['no AI footer']);
    assert.equal(r.written, undefined);
  }
});

test('a footer is removed and the rest is written back byte for byte, for each of the three events', { skip }, () => {
  const urls = {
    issues: 'repos/test/repo/issues/7',
    issue_comment: 'repos/test/repo/issues/comments/42',
    pull_request_review_comment: 'repos/test/repo/pulls/comments/42',
  };
  for (const [event, url] of Object.entries(urls)) {
    const r = run(`${text}\n${FOOTER}`, { event });
    assert.equal(r.status, 0, r.output);
    assert.equal(r.written, text);
    assert.equal(r.calls.length, 2);
    assert.equal(r.calls[0], `api -i ${url}`, 'the read uses the endpoint the write goes to');
    assert.ok(r.calls[1].startsWith(`api -i -X PATCH ${url} -F body=@`) && r.calls[1].endsWith('/runner-temp/clean.md'), r.calls[1]);
    assert.deepEqual(r.lines, [`::notice::Removed an AI footer (${event}).`]);
  }
  const coauthor = run(`${text}\nCo-Authored-By: Claude <noreply@anthropic.com>`);
  assert.equal(coauthor.written, text);
});

test('a text that is only the footer is written back empty', { skip }, () => {
  const r = run(FOOTER);
  assert.equal(r.status, 0, r.output);
  assert.equal(r.written, '\n');
});

test('an item that no longer exists (404 or 410) ends green, writes nothing and says what kind of item it was', { skip }, () => {
  for (const [code, event, kind] of [['404', 'issue_comment', 'issue comment'], ['410', 'issues', 'issue'], ['404', 'pull_request_review_comment', 'review comment']]) {
    const r = run(`${text}\n${FOOTER}`, { readFail: code, event });
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(r.lines, [`::notice::The ${kind} no longer exists (HTTP ${code}); nothing written.`]);
    assert.equal(r.calls.length, 1);
    assert.equal(r.written, undefined);
  }
});

test('any other failed read fails with one ::error:: line', { skip }, () => {
  for (const [readFail, said] of [['500', 'HTTP 500'], ['403', 'HTTP 403'], ['none', 'HTTP no response']]) {
    const r = run(`${text}\n${FOOTER}`, { readFail });
    assert.equal(r.status, 1, r.output);
    assert.equal(r.lines.length, 1, r.output);
    assert.match(r.lines[0], new RegExp(`^::error::Could not read the issue comment \\(gh exit 1, ${said}\\); nothing written\\.$`));
    assert.equal(r.calls.length, 1);
  }
});

test('a failed write fails with one ::error:: line', { skip }, () => {
  const r = run(`${text}\n${FOOTER}`, { writeFail: '422' });
  assert.equal(r.status, 1, r.output);
  assert.deepEqual(r.lines, ['::error::Could not write the issue comment (gh exit 1, HTTP 422).']);
});

test('a read that jq cannot parse fails with one ::error:: line and writes nothing', { skip }, () => {
  for (const json of [`{"body": "${MARKER}`, `"${MARKER}"`, '']) {
    const r = run('', { json });
    assert.equal(r.status, 1, r.output);
    assert.equal(r.lines.length, 1, r.output);
    assert.match(r.lines[0], /^::error::Could not take the body out of the issue comment as read \(exit \d+\); nothing written\.$/);
    assert.equal(r.calls.length, 1);
  }
});

test('a failing perl, or one that empties a text with more than the footer, writes nothing', { skip }, () => {
  const failing = run(`${text}\n${FOOTER}`, { fakePerl: `echo "perl: ${MARKER}" >&2; exit 2` });
  assert.equal(failing.status, 1, failing.output);
  assert.deepEqual(failing.lines, ['::error::perl failed (exit 2) on the issue comment; nothing written.']);
  assert.equal(failing.calls.length, 1, 'no PATCH');
  const emptying = run(`${text}\n${FOOTER}`, { fakePerl: 'exit 0' });
  assert.equal(emptying.status, 1, emptying.output);
  assert.deepEqual(emptying.lines, ['::error::The cleaned issue comment would be empty but the text held more than the footer; nothing written.']);
  assert.equal(emptying.calls.length, 1, 'no PATCH');
});

test('the shell characters of the text are never run', { skip }, () => {
  const r = run(`${text}\n${FOOTER}`);
  assert.equal(r.status, 0);
  assert.equal(existsSync('pwned'), false);
});
