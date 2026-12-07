import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notFreeErrors } from './lib/not-free-data.mjs';

// A small valid document used as the starting point for every test.
function validDocument() {
  return {
    groups: [
      {
        id: 'valid-group',
        title: 'Valid group',
        intro: 'A valid introduction.',
      },
    ],
    alternatives_note: 'A sentence about alternatives.',
    entries: [
      {
        id: 'valid-entry',
        name: 'Example Provider',
        group: 'valid-group',
        slug: null,
        modalities: ['text'],
        expectation: 'An example expectation.',
        summary: 'An example summary.',
        short: 'A short example.',
        quotes: [],
        sources: [],
        checked: null,
        quote_ids: [],
        faq: null,
      },
    ],
  };
}

test('group id must be kebab-case', () => {
  const doc = validDocument();
  doc.groups[0].id = 'Invalid_Group';
  doc.entries[0].group = 'Invalid_Group';

  assert.deepEqual(notFreeErrors(doc), [
    'group Invalid_Group: id must be kebab-case',
  ]);
});

test('duplicate group ids are rejected', () => {
  const doc = validDocument();
  doc.groups.push({
    id: 'valid-group',
    title: 'Another group',
    intro: 'Another introduction.',
  });

  assert.deepEqual(notFreeErrors(doc), [
    'group valid-group: duplicate id',
  ]);
});

test('entries cannot reference an unknown group', () => {
  const doc = validDocument();
  doc.entries.push({
    ...doc.entries[0],
    id: 'second-entry',
    group: 'missing-group',
  });

  assert.deepEqual(notFreeErrors(doc), [
    'entry second-entry: unknown group missing-group',
  ]);
});

test('every group must contain at least one entry', () => {
  const doc = validDocument();
  doc.groups.push({
    id: 'empty-group',
    title: 'Empty group',
    intro: 'This group has no entries.',
  });

  assert.deepEqual(notFreeErrors(doc), [
    'group empty-group: has no entry',
  ]);
});

test('unknown modalities are rejected', () => {
  const doc = validDocument();
  doc.entries[0].modalities = ['telepathy'];

  assert.deepEqual(notFreeErrors(doc), [
    'entry valid-entry: modalities must be known modalities',
  ]);
});

test('sources must use HTTPS', () => {
  const doc = validDocument();
  doc.entries[0].sources = [
    { label: 'Example source', url: 'http://example.com' },
  ];

  assert.deepEqual(notFreeErrors(doc), [
    'entry valid-entry: sources must be {label, https url}',
  ]);
});

test('a quote must include the day it was read', () => {
  const doc = validDocument();
  doc.entries[0].quotes = ['An example quoted sentence.'];
  doc.entries[0].sources = [
    { label: 'Example source', url: 'https://example.com' },
  ];

  assert.deepEqual(notFreeErrors(doc), [
    'entry valid-entry: a quote needs the day it was read',
  ]);
});

test('FAQ entries must end with a question mark', () => {
  const doc = validDocument();
  doc.entries[0].faq = 'Is this a valid question';

  assert.deepEqual(notFreeErrors(doc), [
    'entry valid-entry: faq is a question or null',
  ]);
});
