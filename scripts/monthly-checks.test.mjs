import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CHECKS, noteOf, openIssue, renderReport, TITLE_PREFIX } from './monthly-checks.mjs';
import { opencodeConfig } from './lib/opencode-config.mjs';
import { checkOpencodeSchema, formatReport as formatOpencodeReport, isFailure, noteLine, openExternalRefs, USER_AGENT as OPENCODE_UA } from './lib/opencode-schema-check.mjs';
import { tokenOf } from './lib/robots.mjs';

const FENCE = '`'.repeat(3);

test('every monthly check points at an existing script', () => {
  for (const c of CHECKS) assert.ok(existsSync(new URL(`../${c.script}`, import.meta.url)), c.script);
});

test('a clean run says so and prints no output blocks', () => {
  const body = renderReport(CHECKS.map((c) => ({ name: c.name, ok: true, output: 'fine' })), { month: '2026-12' });
  assert.match(body, /All 4 checks passed/);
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

test('the routine passes --robots=rfc9309 to check-sources, verify-quotes and check-opencode-schema, and to no other check', () => {
  const byScript = Object.fromEntries(CHECKS.map((c) => [c.script, c.args]));
  assert.deepEqual(byScript, {
    'scripts/check-links.mjs': [],
    'scripts/check-sources.mjs': ['--robots=rfc9309'],
    'scripts/verify-quotes.mjs': ['--robots=rfc9309'],
    'scripts/check-opencode-schema.mjs': ['--robots=rfc9309'],
  });
  const src = readFileSync(new URL('./monthly-checks.mjs', import.meta.url), 'utf8');
  assert.match(src, /spawnSync\(process\.execPath, \[script, \.\.\.args\]/, 'the arguments reach the script');
});

test('a check that prints a Note: line has it next to its result in the table', () => {
  assert.equal(noteOf('✓ fine\nNote: 3 external $ref opened (models.dev)\r\nNote: second\n'), '3 external $ref opened (models.dev)');
  assert.equal(noteOf('no note here'), '');
  assert.equal(noteOf('Note: a | b'), 'a \\| b', 'a pipe cannot break the table');
  const body = renderReport([{ name: 'A', ok: true, output: '', note: '3 external $ref opened (models.dev)' }, { name: 'B', ok: true, output: '' }]);
  assert.match(body, /\| A \| ✅ passed · 3 external \$ref opened \(models\.dev\) \|/);
  assert.match(body, /\| B \| ✅ passed \|/);
});

// ---- the OpenCode schema check (scripts/lib/opencode-schema-check.mjs), with the network stubbed ----
// The fixture schemas below are small schemas written for these tests. They are NOT OpenCode's real schema
// (https://opencode.ai/config.json); they only have the shape the check relies on.

const SCHEMA_URL = 'https://opencode.ai/config.json';
const MODEL_REF = 'https://models.dev/model-schema.json#/$defs/Model';
const realConfig = () => opencodeConfig(JSON.parse(readFileSync(new URL('../data/providers.json', import.meta.url), 'utf8')));
const fixtureSchema = (extra = {}) => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: SCHEMA_URL,
  type: 'object',
  properties: {
    $schema: { type: 'string' },
    small_model: { $ref: MODEL_REF, description: 'an external reference, as OpenCode has' },
    providers: { type: 'object', additionalProperties: { $ref: '#/$defs/Provider' } },
  },
  $defs: {
    Provider: {
      type: 'object',
      required: ['name', 'env', 'package', 'settings', 'models'],
      properties: { name: { type: 'string' }, env: { type: 'array', items: { type: 'string' } }, package: { type: 'string' }, settings: { type: 'object' }, models: { type: 'object' } },
    },
  },
  ...extra,
});
// A fetch stub: `routes` maps a URL to [status, body, content-type]; anything else answers 404. Every requested URL is recorded.
const stubFetch = (routes) => {
  const requested = [];
  const fetchImpl = async (url, options = {}) => {
    requested.push({ url: String(url), ua: options.headers?.['User-Agent'] });
    const [status, body, type] = routes[String(url)] ?? [404, '', 'text/plain'];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type ?? 'application/json' } });
  };
  return { fetchImpl, requested };
};
const run = (routes, config = realConfig()) => {
  const stub = stubFetch(routes);
  return checkOpencodeSchema({ config, mode: 'rfc9309', fetchImpl: stub.fetchImpl }).then((result) => ({ result, requested: stub.requested }));
};

test('openExternalRefs opens a $ref to another host and leaves same-document and same-origin ones alone', () => {
  const schema = fixtureSchema({ $defs: { ...fixtureSchema().$defs, Local: { $ref: 'other.json' }, Ext: { anyOf: [{ $ref: 'https://models.dev/x.json' }] } } });
  const before = JSON.stringify(schema);
  const { schema: open, opened, hosts } = openExternalRefs(schema, SCHEMA_URL);
  assert.equal(JSON.stringify(schema), before, 'the input is not changed');
  assert.equal(opened, 2);
  assert.deepEqual(hosts, ['models.dev']);
  assert.deepEqual(open.properties.small_model, { description: 'an external reference, as OpenCode has' }, 'the $ref is gone, its siblings stay');
  assert.deepEqual(open.$defs.Ext, { anyOf: [{}] }, 'a $ref standing alone becomes {}');
  assert.equal(open.properties.providers.additionalProperties.$ref, '#/$defs/Provider', 'a same-document $ref is kept');
  assert.equal(open.$defs.Local.$ref, 'other.json', 'a relative $ref on the same origin is kept');
});

test('opencode.json passes a fixture schema it satisfies; the external $ref is opened, not fetched', async () => {
  const { result, requested } = await run({ [SCHEMA_URL]: [200, fixtureSchema()] });
  assert.equal(result.status, 'ok', JSON.stringify(result));
  assert.equal(result.id, SCHEMA_URL);
  assert.equal(result.opened, 1);
  assert.equal(isFailure(result), false);
  assert.deepEqual(requested.map((r) => r.url), ['https://opencode.ai/robots.txt', SCHEMA_URL], 'models.dev is never requested');
  assert.ok(requested.every((r) => r.ua === OPENCODE_UA), 'every request carries the check\'s own user-agent');
  assert.equal(tokenOf(OPENCODE_UA), 'free-llm-api-hub-opencode-schema-check');
  const report = formatOpencodeReport(result, { providers: 2 });
  assert.match(report, /✓ opencode\.json \(2 providers\) is valid against https:\/\/opencode\.ai\/config\.json/);
  assert.match(report, /^Note: 1 external \$ref opened \(models\.dev\)$/m);
  assert.equal(noteOf(report), '1 external $ref opened (models.dev)');
});

test('a same-document $ref still applies: a provider without a name is a mismatch at its path', async () => {
  const { result } = await run({ [SCHEMA_URL]: [200, fixtureSchema()] }, { providers: { 'fllmh-x': { env: [], package: 'p', settings: {}, models: {} } } });
  assert.equal(result.status, 'mismatch');
  assert.ok(result.errors.includes("/providers/fllmh-x: must have required property 'name'"), result.errors.join('\n'));
});

test('a fixture schema that requires a field the config lacks fails, naming the path and the schema id', async () => {
  const { result } = await run({ [SCHEMA_URL]: [200, fixtureSchema({ required: ['providers', 'fixture_only_field'] })] });
  assert.equal(result.status, 'mismatch');
  assert.equal(isFailure(result), true);
  assert.deepEqual(result.errors, ["/: must have required property 'fixture_only_field'"]);
  const report = formatOpencodeReport(result);
  assert.match(report, /✗ opencode\.json does not match https:\/\/opencode\.ai\/config\.json \(1 error\):/);
  assert.match(report, /\/: must have required property 'fixture_only_field'/);
});

test('a schema that answers 404 is "could not fetch" with the status, and fails the check', async () => {
  const { result } = await run({});
  assert.deepEqual(result, { status: 'could not fetch', url: SCHEMA_URL, error: 'HTTP 404' });
  assert.equal(isFailure(result), true);
  assert.equal(formatOpencodeReport(result), '✗ could not fetch https://opencode.ai/config.json: HTTP 404');
  assert.equal(noteLine(result), '');
});

test('robots.txt: a disallowed schema is not requested and does not fail; a robots.txt answering 5xx is "could not fetch"', async () => {
  const blocked = await run({ 'https://opencode.ai/robots.txt': [200, 'User-agent: *\nDisallow: /config.json\n', 'text/plain'], [SCHEMA_URL]: [200, fixtureSchema()] });
  assert.equal(blocked.result.status, 'person_only');
  assert.equal(isFailure(blocked.result), false);
  assert.deepEqual(blocked.requested.map((r) => r.url), ['https://opencode.ai/robots.txt']);
  assert.match(formatOpencodeReport(blocked.result), /not checked: person_only/);
  const down = await run({ 'https://opencode.ai/robots.txt': [503, '', 'text/plain'], [SCHEMA_URL]: [200, fixtureSchema()] });
  assert.equal(down.result.status, 'could not fetch');
  assert.match(down.result.error, /robots\.txt answered HTTP 503/);
  assert.equal(isFailure(down.result), true);
  assert.deepEqual(down.requested.map((r) => r.url), ['https://opencode.ai/robots.txt']);
});

test('an answer that is not JSON is "could not fetch", never page text', async () => {
  const { result } = await run({ [SCHEMA_URL]: [200, '<html>secret page text</html>', 'text/html'] });
  assert.deepEqual(result, { status: 'could not fetch', url: SCHEMA_URL, error: 'the answer is not JSON' });
  assert.doesNotMatch(formatOpencodeReport(result), /secret/);
});
