
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CATEGORIES,
  MODALITIES,
  UNCONFIRMED_REASONS,
} from '../packages/mcp/src/tools.js';

import { DERIVED_STATUSES } from './lib/field-checks.mjs';

const schema = JSON.parse(
  readFileSync(new URL('../data/schema.json', import.meta.url), 'utf8'),
);

const providerProperties = schema.$defs.provider.properties;

test('MCP MODALITIES match the schema modality enum', () => {
  assert.deepEqual(
    MODALITIES,
    providerProperties.modalities.items.enum,
    'MODALITIES must match data/schema.json modalities.items.enum',
  );
});

test('MCP CATEGORIES match the schema category enum', () => {
  assert.deepEqual(
    CATEGORIES,
    providerProperties.category.enum,
    'CATEGORIES must match data/schema.json category.enum',
  );
});

test('MCP UNCONFIRMED_REASONS match DERIVED_STATUSES', () => {
  assert.deepEqual(
    [...UNCONFIRMED_REASONS].sort(),
    [...DERIVED_STATUSES].sort(),
    'MCP UNCONFIRMED_REASONS differs from DERIVED_STATUSES',
  );
});
