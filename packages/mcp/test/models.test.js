// Offline fixture tests for search_models and the models.json loader.
// One row per (model, provider); null stays "not confirmed"; rows are bounded.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createModelsLoader, normalizeModels } from '../src/data.js';
import { MODEL_ROWS_DEFAULT, MODEL_ROWS_MAX, ToolError, searchModels } from '../src/tools.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/models.json', import.meta.url));
const models = await createModelsLoader({ modelsPath: FIXTURE })();

test('models loader keeps version, caveat and the recorded row fields', () => {
  assert.equal(models.version, '9.9.9');
  assert.equal(models.generated, '2026-10-01');
  assert.equal(models.source, 'local_override');
  assert.equal(models.count, 3);
  assert.equal(models.pairs, 5);
  assert.match(models.caveat, /sample/);
  assert.equal(models.models[0].provider_count, 2);
  assert.deepEqual(models.models[0].providers[0].data_policy, {
    trains_on_prompts: false,
    retention: 'Inference: none by default',
    source: 'https://console.groq.com/docs/your-data',
    checked: '2026-11-27',
  });
  assert.equal(models.models[0].providers[1].data_policy, null);
  assert.deepEqual(models.models[0].providers[0].free_limits, {
    requests_per_minute: 30,
    requests_per_day: 1000,
    tokens_per_minute: 12000,
    tokens_per_day: 200000,
    scope: 'free plan',
    source: 'https://console.groq.com/docs/rate-limits',
    checked: '2026-11-27',
  });
  assert.deepEqual(models.models[0].providers[1].provenance, {
    source: 'https://regolo.ai/pricing/',
    source_kind: 'docs_url',
    checked: '2026-11-27',
  });
});

test('normalizeModels drops unknown fields and never turns an unknown tri-state into false', () => {
  const normalized = normalizeModels(
    {
      version: '1.0.0',
      models: [
        {
          key: 'k',
          name: 'K',
          provider_count: 9,
          providers: [
            {
              slug: 's',
              name: 'S',
              model_id: 'm',
              verified: 'yes',
              commercial_ok: 'conditional',
              commercial_ok_condition: 'Non-commercial only.',
              data_policy: {
                trains_on_prompts: 'yes',
                retention: '30 days',
                source: 42,
                checked: '2026-1-2',
                quote: 'Not part of models.json',
                plan_named: true,
                added_later_in_v1: 'ignored',
              },
              limits_scope: 'soon',
              free_limits: { requests_per_day: 0, tokens_per_minute: 6000, tokens_per_day: 10, unknown_unit: 4, source: 'https://s.example/limits', checked: '2026-01-02' },
              provenance: { source_kind: 'blog' },
              added_later_in_v1: 'ignored',
            },
            {
              slug: 's2',
              name: 'S2',
              model_id: 'm2',
            },
          ],
          added_later_in_v1: 'ignored',
        },
      ],
    },
    'inline',
  );
  const row = normalized.models[0].providers[0];
  assert.equal(normalized.models[0].provider_count, 2);
  assert.equal(row.verified, false);
  assert.equal(row.commercial_ok, null);
  assert.equal(row.commercial_ok_condition, 'Non-commercial only.');
  assert.deepEqual(row.data_policy, { trains_on_prompts: null, retention: '30 days', source: null, checked: null });
  assert.equal('quote' in row.data_policy, false);
  assert.equal('plan_named' in row.data_policy, false);
  assert.equal(normalized.models[0].providers[1].data_policy, null);
  assert.equal(row.limits_scope, null);
  assert.deepEqual(row.free_limits, { tokens_per_minute: 6000, tokens_per_day: 10, scope: null, source: 'https://s.example/limits', checked: '2026-01-02' });
  assert.deepEqual(row.provenance, { source: null, source_kind: null, checked: null });
  assert.equal('added_later_in_v1' in row, false);
  assert.equal('added_later_in_v1' in normalized.models[0], false);
});

test('search_models returns recorded data_policy rows and keeps null as not recorded', () => {
  const groq = searchModels(models, { provider: 'groq' }).rows;
  assert.deepEqual(groq[0].provider.data_policy, {
    trains_on_prompts: false,
    retention: 'Inference: none by default',
    source: 'https://console.groq.com/docs/your-data',
    checked: '2026-11-27',
  });
  assert.equal(groq[1].provider.data_policy, null);
  assert.equal(searchModels(models, { provider: 'regolo' }).rows[0].provider.data_policy, null);
});

test('normalizeModels rejects a file without models or with an incomplete entry', () => {
  assert.throws(() => normalizeModels({ version: '1' }, 'x.json'), /no "models" array/);
  assert.throws(() => normalizeModels({ models: [{ key: 'k', name: 'K' }] }, 'x.json'), /without key\/name\/providers/);
  assert.throws(
    () => normalizeModels({ models: [{ key: 'k', name: 'K', providers: [{ slug: 's' }] }] }, 'x.json'),
    /without slug\/name\/model_id/,
  );
});

test('search_models returns one row per model and provider, with the dataset envelope', () => {
  const r = searchModels(models, {});
  assert.equal(r.count, 5);
  assert.equal(r.total_rows, 5);
  assert.equal(r.truncated, false);
  assert.equal('truncation_note' in r, false);
  assert.deepEqual(r.dataset, { version: '9.9.9', generated: '2026-10-01', count: 3, pairs: 5 });
  assert.match(r.note, /sample/);
  assert.match(r.disclaimer, /not confirmed/);
});

test('query matches all words across the model and the provider row', () => {
  assert.equal(searchModels(models, { query: 'gpt-oss-120b' }).total_rows, 2);
  assert.equal(searchModels(models, { query: 'gpt oss' }).total_rows, 2);
  assert.equal(searchModels(models, { query: 'openai/gpt-oss-120b' }).total_rows, 1);
  assert.equal(searchModels(models, { query: 'alpha qwen' }).total_rows, 1);
  assert.equal(searchModels(models, { query: 'does-not-exist' }).count, 0);
});

test('provider keeps only that provider rows, case-insensitively', () => {
  const groq = searchModels(models, { provider: 'GROQ' });
  assert.equal(groq.total_rows, 2);
  assert.ok(groq.rows.every((row) => row.provider.slug === 'groq'));
  assert.deepEqual([...new Set(groq.rows.map((row) => row.model.key))].sort(), ['gpt-oss-120b', 'qwen3.8-27b']);
  assert.equal(searchModels(models, { provider: 'alpha-ai' }).rows[0].provider.model_id, 'alpha/qwen3.8-27b');
});

test('a provider with no row is an error that allows a wrong slug or no sampled rows; a known one with no match is not', () => {
  for (const provider of ['grok', 'huggingface']) {
    assert.throws(
      () => searchModels(models, { provider }),
      (err) => err instanceof ToolError &&
        err.message.includes(`No provider "${provider}" appears in the free-model samples (models.json).`) &&
        /Either the slug is wrong, or the provider has no free-model sample rows/.test(err.message),
    );
  }
  assert.throws(() => searchModels(models, { provider: 'gro' }), /Did you mean: groq/);
  assert.throws(() => searchModels(models, { provider: '' }), /non-empty provider slug/);
  assert.equal(searchModels(models, { provider: 'image-lab', category: 'ongoing' }).total_rows, 0);
});

test('category matches only recorded values, never a null category', () => {
  const ongoing = searchModels(models, { category: 'ongoing' });
  assert.equal(ongoing.total_rows, 3);
  assert.ok(ongoing.rows.every((row) => row.provider.category === 'ongoing'));
  assert.deepEqual(searchModels(models, { category: 'trial' }).rows.map((row) => row.provider.slug), ['regolo']);
  assert.throws(() => searchModels(models, { category: 'forever' }), /ongoing, trial/);
});

test('limit bounds the rows and says how many were left out', () => {
  const r = searchModels(models, { limit: 2 });
  assert.equal(r.count, 2);
  assert.equal(r.total_rows, 5);
  assert.equal(r.truncated, true);
  assert.equal(r.rows.length, 2);
  assert.match(r.truncation_note, /first 2 of 5 rows/);
  assert.equal(searchModels(models, { limit: MODEL_ROWS_MAX }).count, 5);
  assert.ok(MODEL_ROWS_DEFAULT >= 5);
  for (const limit of [0, 1.5, MODEL_ROWS_MAX + 1, '5', null]) {
    assert.throws(() => searchModels(models, { limit }), /limit must be an integer from 1 to 200/);
  }
});

test('null flags stay null, and model metadata keeps the full provider count', () => {
  const row = searchModels(models, { provider: 'image-lab' }).rows[0];
  assert.equal(row.provider.card_required, null);
  assert.equal(row.provider.commercial_ok, null);
  assert.equal(row.provider.openai_compatible, null);
  assert.equal(row.provider.verified, false);
  assert.deepEqual(row.model, {
    key: 'flux-image',
    name: 'flux-image',
    page: 'https://freellmapihub.com/models/flux-image/',
    indexable: false,
    provider_count: 1,
  });
});
