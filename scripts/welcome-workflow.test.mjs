import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Reads .github/workflows/welcome.yml as text; no network, no YAML parser.
const workflow = readFileSync(new URL('../.github/workflows/welcome.yml', import.meta.url), 'utf8');
const ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR', 'CONTRIBUTOR'];
const EVENTS = [
  { name: 'pull_request_target', field: 'pull_request' },
  { name: 'issues', field: 'issue' },
];

// The job-level `if:` of "greet": a folded block scalar, up to the next key at job level.
function greetIf() {
  const match = workflow.match(/\n  greet:\n[\s\S]*?\n    if: >-\n((?: {6}.*\n)+)/);
  assert.ok(match, 'the greet job has a folded if: >- block');
  return match[1];
}

// One parenthesised branch of the if per event, split on the top-level ||.
function branch(eventName) {
  const parts = greetIf().split(/\n\s*\|\|\s*/);
  const found = parts.find((part) => part.includes(`github.event_name == '${eventName}'`));
  assert.ok(found, `the if has a branch for ${eventName}`);
  return found;
}

test('welcome: the if skips bots for each event', () => {
  for (const { name, field } of EVENTS) {
    assert.match(branch(name), new RegExp(`github\\.event\\.${field}\\.user\\.type != 'Bot'`), name);
  }
});

test('welcome: the if skips all four existing-contributor associations for each event', () => {
  for (const { name, field } of EVENTS) {
    const text = branch(name);
    for (const association of ASSOCIATIONS) {
      assert.ok(
        text.includes(`github.event.${field}.author_association != '${association}'`),
        `${name} excludes ${association}`,
      );
    }
    // Each branch only reads its own event's fields.
    const other = EVENTS.find((event) => event.name !== name).field;
    assert.doesNotMatch(text, new RegExp(`github\\.event\\.${other}\\.`), `${name} reads only ${field}`);
  }
});

test('welcome: the if is joined by && within each event and || between events', () => {
  const ifText = greetIf();
  assert.equal(ifText.split('||').length, 2, 'exactly one || between the two events');
  for (const { name } of EVENTS) {
    assert.doesNotMatch(branch(name), /\|\|/, `${name} branch has no ||`);
  }
});

test('welcome: no checkout and no run step', () => {
  assert.doesNotMatch(workflow, /actions\/checkout/);
  assert.doesNotMatch(workflow, /^\s*(?:-\s+)?run:/m);
  const uses = workflow.match(/^\s*-?\s*uses:.*$/gm) ?? [];
  assert.equal(uses.length, 1, 'only one step');
  assert.match(uses[0], /actions\/first-interaction@1c4688942c71f71d4f5502a26ea67c331730fa4d # v3\.1\.0$/);
});

test('welcome: permissions are unchanged', () => {
  assert.match(workflow, /^permissions: \{\}$/m, 'no workflow-level permissions');
  const job = workflow.match(/\n    permissions:\n((?: {6}\S.*\n)+)/);
  assert.ok(job, 'the greet job lists its permissions');
  assert.deepEqual(job[1].trim().split('\n').map((line) => line.trim()), ['issues: write', 'pull-requests: write']);
  assert.equal((workflow.match(/permissions:/g) ?? []).length, 2, 'no other permissions block');
});
