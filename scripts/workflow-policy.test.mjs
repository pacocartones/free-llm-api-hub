// Repository-wide rules for every GitHub Actions workflow. The per-workflow tests (regenerate, indexnow, mirrors…) check
// their own file; this one makes the shared rules hold for every file in .github/workflows, including the next one added,
// so a new workflow cannot quietly drop a rule the others follow:
//   1. every action is pinned by a full commit SHA, with the version as a comment (the repository also enforces SHA pinning
//      in its settings; this fails in the pull request instead of at run time, with the file and line);
//   2. every workflow sets `permissions:` at the top, so no job inherits the default token scope;
//   3. every actions/checkout step sets `persist-credentials: false`, so no later step finds a token in .git/config;
//   4. a `pull_request_target` workflow, or a `workflow_run` workflow whose upstream can run on a pull request (both run
//      with the base repository's token on behalf of a pull request), grants nothing at the top, checks nothing out and
//      runs no npm or repository script. A `workflow_run` is exempt only when it is limited to `branches: [main]` and
//      every upstream it names is a workflow of this repository with no pull-request trigger (web-deploy-trigger.yml
//      after "Regenerate derived files");
//   5. text an outsider controls (pull request or issue title and body, comment body, branch name) never appears inside a
//      `run:` script, where `${{ }}` is pasted into the shell before it runs; the step reads that text itself, from the
//      event file or the API, into a file, and never prints it; a branch name may still go through `env:`.
// Plain line parsing, no YAML dependency: the workflows here are written in one consistent block style.
// Only one test reads the network, and only in CI: "the copied defaults match the reusable commit policy at the pinned
// commit" fetches the reusable from GitHub; without CI set it is skipped.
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
const code = (line) => line.replace(/\s+#.*$/, '');

/** Every step as { start, lines }: from its `- ` line to the next line at the same or a lower indentation. */
function steps(lines) {
  const out = [];
  lines.forEach((line, i) => {
    const m = line.match(/^( *)- (?:uses|name|run|id|if|env|with|shell|working-directory|timeout-minutes|continue-on-error):/);
    if (!m) return;
    const base = m[1].length;
    let end = i + 1;
    while (end < lines.length && (lines[end].trim() === '' || indent(lines[end]) > base)) end++;
    out.push({ start: i, lines: lines.slice(i, end) });
  });
  return out;
}

/** The line numbers (0-based) that belong to a `run:` script, the `run:` line included. */
function runLines(lines) {
  const inRun = new Set();
  lines.forEach((line, i) => {
    const m = line.match(/^( *)(?:- )?run:(.*)$/);
    if (!m) return;
    inRun.add(i);
    if (!/^\s*[|>][-+]?\s*(#.*)?$/.test(m[2])) return; // a one-line script
    const base = indent(line) + (line.trimStart().startsWith('- ') ? 2 : 0);
    for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || indent(lines[j]) > base); j++) inRun.add(j);
  });
  return inRun;
}

/** The trigger names under the top-level `on:` key. */
function triggers(lines) {
  const at = lines.findIndex((l) => /^on:/.test(l));
  if (at < 0) return [];
  const inline = lines[at].match(/^on:\s*\[?([^\]#]+)\]?/);
  if (inline && inline[1].trim()) return inline[1].split(',').map((s) => s.trim());
  const names = [];
  for (let i = at + 1; i < lines.length && (lines[i].trim() === '' || lines[i].startsWith(' ') || lines[i].startsWith('#')); i++) {
    const m = lines[i].match(/^ {2}([a-z_]+):/);
    if (m) names.push(m[1]);
  }
  return names;
}

test('the policy reads every workflow file', () => {
  assert.ok(WORKFLOWS.length >= 10, `found ${WORKFLOWS.length} workflows`);
  for (const { name, lines } of WORKFLOWS) assert.ok(triggers(lines).length > 0, `${name}: no trigger found under on:`);
});

test('every action is pinned by a full commit SHA with its version as a comment', () => {
  const bad = [];
  for (const { name, lines } of WORKFLOWS) {
    lines.forEach((line, i) => {
      const m = line.match(/^\s*(?:- )?uses:\s*(\S+)(.*)$/);
      if (!m || m[1].startsWith('./') || m[1].startsWith('docker://')) return;
      if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(m[1]) || !/#\s*v?\d/.test(m[2])) bad.push(`${name}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, [], 'pin each action as owner/repo@<40-char SHA> # vX.Y.Z');
});

// --- the shared reusable workflows of pacocartones/.github -------------------------------------------------------

const SHARED = /^ {4}uses: pacocartones\/\.github\/\.github\/workflows\/([\w-]+\.yml)@([0-9a-f]{40}) # v\d+\.\d+\.\d+$/m;
const wf = (name) => WORKFLOWS.find((w) => w.name === name)?.lines.join('\n') ?? '';
// The reusable commit policy's default maintainer-patterns at the pinned commit; "the copied defaults match the reusable
// commit policy at the pinned commit" checks it in CI.
const REUSABLE_MAINTAINER_PATTERNS = '^(maintainer|agent:.*)$|@hq\\.local$|^leonmag$|(^|\\+)leonmag@users\\.noreply\\.github\\.com$';

test('commit-policy.yml, not-blocked.yml, release-reason.yml and codeql.yml call the shared reusable workflows at the same full sha', () => {
  const policy = wf('commit-policy.yml').match(SHARED);
  const blocked = wf('not-blocked.yml').match(SHARED);
  const reason = wf('release-reason.yml').match(SHARED);
  const codeql = wf('codeql.yml').match(SHARED);
  assert.ok(policy && blocked && reason && codeql, 'all callers pin pacocartones/.github by full sha with a # vX.Y.Z comment');
  assert.equal(policy[1], 'commit-policy.yml');
  assert.equal(codeql[1], 'codeql.yml');
  assert.equal(blocked[1], 'not-blocked.yml');
  assert.equal(reason[1], 'release-reason.yml');
  const tag = (m) => m[0].slice(m[0].lastIndexOf(' # ') + 3);
  assert.deepEqual([policy[2], tag(policy)], [blocked[2], tag(blocked)],
    'pin all to the same release tag of pacocartones/.github; Dependabot moves them together');
  assert.deepEqual([reason[2], tag(reason)], [policy[2], tag(policy)],
    'pin all to the same release tag of pacocartones/.github; Dependabot moves them together');
  assert.deepEqual([codeql[2], tag(codeql)], [policy[2], tag(policy)],
    'pin all to the same release tag of pacocartones/.github; Dependabot moves them together');
});

test('the branch-pattern fixture comes from the pinned sha of the reusable commit policy', () => {
  const [comment, pattern, rest] = readFileSync(join(ROOT, 'scripts/fixtures/commit-policy-branch-pattern.txt'), 'utf8').split('\n');
  assert.ok(comment.startsWith('# '), 'a comment line, then the pattern');
  assert.ok(pattern.startsWith('^') && pattern.endsWith('$'));
  assert.equal(rest, '', 'one pattern line');
  assert.doesNotThrow(() => new RegExp(pattern));
});

/** The default of a workflow_call input, read line by line from a reusable workflow (a single-quoted YAML scalar). */
function inputDefault(text, input) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const at = lines.findIndex((l) => l === `      ${input}:`);
  assert.ok(at >= 0, `input ${input} not found`);
  for (let i = at + 1; i < lines.length && indent(lines[i]) > 6; i++) {
    const m = lines[i].match(/^ {8}default: '(.*)'$/);
    if (m) return m[1].replace(/''/g, "'");
  }
  assert.fail(`input ${input} has no single-quoted default`);
}

test('the copied defaults match the reusable commit policy at the pinned commit', { skip: process.env.CI ? false : 'reads the network: runs in CI' }, async () => {
  const sha = wf('commit-policy.yml').match(SHARED)[2];
  // The second try asks the API instead: 503s of raw.githubusercontent.com on the runners stopped three merge trains.
  const urls = [
    `https://raw.githubusercontent.com/pacocartones/.github/${sha}/.github/workflows/commit-policy.yml`,
    `https://api.github.com/repos/pacocartones/.github/contents/.github/workflows/commit-policy.yml?ref=${sha}`,
  ];
  let text;
  const errors = [];
  for (const url of urls) {
    if (text !== undefined) break;
    try {
      const res = await fetch(url, { headers: { accept: 'application/vnd.github.raw+json' }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
    } catch (err) { errors.push(`${url}: ${err.message}`); }
  }
  assert.ok(text !== undefined, errors.join('; '));
  const pattern = readFileSync(join(ROOT, 'scripts/fixtures/commit-policy-branch-pattern.txt'), 'utf8').split('\n')[1];
  const copy = 'copy the default again from pacocartones/.github at the pinned commit';
  assert.equal(inputDefault(text, 'branch-pattern'), pattern, copy);
  assert.equal(inputDefault(text, 'maintainer-patterns'), REUSABLE_MAINTAINER_PATTERNS, copy);
});

test('commit-policy.yml: Leon\'s pairs, maintainer patterns and only the commit-policy job', () => {
  const text = wf('commit-policy.yml');
  assert.match(text, /^on:\n {2}pull_request:\n(?: {4}#.*\n)* {4}types: \[opened, edited, synchronize, reopened\]$/m, 'edited reruns it on a corrected title');
  assert.match(text, /^permissions: \{\}$/m);
  const commits = text.split(/\n {2}commit-policy:\n/)[1].split(/\n {2}[a-z-]+:\n/)[0];
  assert.doesNotMatch(commits, /^ {4}name:/m, 'the check is "commit-policy / Commit policy" (<job id> / <called job name>)');
  assert.match(commits, /^ {4}permissions:\n {6}contents: read$/m);
  assert.doesNotMatch(commits, /branch-pattern:/, 'the default branch rule applies');
  const extra = commits.split(/\n {6}extra-identities: \|\n/)[1].split('\n').filter((l) => /^ {8}\S/.test(l)).map((l) => l.trim());
  // Leon's two pairs, as CONTRIBUTING.md documents them (his personal address stays out of this file: see the mailbox test).
  const row = readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf8').split('\n').find((l) => l.trim().startsWith('| @LeonMAG |'));
  const [leonName, ...leonEmails] = [...row.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  assert.equal(leonEmails.length, 2);
  assert.deepEqual(extra, leonEmails.map((e) => `${leonName} <${e}>`));
  assert.ok(extra.some((p) => p.endsWith(' <261010486+LeonMAG@users.noreply.github.com>')) && extra.some((p) => /@gmail\.com>$/.test(p)));
  // Since pacocartones/.github v3.0.0 the reusable's default maintainer-patterns already covers Leon's aliases.
  assert.doesNotMatch(commits, /maintainer-patterns:/, 'the reusable default applies');
  const re = new RegExp(REUSABLE_MAINTAINER_PATTERNS, 'i');
  for (const alias of ['LeonMAG', 'leonmag@users.noreply.github.com', '1+LeonMAG@users.noreply.github.com', 'agent:x', 'a@hq.local']) assert.match(alias, re);
  for (const other of ['Leon', 'notleonmag', 'someone@users.noreply.github.com']) assert.doesNotMatch(other, re);
  const jobs = [...text.split(/^jobs:$/m)[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  assert.deepEqual(jobs, ['commit-policy'], 'the description check lives in pr-description.yml now');
  assert.doesNotMatch(text, /pull-requests: write/);
});

/** The top-level `on:` block of a workflow, up to the next top-level key. */
const onBlock = (text) => text.match(/^on:\n((?:(?: .*)?\n)*?)(?=\S)/m)?.[1] ?? '';

/** Checks a thin caller of a shared reusable workflow: triggers, permissions, pin and inputs. */
function checkSharedCaller(text, { reusable, triggers: expected, job, permissions, with: inputs }) {
  const on = onBlock(text);
  assert.deepEqual(triggers(text.split('\n')), expected.map(([event]) => event), 'no other trigger');
  const found = [...on.matchAll(/^ {2}([a-z_]+):\n(?: {4}#.*\n)* {4}types: \[([^\]]*)\]$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(found, expected.map(([event, types]) => [event, types.join(', ')]), 'triggers and their types');
  assert.match(text, /^permissions: \{\}$/m, 'nothing granted at the top');
  const jobs = [...text.split(/^jobs:$/m)[1].matchAll(/^ {2}([\w-]+):$/gm)].map((m) => m[1]);
  assert.deepEqual(jobs, [job], 'one job');
  const body = text.split(new RegExp(`\\n {2}${job}:\\n`))[1];
  const perms = body.match(/^ {4}permissions:\n((?: {6}.*\n)+)/m);
  assert.ok(perms, 'job permissions');
  assert.deepEqual(perms[1].trimEnd().split('\n').map((l) => l.trim()), permissions, 'the job\'s permissions and nothing else');
  const pin = text.match(SHARED);
  assert.ok(pin, 'pinned by full sha with a # vX.Y.Z comment');
  assert.equal(pin[1], reusable);
  const policy = wf('commit-policy.yml').match(SHARED);
  assert.equal(pin[0].slice(pin[0].indexOf('@')), policy[0].slice(policy[0].indexOf('@')), 'same sha and tag as commit-policy.yml');
  const given = [...(body.split(/^ {4}with:\n/m)[1] ?? '').matchAll(/^ {6}([\w-]+): (.*)$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(given, inputs, 'the inputs it passes');
  assert.doesNotMatch(text, /secrets:|runner:/, 'no secrets, no runner input');
}

test('ai-footer.yml calls the shared AI footer strip', () => {
  assert.ok(!WORKFLOWS.some((w) => w.name === 'ai-footer-strip.yml'), 'the local copy is gone');
  checkSharedCaller(wf('ai-footer.yml'), {
    reusable: 'ai-footer-strip.yml',
    triggers: [['pull_request', ['opened', 'edited']], ['issues', ['opened', 'edited']], ['issue_comment', ['created', 'edited']],
      ['pull_request_review_comment', ['created', 'edited']], ['pull_request_review', ['submitted', 'edited']]],
    job: 'strip',
    permissions: ['issues: write', 'pull-requests: write'],
    with: [],
  });
});

test('pr-description.yml calls the shared PR description check', () => {
  checkSharedCaller(wf('pr-description.yml'), {
    reusable: 'pr-description.yml',
    triggers: [['pull_request', ['opened', 'edited', 'synchronize', 'reopened']]],
    job: 'pr-description',
    permissions: ['pull-requests: read'],
    with: [],
  });
});

test('the shared caller check fails on a wrong caller', () => {
  const good = wf('pr-description.yml');
  const spec = { reusable: 'pr-description.yml', triggers: [['pull_request', ['opened', 'edited', 'synchronize', 'reopened']]],
    job: 'pr-description', permissions: ['pull-requests: read'], with: [] };
  assert.doesNotThrow(() => checkSharedCaller(good, spec));
  const sha = good.match(SHARED)[2];
  const wrong = {
    'a missing trigger type': good.replace('opened, edited, synchronize, reopened', 'opened, edited, reopened'),
    'a wider top-level scope': good.replace('permissions: {}', 'permissions: read-all'),
    'a wider job scope': good.replace('      pull-requests: read', '      pull-requests: write'),
    'an extra job permission': good.replace('      pull-requests: read', '      pull-requests: read\n      contents: read'),
    'a short sha': good.replace(sha, sha.slice(0, 12)),
    'no tag comment': good.replace(/ # v\d+\.\d+\.\d+$/m, ''),
    'another sha': good.replace(sha, 'f'.repeat(40)),
    'another reusable': good.replace('workflows/pr-description.yml@', 'workflows/not-blocked.yml@'),
    'a runner input': good.replace(/^( {4}uses: .*)$/m, '$1\n    with:\n      runner: \'"x"\''),
  };
  for (const [what, text] of Object.entries(wrong)) {
    assert.notEqual(text, good, `${what}: the mutation changed nothing`);
    assert.throws(() => checkSharedCaller(text, spec), assert.AssertionError, what);
  }
});

test('not-blocked.yml: runs on every label change, no paths filter, job id not-blocked', () => {
  const text = wf('not-blocked.yml');
  assert.match(text, /^on:\n {2}pull_request:\n {4}types: \[opened, synchronize, reopened, labeled, unlabeled\]\n\n/m);
  assert.doesNotMatch(text, /paths(?:-ignore)?:/);
  assert.match(text, /^permissions: \{\}$/m);
  assert.match(text, /\njobs:\n {2}not-blocked:\n {4}permissions: \{\}\n {4}uses: /, 'the check is "not-blocked / Not blocked"');
});

test('release-reason.yml: version from data/providers.json, read-only permissions', () => {
  const text = wf('release-reason.yml');
  assert.match(text, /^permissions: \{\}$/m);
  const types = text.match(/^ {4}types: \[([^\]]*)\]$/m);
  assert.ok(types, 'a pull_request types list');
  const list = types[1].split(',').map((t) => t.trim());
  for (const t of ['milestoned', 'demilestoned']) assert.ok(list.includes(t), `types include ${t}`);
  const job = text.split(/\n {2}release-reason:\n/)[1];
  assert.ok(job, 'the job release-reason');
  const perms = job.match(/^ {4}permissions:\n((?: {6}.*\n)+)/m);
  assert.ok(perms, 'job permissions');
  assert.deepEqual(perms[1].trimEnd().split('\n').map((l) => l.trim()).sort(),
    ['contents: read', 'issues: read', 'pull-requests: read']);
  assert.match(job, /^ {6}version-file: data\/providers\.json$/m);
});

test('every workflow sets top-level permissions', () => {
  const missing = WORKFLOWS.filter(({ lines }) => !lines.some((l) => /^permissions:/.test(l))).map((w) => w.name);
  assert.deepEqual(missing, [], 'add `permissions: {}` (or the narrowest scope) at the top of each workflow');
});

test('every checkout sets persist-credentials: false', () => {
  const bad = [];
  for (const { name, lines } of WORKFLOWS) {
    for (const step of steps(lines)) {
      if (!step.lines.some((l) => /uses:\s*actions\/checkout@/.test(l))) continue;
      if (!step.lines.some((l) => /^\s*persist-credentials:\s*false\b/.test(code(l)))) bad.push(`${name}:${step.start + 1}`);
    }
  }
  assert.deepEqual(bad, [], 'set `with: persist-credentials: false` on actions/checkout');
});

/** The lines of one trigger block under `on:` (its key line excluded). */
function triggerBlock(lines, name) {
  const at = lines.findIndex((l) => l === `  ${name}:` || l.startsWith(`  ${name}: `) || l.startsWith(`  ${name}:#`));
  if (at < 0) return [];
  let end = at + 1;
  while (end < lines.length && (lines[end].trim() === '' || indent(lines[end]) > 2)) end++;
  return lines.slice(at + 1, end);
}

const PR_TRIGGERS = new Set(['pull_request', 'pull_request_target']);
const workflowName = (lines) => lines.find((l) => /^name:/.test(l))?.replace(/^name:\s*/, '').replace(/^['"]|['"]$/g, '').trim();

/** Whether a workflow_run trigger can act on behalf of a pull request: true unless it is limited to main and every
 * upstream it names is a workflow here with no pull-request trigger. */
function workflowRunPrivileged(lines) {
  const block = triggerBlock(lines, 'workflow_run').map(code).join('\n');
  const upstream = block.match(/workflows:\s*\[([^\]]*)\]/)?.[1]?.split(',').map((w) => w.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean) ?? [];
  if (!upstream.length || !/branches:\s*\[\s*main\s*\]/.test(block)) return true;
  return upstream.some((n) => {
    const wf = WORKFLOWS.find((w) => workflowName(w.lines) === n);
    return !wf || triggers(wf.lines).some((t) => PR_TRIGGERS.has(t));
  });
}

test('privileged pull-request triggers grant nothing at the top and run no pull request code', () => {
  const privileged = WORKFLOWS.filter(({ lines }) => triggers(lines).some((t) => t === 'pull_request_target' || (t === 'workflow_run' && workflowRunPrivileged(lines))));
  for (const { name, lines } of privileged) {
    assert.ok(lines.some((l) => /^permissions:\s*\{\}\s*(#.*)?$/.test(l)), `${name}: top-level permissions must be {}`);
    const text = lines.map(code).join('\n');
    assert.doesNotMatch(text, /uses:\s*actions\/checkout@/, `${name}: no checkout under a privileged trigger`);
    assert.doesNotMatch(text, /\bnpm (?:ci|install|run|test)\b|\bnode scripts\//, `${name}: no npm or repository script under a privileged trigger`);
  }
});

const UNTRUSTED = /\$\{\{[^}]*\b(?:github\.event\.(?:pull_request|issue|discussion)\.(?:title|body)|github\.event\.(?:comment|review|review_comment)\.body|github\.event\.pull_request\.head\.(?:ref|label)|github\.head_ref|github\.event\.head_commit\.message|github\.event\.commits)/;

test('text an outsider controls is never pasted into a run script', () => {
  const bad = [];
  for (const { name, lines } of WORKFLOWS) {
    const inRun = runLines(lines);
    lines.forEach((line, i) => { if (inRun.has(i) && UNTRUSTED.test(line)) bad.push(`${name}:${i + 1} ${line.trim()}`); });
  }
  assert.deepEqual(bad, [], 'read the text inside the step, from $GITHUB_EVENT_PATH or the API, into a file, and never print it; a branch name may still go through `env:` and be read as "$VAR"');
});

// The parsers above are what the rules stand on; check them on small inputs so a parsing slip cannot pass every rule silently.
test('the line parsers find triggers, run scripts and checkout steps', () => {
  const sample = [
    'on:', '  pull_request_target:', '    types: [opened]', '  push:', 'permissions: {}', 'jobs:', '  a:', '    steps:',
    '      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567 # v1', '        with:', '          fetch-depth: 0',
    '      - name: Echo', '        env:', '          T: ${{ github.event.pull_request.title }}', '        run: |',
    '          echo "$T"', '          echo ${{ github.head_ref }}', '      - run: echo ok',
  ];
  assert.deepEqual(triggers(sample), ['pull_request_target', 'push']);
  assert.deepEqual(triggers(['on: [push, pull_request]']), ['push', 'pull_request']);
  const inRun = runLines(sample);
  assert.deepEqual([...inRun].sort((a, b) => a - b), [14, 15, 16, 17]);
  assert.ok(UNTRUSTED.test(sample[16]) && UNTRUSTED.test(sample[13]), 'both spellings are recognised; only the run line is reported');
  const checkout = steps(sample).find((s) => s.lines[0].includes('actions/checkout'));
  assert.equal(checkout.lines.length, 3, 'a step ends at the next step');
  assert.ok(!checkout.lines.some((l) => /persist-credentials:\s*false/.test(l)));
});

test('a failing Verify run on main opens or updates one issue, and a clean run closes it', () => {
  const verify = readFileSync(join(DIR, 'verify.yml'), 'utf8');
  const job = verify.split(/\n {2}report:\n/)[1];
  assert.ok(job, 'verify.yml has a report job');
  assert.match(job, /needs: \[validate, windows-tests\]/);
  assert.match(job, /github\.repository == 'pacocartones\/free-llm-api-hub' && github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
  assert.match(job, /permissions:\n\s+issues: write\n/, 'only this job may write, and only issues');
  assert.doesNotMatch(job, /actions\/checkout|npm |node scripts\//, 'the report job runs no repository code');
  assert.match(job, /title='Verify failed on main'/);
  assert.match(job, /gh issue close "\$number" --reason completed/);
  const top = verify.split(/\njobs:\n/)[0];
  assert.match(top, /\npermissions:\n {2}contents: read\n/, 'the rest of the workflow stays read-only');
});

test('web-watch.yml: only a run on main reports, and the report job checks out nothing', () => {
  const lines = WORKFLOWS.find((w) => w.name === 'web-watch.yml').lines;
  assert.deepEqual(triggers(lines), ['schedule', 'workflow_dispatch'], 'the triggers stay the same');
  const jobs = jobsOf(lines);
  const report = jobs.report.map(code).join('\n');
  assert.match(report, /^ {4}if: \$\{\{ always\(\) && \(needs\.watch\.result == 'failure' \|\| \(needs\.watch\.result == 'cancelled' && github\.event_name == 'schedule'\)\) && github\.repository == 'pacocartones\/free-llm-api-hub' && github\.ref == 'refs\/heads\/main' \}\}$/m,
    'a manual run from another branch must not open the issue; a scheduled watch that times out or is cancelled reports like a failure');
  assert.deepEqual(jobPermissions(jobs.report), { issues: 'write' });
  assert.doesNotMatch(report, /actions\/checkout|node scripts\//, 'the report job runs no repository code');
  for (const id of ['watch', 'parity']) assert.deepEqual(jobPermissions(jobs[id]), { contents: 'read' }, `${id}: read only`);
  assert.equal(lines.find((l) => /^permissions:/.test(l)), 'permissions:', 'the workflow default stays contents: read');
});

test('a workflow_run is exempt only when its upstream never runs on a pull request and it is limited to main', () => {
  const sample = (on) => ['name: X', 'on:', ...on, 'permissions:', '  contents: read'];
  assert.equal(workflowRunPrivileged(sample(['  workflow_run:', "    workflows: ['Regenerate derived files']", '    types: [completed]', '    branches: [main]'])), false);
  assert.equal(workflowRunPrivileged(sample(['  workflow_run:', "    workflows: ['Regenerate derived files']", '    types: [completed]'])), true, 'no branch filter');
  assert.equal(workflowRunPrivileged(sample(['  workflow_run:', "    workflows: ['Verify']", '    branches: [main]'])), true, 'Verify runs on pull requests');
  assert.equal(workflowRunPrivileged(sample(['  workflow_run:', "    workflows: ['No such workflow']", '    branches: [main]'])), true, 'an unknown upstream');
  // Every workflow_run in the repository today: web-deploy-trigger.yml after the regeneration bot (it checks out nothing
  // and only calls the deploy hook).
  const exempt = WORKFLOWS.filter(({ lines }) => triggers(lines).includes('workflow_run') && !workflowRunPrivileged(lines)).map((w) => w.name);
  assert.deepEqual(exempt.sort(), ['web-deploy-trigger.yml']);
});

/** The jobs of a workflow, { id: [lines] }, split at the two-space keys under `jobs:`; comment lines are dropped. */
function jobsOf(lines) {
  const at = lines.indexOf('jobs:');
  const out = {};
  let current = null;
  for (const line of lines.slice(at + 1)) {
    if (/^\S/.test(line)) break;
    const m = line.match(/^ {2}([\w-]+):\s*$/);
    if (m) { current = m[1]; out[current] = []; continue; }
    if (current && !/^\s*#/.test(line)) out[current].push(line);
  }
  return out;
}

/** The `permissions:` block of a job, { scope: access }. */
function jobPermissions(jobLines) {
  const at = jobLines.indexOf('    permissions:');
  if (at < 0) return null;
  const out = {};
  for (const line of jobLines.slice(at + 1)) {
    const m = code(line).match(/^ {6}([\w-]+): (\w+)$/);
    if (!m) break;
    out[m[1]] = m[2];
  }
  return out;
}

test('tag-release.yml: no manual run, nothing at the top, write only in tag and draft, no repository code in draft', () => {
  const lines = WORKFLOWS.find((w) => w.name === 'tag-release.yml').lines;
  assert.deepEqual(triggers(lines), ['push'], 'no workflow_dispatch: a manual run could select an unreviewed ref');
  assert.ok(!lines.some((l) => /^\s*workflow_dispatch:/.test(code(l))), 'no workflow_dispatch anywhere');
  assert.equal(lines.find((l) => /^permissions:/.test(l)), 'permissions: {}');
  const jobs = jobsOf(lines);
  assert.deepEqual(Object.keys(jobs), ['tag', 'snapshot', 'draft']);
  assert.deepEqual(jobPermissions(jobs.tag), { contents: 'write' });
  assert.deepEqual(jobPermissions(jobs.snapshot), { contents: 'read' });
  assert.deepEqual(jobPermissions(jobs.draft), { contents: 'write' });
  for (const [id, job] of Object.entries(jobs)) {
    const text = job.join('\n');
    if (id !== 'tag' && id !== 'draft') assert.doesNotMatch(text, /: write\b/, `${id}: no write scope`);
  }

  const snapshot = jobs.snapshot.join('\n');
  assert.match(snapshot, /^ {4}needs: tag$/m);
  assert.match(snapshot, /^ {4}if: needs\.tag\.outputs\.created == 'true'$/m, 'only when this run created the tag');
  assert.match(snapshot, /ref: \$\{\{ needs\.tag\.outputs\.commit \}\}\n {10}persist-credentials: false\n {10}fetch-depth: 0/);
  assert.match(snapshot, /node-version-file: \.nvmrc$/m);
  for (const step of [/run: npm ci --ignore-scripts$/m, /run: npm run check -- --strict$/m, /run: npm test$/m,
    /npm run release-snapshot -- "\$TAG" /, /sha256sum -c SHA256SUMS/, /actions\/upload-artifact@/]) assert.match(snapshot, step);

  const draft = jobs.draft.join('\n');
  assert.match(draft, /^ {4}needs: snapshot$/m);
  assert.doesNotMatch(draft, /actions\/checkout@/, 'the draft job checks out nothing');
  assert.deepEqual([...draft.matchAll(/uses: ([\w./-]+)@/g)].map((m) => m[1]), ['actions/download-artifact'], 'the only action is the artifact download');
  assert.doesNotMatch(draft, /\bnpm\b|\bnode\b|\bnpx\b|scripts\//, 'no npm, node or repository script in the draft job');
  assert.match(draft, /sha256sum -c SHA256SUMS/);
  assert.match(draft, /gh release create "\$TAG" --verify-tag --draft /, 'a draft on the existing tag');
  assert.doesNotMatch(draft, /--prerelease|draft=false|make_latest|git (?:tag|push)/, 'never publishes and never tags');
});

test('issue-assign.yml, take-reminder.yml and thank-past-contributors.yml: main\'s code only, the narrowest permissions, concurrency per job', () => {
  for (const name of ['issue-assign.yml', 'take-reminder.yml', 'thank-past-contributors.yml', 'community-health.yml']) {
    const lines = WORKFLOWS.find((w) => w.name === name).lines;
    const text = lines.map(code).join('\n');
    assert.equal(lines.find((l) => /^permissions:/.test(l)), 'permissions: {}', `${name}: nothing at the top`);
    assert.ok(!lines.some((l) => /^concurrency:/.test(l)), `${name}: no workflow-level concurrency`);
    const jobs = jobsOf(lines);
    assert.deepEqual(Object.keys(jobs).length, 1, `${name}: one job`);
    const [job] = Object.values(jobs);
    const want = {
      'thank-past-contributors.yml': { contents: 'read', issues: 'read', 'pull-requests': 'write' },
      'community-health.yml': { contents: 'read', issues: 'write', 'pull-requests': 'read' }, // listing pull requests needs it
    }[name] ?? { contents: 'read', issues: 'write' };
    assert.deepEqual(jobPermissions(job), want, `${name}: contents: read for the checkout, and only the write it comments with (a pull request comment needs pull-requests: write)`);
    assert.ok(job.includes('    concurrency:'), `${name}: concurrency at job level`);
    const checkouts = [...text.matchAll(/uses: actions\/checkout@[0-9a-f]{40}\n {8}with:\n((?: {10}.*\n?)+)/g)].map((m) => m[1]);
    assert.equal(checkouts.length, 1, `${name}: one checkout`);
    assert.match(checkouts[0], /^ {10}ref: main$/m, `${name}: checks out main`);
    assert.match(checkouts[0], /^ {10}persist-credentials: false$/m);
    assert.doesNotMatch(text, /pull_request\.head|head_ref|refs\/pull|github\.event\.issue\.pull_request\.(?:url|html_url)|\bgh pr checkout\b/, `${name}: no pull request code`);
    assert.doesNotMatch(text, /\bnpm\b|\bnpx\b|\byarn\b|\bpnpm\b/, `${name}: installs no dependency`);
  }
  const assign = wf('issue-assign.yml');
  assert.match(assign, /^ {4}concurrency:\n {6}group: issue-assign-\$\{\{ github\.event\.issue\.number \}\}\n {6}cancel-in-progress: false$/m);
  assert.match(assign, /^ {8}run: node scripts\/issue-assign\.mjs$/m);
  assert.doesNotMatch(assign, /GITHUB_EVENT_PATH:|BODY:/, 'the runner reads the default event file; no body in env:');
  assert.match(assign, /^ {4}if: \$\{\{ !github\.event\.issue\.pull_request && github\.event\.issue\.state == 'open' && github\.event\.comment\.user\.type == 'User' && /m);
  const remind = wf('take-reminder.yml');
  assert.deepEqual(triggers(WORKFLOWS.find((w) => w.name === 'take-reminder.yml').lines), ['schedule', 'workflow_dispatch']);
  assert.match(remind, /vars\.TAKE_REMINDER_MODE == 'on' \|\| vars\.TAKE_REMINDER_MODE == 'shadow'/);
  assert.match(remind, /github\.ref == 'refs\/heads\/main'/);
  assert.match(remind, /^ {8}run: node scripts\/take-reminder\.mjs$/m);
  const thank = wf('thank-past-contributors.yml');
  assert.deepEqual(triggers(WORKFLOWS.find((w) => w.name === 'thank-past-contributors.yml').lines), ['workflow_dispatch'], 'started by hand only');
  assert.match(thank, /default: shadow/, 'a run lists only unless asked to post');
  assert.match(thank, /options: \[shadow, 'on'\]/, "'on' is quoted: bare, YAML reads it as the boolean true and the run can never post");
  assert.match(thank, /github\.ref == 'refs\/heads\/main'/);
  assert.match(thank, /^ {8}run: node scripts\/thank-past-contributors\.mjs$/m);
  const health = wf('community-health.yml');
  assert.deepEqual(triggers(WORKFLOWS.find((w) => w.name === 'community-health.yml').lines), ['schedule', 'workflow_dispatch']);
  assert.match(health, /github\.ref == 'refs\/heads\/main'/);
  assert.match(health, /^ {8}run: node scripts\/community-health\.mjs$/m);
});

// Moved from scripts/build.test.mjs when the website left this repository (#1280).
// ---------- CI workflows must not run `gh pr view` (no bot logic) ----------
// The old regenerate bot is gone (2026-08). Its successor, regenerate.yml
// (docs/regeneration-bot.md), runs on main only and never inspects pull
// requests; if a workflow ever runs `gh pr view` it is probably bot logic
// deciding from pull-request content, which stays banned.
test('no workflow runs `gh pr view` (bot logic is banned from CI)', () => {
  const dir = join(ROOT, '.github/workflows');
  const files = readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'));
  assert.ok(files.length > 0, `no workflow files found in ${dir}`);
  const offenders = [];
  for (const file of files) {
    const source = readFileSync(join(dir, file), 'utf8');
    source.split('\n').forEach((raw, i) => {
      const code = raw.trim().replace(/^#.*$/, '');
      if (/gh pr view\s/.test(code)) offenders.push(`${file}:${i + 1}: 'gh pr view' is bot logic — not allowed in CI`);
    });
  }
  assert.deepEqual(offenders, [], offenders.join('\n'));
});
