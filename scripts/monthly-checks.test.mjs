import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CHECKS, openIssue, renderReport, TITLE_PREFIX } from './monthly-checks.mjs';

const FENCE = '`'.repeat(3);

test('every monthly check points at an existing script', () => {
  for (const c of CHECKS) assert.ok(existsSync(new URL(`../${c.script}`, import.meta.url)), c.script);
});

test('a clean run says so and prints no output blocks', () => {
  const body = renderReport(CHECKS.map((c) => ({ name: c.name, ok: true, output: 'fine' })), { month: '2026-12' });
  assert.match(body, /All 3 checks passed/);
  assert.ok(!body.includes(FENCE));
});

test('a failing check is listed with the tail of its output, ANSI stripped and fences neutralised', () => {
  const noisy = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n') + `\n\x1b[31m✗ dead\x1b[0m ${FENCE}`;
  const body = renderReport([{ name: 'A', ok: true, output: '' }, { name: 'B', ok: false, output: noisy }], { month: '2026-12', runUrl: 'https://example.invalid/run' });
  assert.match(body, /1 of 2 checks need attention/);
  assert.match(body, /### B/);
  assert.match(body, /earlier lines omitted/);
  assert.ok(!body.includes('line 0\n'));
  assert.ok(!body.includes('\x1b'));
  assert.equal(body.split(FENCE).length - 1, 2, 'only the opening and closing fence remain');
  assert.match(body, /re-check from a normal connection/);
});

test('the workflow runs the routine monthly with the least permissions it needs', () => {
  const wf = readFileSync(new URL('../.github/workflows/monthly-checks.yml', import.meta.url), 'utf8');
  assert.match(wf, /cron: '[^']+ 1 \* \*'/, 'runs on the first of the month');
  assert.match(wf, /^permissions: \{\}$/m, 'no default token permissions');
  assert.match(wf, /issues: write/);
  assert.doesNotMatch(wf, /contents: write|pull-requests: write/);
  assert.match(wf, /node scripts\/monthly-checks\.mjs --publish/);
  assert.ok(TITLE_PREFIX.length > 5);
});

test('the routine issue is opened through the API with the type Task and no type label', () => {
  const calls = [];
  const warnings = [];
  const runGh = (args, input) => { calls.push({ args, input }); return JSON.stringify({ number: 77, type: { name: 'Task' } }); };
  assert.equal(openIssue(runGh, { repo: 'test/repo', title: `${TITLE_PREFIX}: 2026-12`, body: 'BODY' }, (m) => warnings.push(m)), 77);
  assert.deepEqual(calls, [{ args: ['api', '-X', 'POST', 'repos/test/repo/issues', '-f', `title=${TITLE_PREFIX}: 2026-12`, '-F', 'body=@-', '-f', 'type=Task'], input: 'BODY' }]);
  assert.deepEqual(warnings, []);
  const src = readFileSync(new URL('./monthly-checks.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /'--label'/);
});

test('a dropped issue type is a warning naming the issue, not a failure', () => {
  for (const answer of [{ number: 78, type: null }, { number: 78 }]) {
    const warnings = [];
    assert.equal(openIssue(() => JSON.stringify(answer), { repo: 'test/repo', title: 't', body: 'b' }, (m) => warnings.push(m)), 78);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /#78 \(t\) was opened without the type Task/);
  }
  assert.throws(() => openIssue(() => 'nope', { repo: 'test/repo', title: 't', body: 'b' }), /no issue number/);
});

test('the routine passes --robots=rfc9309 to check-sources and verify-quotes, and to no other check', () => {
  const byScript = Object.fromEntries(CHECKS.map((c) => [c.script, c.args]));
  assert.deepEqual(byScript, {
    'scripts/check-links.mjs': [],
    'scripts/check-sources.mjs': ['--robots=rfc9309'],
    'scripts/verify-quotes.mjs': ['--robots=rfc9309'],
  });
  const src = readFileSync(new URL('./monthly-checks.mjs', import.meta.url), 'utf8');
  assert.match(src, /spawnSync\(process\.execPath, \[script, \.\.\.args\]/, 'the arguments reach the script');
});
