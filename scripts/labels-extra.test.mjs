import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LABEL, LABELS, NEEDS_COORDINATOR, SOLO, TRAIN_LABEL } from './lib/merge-train.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const profile = JSON.parse(read('.contributors.json'));
const rows = read('.github/labels.extra.tsv').split('\n')
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => line.split('\t'));
const TYPE_LABELS = ['bug', 'feature', 'docs', 'data', 'chore', 'priority:high', 'priority:low'];

test('labels.extra.tsv has one name, color and description per row, each name once', () => {
  for (const row of rows) {
    assert.equal(row.length, 3, `three tab-separated fields: ${row.join(' | ')}`);
    assert.match(row[0], /^\S(.*\S)?$/);
    assert.match(row[1], /^[0-9a-f]{6}$/, `${row[0]}: a six-digit lowercase hex color without #`);
    assert.ok(row[2].length > 0 && row[2].length <= 100, `${row[0]}: a description GitHub accepts`);
  }
  const names = rows.map(([name]) => name);
  assert.equal(new Set(names).size, names.length, 'no duplicate name');
});

test('every label in labels.extra.tsv is listed in .contributors.json, and every additional label has a row', () => {
  const names = rows.map(([name]) => name);
  for (const name of names) assert.ok(profile.labels.additional.includes(name), `${name} is in .contributors.json "additional"`);
  assert.deepEqual([...names].sort(), [...profile.labels.additional].sort());
});

test('.contributors.json "additional" mirrors the names in labels.extra.tsv, in the file\'s order', () => {
  assert.deepEqual(profile.labels.additional, rows.map(([name]) => name));
});

test('the merge-train rows match LABELS in the merge manager byte for byte', () => {
  const byName = Object.fromEntries(rows.map(([name, color, description]) => [name, { color, description }]));
  const queue = [LABEL, TRAIN_LABEL, SOLO, NEEDS_COORDINATOR];
  assert.deepEqual([...queue].sort(), Object.keys(LABELS).sort(), 'the four queue labels are the ones the manager creates');
  for (const name of queue) assert.deepEqual(byName[name], LABELS[name], name);
});

test('the label profile is the shared v2 set, with no type labels', () => {
  assert.equal(profile.labels.set, 'v2');
  for (const name of TYPE_LABELS) {
    assert.ok(!profile.labels.required.includes(name) && !profile.labels.additional.includes(name), `${name} is an issue type now, not a label`);
  }
});

test('issue forms set an issue type and no type label', () => {
  const forms = { 'bug_report.yml': 'Bug', 'inaccuracy.yml': 'Data', 'integration-report.yml': 'Data', 'new-provider.yml': 'Data', 'proposal.yml': 'Feature', 'task.yml': 'Task' };
  for (const [file, type] of Object.entries(forms)) {
    const form = read(`.github/ISSUE_TEMPLATE/${file}`);
    assert.match(form, new RegExp(`^type: ${type}$`, 'm'), `${file} sets type ${type}`);
    const labels = form.match(/^labels: (.*)$/m);
    if (file === 'task.yml') assert.equal(labels?.[1], '["help wanted"]');
    else assert.equal(labels, null, `${file} sets no labels`);
  }
});

test('workflows that open issues set the issue type through the API and warn when it is dropped', () => {
  const cases = [['regenerate.yml', 'Task', "-f 'labels[]=area:ci'"], ['verify.yml', 'Task', ''], ['lighthouse.yml', 'Bug', "-f 'labels[]=area:site'"]];
  for (const [file, type, labels] of cases) {
    const wf = read(`.github/workflows/${file}`);
    assert.doesNotMatch(wf, /gh issue create --/, `${file}: gh issue create cannot set a type`);
    assert.ok(wf.includes(`-F body=@"$body" -f type=${type}${labels ? ' ' + labels : ''} --jq`), `${file} creates the issue with type ${type}`);
    assert.ok(wf.includes(`[ "\${created#* }" = ${type} ] || echo "::warning title=`), `${file} warns when the type is missing`);
    for (const name of TYPE_LABELS) assert.ok(!wf.includes(`--label ${name}`), `${file} adds no ${name} label`);
  }
});
