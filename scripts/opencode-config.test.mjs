import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientConfigProviders } from './lib/client-config.mjs';
import {
  opencodeConfig, opencodeMeta, opencodeFiles, OPENCODE_SCHEMA, OPENCODE_PACKAGE, OPENCODE_FORMAT_READ, OPENCODE_URL_PLACEHOLDERS,
} from './lib/opencode-config.mjs';

const ccBase = { verified: true, last_verified: '2026-10-01', openai_compatible: true, is_text_llm: true, docs_url: 'https://example.com/docs' };
const fixture = [
  { ...ccBase, slug: 'alpha', name: 'Alpha', openai_base_url: 'https://api.alpha.test/v1', env_key: 'ALPHA_API_KEY', models_free: ['a-small', 'org/a-large:free'] },
  { ...ccBase, slug: 'beta', name: 'Beta', openai_base_url: 'https://api.beta.test/v1', env_key: 'BETA_API_KEY', models_free: null },
  { ...ccBase, slug: 'gamma', name: 'Gamma', openai_base_url: 'https://api.gamma.test/accounts/{account_id}/v1', env_key: 'GAMMA_TOKEN', models_free: [] },
  { ...ccBase, slug: 'unverified', name: 'Unverified', verified: false, last_verified: null, openai_base_url: 'https://u.test/v1', env_key: 'U_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'not-openai', name: 'Not OpenAI', openai_compatible: false, openai_base_url: null, env_key: 'N_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'unknown-compat', name: 'Unknown', openai_compatible: null, openai_base_url: 'https://x.test/v1', env_key: 'X_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'no-base', name: 'No base', openai_base_url: null, env_key: 'NB_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'no-env', name: 'No env', openai_base_url: 'https://ne.test/v1', models_free: ['m'] },
  { ...ccBase, slug: 'embeddings', name: 'Embeddings', is_text_llm: false, openai_base_url: 'https://e.test/v1', env_key: 'E_KEY', models_free: ['m'] },
  { ...ccBase, slug: 'unstated', name: 'Unstated', is_text_llm: undefined, openai_base_url: 'https://s.test/v1', env_key: 'S_KEY', models_free: ['m'] },
];
const input = { version: '9.8.7', generated: '2026-01-02', providers: fixture };

// The fields OpenCode's schema (https://opencode.ai/config.json) accepts at each level we write.
const TOP = new Set(['$schema', 'providers']);
const PROVIDER = new Set(['canonical', 'name', 'env', 'package', 'compatibility', 'settings', 'headers', 'body', 'models']);
const MODEL = new Set(['modelID', 'type', 'family', 'name', 'releaseDate', 'compatibility', 'package', 'settings', 'headers', 'body', 'capabilities', 'variants', 'cost', 'disabled', 'limit']);

test('opencode.json is valid JSON with only fields OpenCode accepts', () => {
  const { config } = opencodeFiles(input);
  assert.ok(config.endsWith('}\n'));
  const parsed = JSON.parse(config);
  assert.equal(parsed.$schema, OPENCODE_SCHEMA);
  for (const k of Object.keys(parsed)) assert.ok(TOP.has(k), `top-level ${k}`);
  for (const [id, p] of Object.entries(parsed.providers)) {
    for (const k of Object.keys(p)) assert.ok(PROVIDER.has(k), `${id}.${k}`);
    for (const [m, model] of Object.entries(p.models)) for (const k of Object.keys(model)) assert.ok(MODEL.has(k), `${id}.models.${m}.${k}`);
  }
});

test('opencode.json includes only the eligible providers, as fllmh-<slug> custom OpenAI-compatible entries', () => {
  const { providers } = opencodeConfig(input);
  assert.deepEqual(Object.keys(providers), ['fllmh-alpha', 'fllmh-beta', 'fllmh-gamma']);
  assert.deepEqual(providers['fllmh-alpha'], {
    name: 'Alpha (free tier)',
    env: ['ALPHA_API_KEY'],
    package: OPENCODE_PACKAGE,
    settings: { baseURL: 'https://api.alpha.test/v1', apiKey: '{env:ALPHA_API_KEY}' },
    models: { 'a-small': { name: 'a-small' }, 'org/a-large:free': { name: 'org/a-large:free' } },
  });
  assert.deepEqual(providers['fllmh-beta'].models, {});
  for (const p of Object.values(providers)) assert.match(p.name, /\(free tier\)$/);
});

test('opencode.json references keys only as {env:<env_key>} and never carries a key value', () => {
  const withSecret = fixture.map((p) => ({ ...p, api_key: 'sk-live-should-never-appear' }));
  const { config, meta } = opencodeFiles({ ...input, providers: withSecret });
  assert.ok(!config.includes('sk-live') && !meta.includes('sk-live'));
  for (const p of Object.values(JSON.parse(config).providers)) {
    assert.match(p.settings.apiKey, /^\{env:[A-Z][A-Z0-9_]*\}$/);
    assert.equal(p.settings.apiKey, `{env:${p.env[0]}}`);
  }
});

test('opencode output is byte-stable and keeps dataset order', () => {
  assert.equal(opencodeFiles(input).config, opencodeFiles(structuredClone(input)).config);
  assert.equal(opencodeFiles(input).meta, opencodeFiles(structuredClone(input)).meta);
  const reversed = { ...input, providers: [...fixture].reverse() };
  assert.deepEqual(Object.keys(opencodeConfig(reversed).providers), ['fllmh-gamma', 'fllmh-beta', 'fllmh-alpha']);
});

test('opencode.meta.json carries version, docs_url and the format source', () => {
  const meta = JSON.parse(opencodeFiles(input).meta);
  assert.equal(meta.version, '9.8.7');
  assert.equal(meta.generated, '2026-01-02');
  assert.equal(meta.format.read, OPENCODE_FORMAT_READ);
  assert.equal(meta.count, 3);
  assert.deepEqual(meta.providers['fllmh-alpha'], { slug: 'alpha', docs_url: 'https://example.com/docs', last_verified: '2026-10-01', models_sampled: true, base_url_has_placeholder: false });
  assert.equal(meta.providers['fllmh-gamma'].base_url_has_placeholder, true);
  assert.deepEqual(Object.keys(meta.providers), Object.keys(opencodeConfig(input).providers));
});

test('the real dataset yields one OpenCode provider per eligible text-LLM provider', () => {
  const data = JSON.parse(readFileSync(new URL('../data/providers.json', import.meta.url), 'utf8'));
  const eligible = clientConfigProviders(data.providers).filter((p) => p.is_text_llm === true);
  assert.ok(eligible.length > 0);
  const { providers } = opencodeConfig(data);
  assert.deepEqual(Object.keys(providers), eligible.map((p) => `fllmh-${p.slug}`));
});

test('the Cloudflare {account_id} becomes {env:CLOUDFLARE_ACCOUNT_ID} in opencode.json only', () => {
  const cf = { ...ccBase, slug: 'cloudflare-workers-ai', name: 'Cloudflare', openai_base_url: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1', env_key: 'CLOUDFLARE_API_TOKEN', models_free: [] };
  const providers = [...fixture, cf];
  const out = opencodeConfig({ providers }).providers;
  assert.equal(out['fllmh-cloudflare-workers-ai'].settings.baseURL, 'https://api.cloudflare.com/client/v4/accounts/{env:CLOUDFLARE_ACCOUNT_ID}/ai/v1');
  // Another provider's placeholder is not guessed, and the input is not changed.
  assert.equal(out['fllmh-gamma'].settings.baseURL, 'https://api.gamma.test/accounts/{account_id}/v1');
  assert.equal(cf.openai_base_url, 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1');
  assert.deepEqual(Object.keys(OPENCODE_URL_PLACEHOLDERS), ['cloudflare-workers-ai']);
  // The real dataset: the only placeholders left in opencode.json are ones OpenCode substitutes.
  const data = JSON.parse(readFileSync(new URL('../data/providers.json', import.meta.url), 'utf8'));
  const real = opencodeConfig(data).providers;
  assert.match(real['fllmh-cloudflare-workers-ai'].settings.baseURL, /\/accounts\/\{env:CLOUDFLARE_ACCOUNT_ID\}\/ai\/v1$/);
  for (const [id, p] of Object.entries(real)) assert.doesNotMatch(p.settings.baseURL.replace(/\{(?:env|file):[^}]+\}/g, ''), /[{}]/, id);
});

test('base_url_has_placeholder looks at the published base URL and ignores {env:…} and {file:…}', () => {
  const cf = { ...ccBase, slug: 'cloudflare-workers-ai', name: 'Cloudflare', openai_base_url: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1', env_key: 'CLOUDFLARE_API_TOKEN', models_free: [] };
  const delta = { ...ccBase, slug: 'delta', name: 'Delta', openai_base_url: 'https://{file:~/.delta-host}/v1/{env:DELTA_REGION}', env_key: 'DELTA_KEY', models_free: [] };
  const epsilon = { ...ccBase, slug: 'epsilon', name: 'Epsilon', openai_base_url: 'https://{env:EPS_HOST}/v1/{project}', env_key: 'EPS_KEY', models_free: [] };
  const meta = opencodeMeta({ ...input, providers: [...fixture, cf, delta, epsilon] }).providers;
  assert.equal(meta['fllmh-cloudflare-workers-ai'].base_url_has_placeholder, false);
  assert.equal(meta['fllmh-delta'].base_url_has_placeholder, false);
  // A placeholder OpenCode does not substitute keeps the flag, also next to an {env:…}.
  assert.equal(meta['fllmh-gamma'].base_url_has_placeholder, true);
  assert.equal(meta['fllmh-epsilon'].base_url_has_placeholder, true);
  assert.equal(meta['fllmh-alpha'].base_url_has_placeholder, false);
  // The real dataset: the flag matches what opencode.json publishes, and Cloudflare is false.
  const data = JSON.parse(readFileSync(new URL('../data/providers.json', import.meta.url), 'utf8'));
  const real = opencodeMeta(data).providers;
  const published = opencodeConfig(data).providers;
  assert.equal(real['fllmh-cloudflare-workers-ai'].base_url_has_placeholder, false);
  for (const [id, p] of Object.entries(published)) {
    const left = /[{}]/.test(p.settings.baseURL.replace(/\{(?:env|file):[^{}]+\}/g, ''));
    assert.equal(real[id].base_url_has_placeholder, left, id);
  }
});
