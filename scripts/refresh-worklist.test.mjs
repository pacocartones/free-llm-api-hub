import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { stalenessWorklist } from './staleness.mjs';
import {
  worklistIssueBody, updateWorklistIssue, quoteDriftSection, readQuoteDrift, trackerStatusBlock, replaceStatusBlock, updateTrackerIssue,
  markedBlock, TRACKERS, STATUS_START, STATUS_END,
} from './refresh-worklist.mjs';
import { renderIssue, buildReport, parseState, ISSUE_TITLE } from './lib/source-watch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'scripts/refresh-worklist.mjs');
const SHA = '0123456789abcdef0123456789abcdef01234567';
const NOW = new Date('2026-11-14T12:00:00Z');
const ENDPOINT = 'repos/pacocartones/free-llm-api-hub/issues/4';
const issue = (body, fields = {}) => JSON.stringify({ number: 4, state: 'open', body, ...fields });
const fixture = [
  ...[60, 61, 90, 91].map((age) => ({
    slug: `age-${age}`, name: `Age ${age}`, verified: true,
    last_verified: new Date(+NOW - age * 86400000).toISOString().slice(0, 10),
  })),
  { slug: 'unknown', name: 'Unknown', verified: false, notes: 'Needs human review.', docs_url: 'https://example.invalid/$(do-not-run)' },
];

test('dated body reuses the renderer without changing providers', () => {
  const before = JSON.stringify(fixture);
  const body = worklistIssueBody(fixture, NOW, SHA);
  assert.ok(body.includes(stalenessWorklist(fixture, NOW)));
  assert.match(body, /2026-11-14 UTC/);
  assert.ok(body.includes(`https://github.com/pacocartones/free-llm-api-hub/blob/${SHA}/data/providers.json`));
  assert.ok(body.includes('Worklist refresh only; provider claims were not re-verified.'));
  assert.match(body, /entire issue body.*replaced on.*refresh/i);
  assert.match(body, /discussion.*comments/i);
  assert.match(body, /checked boxes.*not evidence/i);
  assert.match(body, /🔴 1 overdue · 🟡 2 due soon · ⚠️ 1 never verified · ✅ 1 fresh/);
  assert.ok(body.endsWith('\n') && !body.endsWith('\n\n'));
  assert.equal(JSON.stringify(fixture), before);
});

test('empty and equal-date fixtures preserve renderer output', () => {
  for (const providers of [[], ['z', 'a', 'm'].map((slug) => ({ slug, name: slug, verified: true, last_verified: '2026-08-15' }))]) {
    const before = JSON.stringify(providers);
    const body = worklistIssueBody(providers, NOW, SHA);
    assert.ok(body.endsWith(`${stalenessWorklist(providers, NOW)}\n`));
    assert.equal(JSON.stringify(providers), before);
    if (!providers.length) assert.match(body, /🔴 0 overdue · 🟡 0 due soon · ⚠️ 0 never verified · ✅ 0 fresh/);
  }
});

test('UTC header and report share one clock', () => {
  const providers = [{ slug: 'boundary', name: 'Boundary', verified: true, last_verified: '2026-09-14' }];
  for (const [clock, date, due] of [
    ['2026-11-13T23:59:59.999Z', '2026-11-13', 0],
    ['2026-11-14T00:00:00.000Z', '2026-11-14', 1],
  ]) {
    const now = new Date(clock);
    const body = worklistIssueBody(providers, now, SHA);
    assert.ok(body.includes(`${date} UTC`));
    assert.ok(body.includes(stalenessWorklist(providers, now)));
    assert.ok(body.includes(`🟡 ${due} due soon`));
  }
});

test('invalid source SHA and invalid clock are rejected', () => {
  for (const sha of ['', SHA.toUpperCase(), SHA.slice(1), `${SHA}0`, null, `${SHA}\n`]) {
    assert.throws(() => worklistIssueBody([], NOW, sha), /SHA/);
  }
  for (const clock of [new Date(NaN), null, '2026-11-14', 0]) {
    assert.throws(() => worklistIssueBody([], clock, SHA), /clock/);
  }
});

test('identical issue skips PATCH', () => {
  const calls = [];
  assert.equal(updateWorklistIssue('same\n', (args, input) => {
    calls.push({ args, input });
    return issue('same\n');
  }), false);
  assert.deepEqual(calls, [{ args: ['api', ENDPOINT], input: undefined }]);
});

test('changed issue patches body only through stdin', () => {
  const body = 'Quotes " \' ` $(never-run)\n${untrusted}\nhttps://example.invalid';
  const calls = [];
  assert.equal(updateWorklistIssue(body, (args, input) => {
    calls.push({ args, input });
    return calls.length === 1 ? issue('old') : issue(body);
  }), true);
  assert.deepEqual(calls[0], { args: ['api', ENDPOINT], input: undefined });
  assert.deepEqual(calls[1].args, ['api', '--method', 'PATCH', ENDPOINT, '--input', '-']);
  assert.deepEqual(JSON.parse(calls[1].input), { body });
  assert.ok(calls.every(({ args }) => !args.includes(body)));
});

test('closed missing malformed and PR targets fail closed', () => {
  for (const reply of [
    issue('old', { state: 'closed' }), issue('old', { number: 5 }),
    issue(null), issue('old', { pull_request: {} }), issue('old', { pull_request: null }),
    '{}', 'null', '[]', '', 'not JSON',
  ]) {
    let calls = 0;
    assert.throws(() => updateWorklistIssue('new', () => { calls++; return reply; }));
    assert.equal(calls, 1);
  }
});

test('GET and PATCH failures propagate', () => {
  for (const failAt of [1, 2]) {
    let calls = 0;
    const failure = new Error(`denied at ${failAt}`);
    assert.throws(() => updateWorklistIssue('new', () => {
      if (++calls === failAt) throw failure;
      return issue('old');
    }), (error) => error === failure);
    assert.equal(calls, failAt);
  }
});

test('mismatched PATCH response is not success', () => {
  for (const reply of [issue('wrong'), issue('new', { number: 5 }), '{}', 'null', 'invalid JSON']) {
    let calls = 0;
    assert.throws(() => updateWorklistIssue('new', () => ++calls === 1 ? issue('old') : reply));
    assert.equal(calls, 2);
  }
});

test('preview CLI needs no gh and changes no dataset', () => {
  const before = readFileSync(join(ROOT, 'data/providers.json'));
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { pathToFileURL } from 'node:url';
    const original = childProcess.execFileSync;
    childProcess.execFileSync = (command, args, options) => {
      if (command !== 'git') throw new Error('gh unavailable; no external commands allowed');
      return original(command, args, options);
    };
    syncBuiltinESMExports();
    process.argv = [process.execPath, ${JSON.stringify(CLI)}];
    await import(pathToFileURL(process.argv[1]));
  `], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  assert.match(output, /Worklist refresh only; provider claims were not re-verified\./);
  assert.match(output, /\*\*Summary:\*\*/);
  assert.deepEqual(readFileSync(join(ROOT, 'data/providers.json')), before);
});

test('import has no CLI side effects and unknown CLI arguments fail', () => {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(new URL('./refresh-worklist.mjs', import.meta.url).href)});`], { encoding: 'utf8' });
  assert.equal(output, '');
  const result = (() => {
    try { execFileSync(process.execPath, [CLI, '--unknown'], { encoding: 'utf8', stdio: 'pipe' }); }
    catch (error) { return error; }
    assert.fail('unknown argument should fail');
  })();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unknown argument/);
});

test('weekly workflow publishes only trusted main with narrowly scoped permissions', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/weekly-worklist.yml'), 'utf8');
  assert.match(workflow, /\n  schedule:\s*\n    - cron: ['"]17 9 \* \* 1['"]/);
  assert.match(workflow, /\n  workflow_dispatch: \{\}/);
  assert.match(workflow, /\npermissions: \{\}/);
  assert.match(workflow, /\nconcurrency:\s*\n  group: weekly-worklist\s*\n  cancel-in-progress: false/);
  assert.match(workflow, /if: \$\{\{ github\.repository == 'pacocartones\/free-llm-api-hub' && github\.ref == 'refs\/heads\/main' \}\}/);
  assert.match(workflow, /timeout-minutes: 5/);
  assert.match(workflow, /\n    permissions:\s*\n      contents: read\s*\n      issues: write/);
  assert.match(workflow, /uses: actions\/checkout@[0-9a-f]{40} #/);
  assert.match(workflow, /with:\s*\n          ref: main\s*\n          persist-credentials: false/);
  assert.match(workflow, /uses: actions\/setup-node@[0-9a-f]{40} #/);
  assert.match(workflow, /node-version-file: \.nvmrc/);
  const focused = 'run: node --test scripts/refresh-worklist.test.mjs scripts/staleness.test.mjs';
  const publish = 'run: node scripts/refresh-worklist.mjs --write';
  assert.ok(workflow.includes(focused));
  assert.ok(workflow.indexOf(focused) < workflow.indexOf(publish));
  const steps = workflow.split(/\n      - /);
  const tokenSteps = steps.filter((step) => step.includes('GH_TOKEN'));
  assert.equal(tokenSteps.length, 1);
  assert.ok(tokenSteps[0].includes(publish));
  assert.match(tokenSteps[0], /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.equal((workflow.match(/github\.token/g) || []).length, 1);
  assert.doesNotMatch(workflow, /pull_request|pull_request_target|contents: write|npm (?:ci|install)|fetch-for-human-review|reverify\.mjs|fetch-models|probe\.mjs|verify-quotes|check-sources/);
  assert.doesNotMatch(workflow, /continue-on-error|\|\|\s*true/);
  for (const line of workflow.split('\n').filter((line) => line.trimStart().startsWith('run:'))) {
    assert.ok(!line.includes('${{'), 'commands must not interpolate event or issue data');
  }
});

test('write CLI bounds subprocesses and keeps child diagnostics private', () => {
  const output = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { pathToFileURL } from 'node:url';
    let ghCalls = 0;
    childProcess.execFileSync = (command, args, options) => {
      assert.equal(options.encoding, 'utf8');
      assert.equal(options.timeout, 30000);
      assert.equal(options.maxBuffer, 1024 * 1024);
      assert.deepEqual(options.stdio, ['pipe', 'pipe', 'pipe']);
      assert.ok(!options.shell);
      if (command === 'git') {
        assert.deepEqual(args, ['rev-parse', 'HEAD']);
        return ${JSON.stringify(SHA)} + '\\n';
      }
      assert.equal(command, 'gh');
      ghCalls++;
      if (ghCalls === 1) assert.deepEqual(args.slice(0, 4), ['api', '--method', 'GET', 'search/issues'], 'the source-watch search comes first');
      throw new Error('fake-secret-token in child diagnostic');
    };
    syncBuiltinESMExports();
    process.argv = [process.execPath, ${JSON.stringify(CLI)}, '--write'];
    await import(pathToFileURL(process.argv[1]));
    assert.equal(ghCalls, 2, 'a failed source-watch search does not stop the worklist; the failed #4 GET does');
  `], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
  assert.equal(output.status, 1);
  assert.equal(output.stdout, '');
  assert.equal(output.stderr, 'Worklist refresh failed. Check arguments, git HEAD, and access to open issue #4.\n');
});

// --- Quote drift (issue #4) ---------------------------------------------------------------------------------------------------------

const watchRows = [
  { id: 'beta.card_required.sentence', slug: 'beta', kind: 'field_sentence', source_url: 'https://b.example/p', read_on: '2026-11-26', status: 'missing' },
  { id: 'alpha.sentence', slug: 'alpha', kind: 'sentence', source_url: 'https://a.example/t', read_on: '2026-11-26', status: 'missing' },
  { id: 'alpha.commercial_ok.sentence', slug: 'alpha', kind: 'field_sentence', source_url: 'https://a.example/t', read_on: '2026-11-26', status: 'missing' },
  { id: 'horde.commercial_ok.sentence', slug: 'horde', kind: 'field_sentence', source_url: 'https://h.example/faq', read_on: '2026-11-29', status: 'browser_read' },
  { id: 'gamma.sentence', slug: 'gamma', kind: 'sentence', source_url: 'https://g.example/x', read_on: '2026-11-26', status: 'fetch_error', http: 403, reason: 'HTTP 403' },
];
const watchBody = (rows, previous = null) => renderIssue(buildReport(rows, previous, { ranAt: '2026-12-07T06:41:00Z' }));
const search = (...items) => JSON.stringify({ total_count: items.length, items });
const watchIssue = (fields) => ({ number: 1128, title: ISSUE_TITLE, state: 'open', ...fields });

test('drift, open issue: providers and quotes no longer found, a checklist line per provider, fetch errors of two runs', () => {
  const body = watchBody(watchRows, { fetch_errors: { 'https://g.example/x': 1 } });
  const calls = [];
  const drift = readQuoteDrift((args, input) => { calls.push({ args, input }); return search(watchIssue({ body })); });
  assert.equal(calls.length, 1, 'one search call');
  assert.deepEqual(calls[0].args, ['api', '--method', 'GET', 'search/issues', '-f', `q=repo:pacocartones/free-llm-api-hub is:issue in:title "${ISSUE_TITLE}"`, '-f', 'per_page=20']);
  assert.deepEqual(drift.missing, [{ slug: 'alpha', ids: ['alpha.sentence', 'alpha.commercial_ok.sentence'] }, { slug: 'beta', ids: ['beta.card_required.sentence'] }]);
  assert.equal(drift.flaggedTwoRuns, 1);
  assert.equal(drift.browserRead, 1);
  const section = quoteDriftSection(drift);
  assert.match(section, /\*\*2 providers\*\* with \*\*3 quotes\*\* no longer found · \*\*1 fetch error\*\* lasting two runs in a row · 1 quote read in a browser, not checkable by the job\./);
  assert.match(section, /^- \[ \] `alpha` — 2 quotes \(\[#1128\]\(https:\/\/github\.com\/pacocartones\/free-llm-api-hub\/issues\/1128\)\)$/m);
  assert.match(section, /^- \[ \] `beta` — 1 quote \(\[#1128\]/m);
  assert.doesNotMatch(section, /horde|gamma/, 'browser-read quotes and fetch errors get no checklist line');
  const full = worklistIssueBody([], NOW, SHA, drift);
  assert.ok(full.includes(section) && full.endsWith(`${stalenessWorklist([], NOW)}\n`));
});

test('drift: a URL with two fetch errors in a row that becomes person_only is not counted as a fetch error of this run', () => {
  const personOnly = { ...watchRows[4], status: 'person_only', reason: 'robots.txt answered HTTP 403' };
  delete personOnly.http;
  const rows = [...watchRows.slice(0, 4), personOnly];
  const body = watchBody(rows, { fetch_errors: { 'https://g.example/x': 2 } });
  const drift = readQuoteDrift(() => search(watchIssue({ body })));
  assert.equal(drift.flaggedTwoRuns, 0);
  assert.match(quoteDriftSection(drift), /\*\*0 fetch errors\*\* lasting two runs in a row/);
  const again = watchBody(watchRows, parseState(body));
  assert.equal(readQuoteDrift(() => search(watchIssue({ body: again }))).flaggedTwoRuns, 1, 'its next fetch error goes on from the kept count');
});

test('drift, closed issue: no quote drift in the last source watch, with its date', () => {
  const drift = readQuoteDrift(() => search(watchIssue({ state: 'closed', body: watchBody(watchRows.slice(3, 4)), closed_at: '2026-12-08T00:00:00Z' })));
  assert.equal(quoteDriftSection(drift), '### 🔎 Quote drift\nNo quote drift in the last source watch (2026-12-07).');
});

test('drift, absent issue or failed search: each says which, never a failed worklist', () => {
  const absent = [
    () => search(), () => search({ ...watchIssue({ body: 'x' }), title: `${ISSUE_TITLE} (old)` }),
    () => search({ ...watchIssue({ body: 'x' }), pull_request: {} }),
  ];
  const unreadable = [
    () => 'not JSON', () => 'null', () => '{"items":"x"}', () => '{"incomplete_results":true,"items":[]}',
    () => search(watchIssue({ body: '' })),
    () => { throw new Error('HTTP 403 rate limited, token fake-secret'); },
  ];
  for (const [state, replies, text] of [
    ['absent', absent, 'Source watch has not reported yet.'],
    ['unreadable', unreadable, 'The source watch issue could not be read in this refresh.'],
  ]) for (const reply of replies) {
    const drift = readQuoteDrift(reply);
    assert.deepEqual(drift, { state });
    assert.equal(quoteDriftSection(drift), `### 🔎 Quote drift\n_${text}_`);
  }
  const partial = readQuoteDrift(() => JSON.stringify({ ...JSON.parse(search(watchIssue({ state: 'closed', body: 'run of 2026-12-07' }))), incomplete_results: true }));
  assert.equal(partial.state, 'closed', 'an incomplete search that found the issue is used');
  assert.match(worklistIssueBody([], NOW, SHA), /Source watch has not reported yet/, 'the default when no drift is passed');
});

test('drift keeps only our ids and slugs, never page text', () => {
  const body = [
    `Automated weekly source watch, run of 2026-12-07.`, '', '## Missing quotes, per provider', '', 'Provider prose here.', '',
    '### alpha', '', '| Quote id | Kind | Source | Read on |', '|---|---|---|---|',
    '| `alpha.sentence` | sentence | https://a.example/ | 2026-11-01 |', '| `Free tier: 1,000 requests per day` | x | y | z |',
    '', '### <img src=x onerror=alert(1)>', '', '| `evil.sentence` | sentence | https://e.example/ | 2026-11-01 |',
  ].join('\n');
  const drift = readQuoteDrift(() => search(watchIssue({ body })));
  assert.deepEqual(drift.missing, [{ slug: 'alpha', ids: ['alpha.sentence'] }]);
  assert.doesNotMatch(quoteDriftSection(drift), /Free tier|img|evil|prose/);
});

test('drift reads the lowest-numbered issue with the exact title, like the source watch', () => {
  const drift = readQuoteDrift(() => search(watchIssue({ number: 2000, state: 'closed', body: 'run of 2026-12-07' }), watchIssue({ number: 1128, state: 'closed', body: 'run of 2026-11-30' })));
  assert.deepEqual(drift, { state: 'closed', number: 1128, ranOn: '2026-11-30' });
});

// --- Tracker status blocks (#7, #8, #455) -------------------------------------------------------------------------------------------

const check = (status, quote) => ({ status, checked: '2026-11-20', sources: ['https://x.example/'], ...(quote ? { quote } : {}) });
const DATASET = [
  { slug: 'b-true', is_text_llm: true, verified: true, models_free: ['m1'], phone_required: true, commercial_ok: true,
    field_checks: { phone_required: check('stated', 'We ask for a phone.'), commercial_ok: check('stated', 'Commercial use is allowed.') } },
  { slug: 'a-false', is_text_llm: true, verified: true, models_free: null, phone_required: false, commercial_ok: false,
    field_checks: { phone_required: check('stated', 'No phone.') } },
  { slug: 'c-cond', is_text_llm: true, verified: true, models_free: [], phone_required: null, commercial_ok: 'conditional',
    field_checks: { phone_required: check('source_silent'), commercial_ok: check('stated', 'Allowed if you credit us.') } },
  { slug: 'd-null', is_text_llm: true, verified: false, phone_required: null, commercial_ok: null,
    field_checks: { phone_required: check('needs_account'), commercial_ok: check('sources_disagree') } },
  { slug: 'e-image', is_text_llm: false, verified: true, models_free: null, phone_required: null, commercial_ok: null },
];

test('tracker blocks on a fixed small dataset: counts, nulls per reason, values without a quote, missing samples', () => {
  const before = JSON.stringify(DATASET);
  const [phone, commercial, models] = TRACKERS.map((t) => trackerStatusBlock(t, DATASET, NOW, SHA));
  const first = `_Status at main [\`0123456\`](https://github.com/pacocartones/free-llm-api-hub/commit/${SHA}) (2026-11-14 UTC), generated from \`data/providers.json\` by \`scripts/refresh-worklist.mjs\`. This block is replaced on each weekly refresh; write outside the markers._`;
  assert.equal(phone, [first, '',
    '- **5** providers: **1** `true`, **1** `false`, **3** `null`.',
    '- `null` by reason (`field_checks.phone_required`): 1 `source_silent`, 1 `needs_account`, 0 `sources_disagree`.',
    '- `null` with no recorded reason (expected: none): `e-image`.',
    '- A value with no registered quote: none.'].join('\n'));
  assert.equal(commercial, [first, '',
    '- **5** providers: **1** `true`, **1** `false`, **1** `"conditional"`, **2** `null`.',
    '- `null` by reason (`field_checks.commercial_ok`): 0 `source_silent`, 0 `needs_account`, 1 `sources_disagree`.',
    '- `null` with no recorded reason (expected: none): `e-image`.',
    '- A value with no registered quote: `a-false`.'].join('\n'));
  assert.equal(models, [first, '', '**2** active text-LLM providers (`is_text_llm` and `verified`) have no `models_free` sample:', '', '- [ ] `a-false`', '- [ ] `c-cond`'].join('\n'));
  assert.equal(JSON.stringify(DATASET), before);
  assert.deepEqual(TRACKERS.map((t) => t.number), [7, 8, 455]);
});

test('only the block between the markers is replaced; anything else keeps the issue untouched', () => {
  const human = `Intro by a person.\r\n\r\n${STATUS_START}\nold\n${STATUS_END}\r\n\r\n## Rules\r\nKeep this.`;
  assert.equal(replaceStatusBlock(human, 'new'), `Intro by a person.\r\n\r\n${STATUS_START}\nnew\n${STATUS_END}\r\n\r\n## Rules\r\nKeep this.`);
  for (const body of ['No markers at all.', `${STATUS_START} only`, `${STATUS_END} then ${STATUS_START}`, `${STATUS_START}${STATUS_END}${STATUS_START}${STATUS_END}`]) {
    assert.equal(replaceStatusBlock(body, 'new'), null);
  }
  assert.equal(markedBlock('b'), `${STATUS_START}\nb\n${STATUS_END}`);
});

const tracker = (number, body, fields = {}) => JSON.stringify({ number, state: 'open', body, ...fields });

test('no markers: the tracker is read but not edited', () => {
  const calls = [];
  assert.equal(updateTrackerIssue(7, 'block', (args, input) => { calls.push({ args, input }); return tracker(7, 'Written by people.'); }), 'no-markers');
  assert.deepEqual(calls, [{ args: ['api', 'repos/pacocartones/free-llm-api-hub/issues/7'], input: undefined }]);
});

test('unchanged block: no PATCH; changed block: PATCH through stdin with the rest of the body kept', () => {
  const current = `Top.\n${markedBlock('block')}\nBottom.`;
  const calls = [];
  assert.equal(updateTrackerIssue(455, 'block', (args, input) => { calls.push({ args, input }); return tracker(455, current); }), 'unchanged');
  assert.equal(calls.length, 1);
  const next = `Top.\n${markedBlock('new $(never-run)')}\nBottom.`;
  const writes = [];
  assert.equal(updateTrackerIssue(455, 'new $(never-run)', (args, input) => { writes.push({ args, input }); return writes.length === 1 ? tracker(455, current) : tracker(455, next); }), 'updated');
  assert.deepEqual(writes[1].args, ['api', '--method', 'PATCH', 'repos/pacocartones/free-llm-api-hub/issues/455', '--input', '-']);
  assert.deepEqual(JSON.parse(writes[1].input), { body: next });
});

test('a closed, wrong, malformed or pull-request tracker fails closed, and a mismatched PATCH is not success', () => {
  const marked = markedBlock('old');
  for (const reply of [tracker(8, marked, { state: 'closed' }), tracker(9, marked), tracker(8, null), tracker(8, marked, { pull_request: {} }), '{}', 'not JSON']) {
    let calls = 0;
    assert.throws(() => updateTrackerIssue(8, 'new', () => { calls++; return reply; }));
    assert.equal(calls, 1);
  }
  let calls = 0;
  assert.throws(() => updateTrackerIssue(8, 'new', () => (++calls === 1 ? tracker(8, marked) : tracker(8, 'wrong'))), /PATCH response/);
  assert.equal(calls, 2);
});

test('write CLI: drift goes into #4, then each tracker; a tracker with no markers is printed, not edited', () => {
  const output = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { pathToFileURL } from 'node:url';
    const seen = [];
    childProcess.execFileSync = (command, args, options) => {
      if (command === 'git') return ${JSON.stringify(SHA)} + '\\n';
      seen.push(args.join(' '));
      if (args.includes('search/issues')) return JSON.stringify({ items: [{ number: 1128, title: ${JSON.stringify(ISSUE_TITLE)}, state: 'closed', body: 'run of 2026-12-07' }] });
      const n = Number(args.find((a) => a.startsWith('repos/')).split('/').pop());
      if (args.includes('PATCH')) {
        const { body } = JSON.parse(options.input);
        if (n === 4) assert.match(body, /No quote drift in the last source watch \\(2026-12-07\\)/);
        return JSON.stringify({ number: n, state: 'open', body });
      }
      return JSON.stringify({ number: n, state: 'open', body: n === 8 ? 'Kept.\\n<!-- AUTOGEN:status:start -->\\nold\\n<!-- AUTOGEN:status:end -->' : 'No markers.' });
    };
    syncBuiltinESMExports();
    process.argv = [process.execPath, ${JSON.stringify(CLI)}, '--write'];
    await import(pathToFileURL(process.argv[1]));
    assert.deepEqual(seen.filter((s) => s.includes('PATCH')).map((s) => s.split(' ')[3]), ['repos/pacocartones/free-llm-api-hub/issues/4', 'repos/pacocartones/free-llm-api-hub/issues/8']);
  `], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
  assert.equal(output.status, 0, output.stderr);
  assert.match(output.stdout, /Updated issue #4 worklist\./);
  assert.match(output.stdout, /Issue #7 has no AUTOGEN:status markers; not edited\. A maintainer would place once:\n\n<!-- AUTOGEN:status:start -->\n_Status at main/);
  assert.match(output.stdout, /Updated issue #8 status block\./);
  assert.match(output.stdout, /Issue #455 has no AUTOGEN:status markers; not edited\./);
});
