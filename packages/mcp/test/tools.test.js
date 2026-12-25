import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createClientsLoader, createLoader, createModelsLoader, normalizeClients, normalizeDataset } from '../src/data.js';
import {
  ToolError,
  datasetInfo,
  getProvider,
  openaiClientConfig,
  searchProviders,
  tristateLabel,
} from '../src/tools.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/providers.json', import.meta.url));
const CLIENTS = fileURLToPath(new URL('./fixtures/openai-clients.json', import.meta.url));
const data = await createLoader({ dataPath: FIXTURE })();
const clients = await createClientsLoader({ clientsPath: CLIENTS })();
const slugs = (r) => r.providers.map((p) => p.slug).sort();

test('loader strips env_key and keeps version/generated', () => {
  assert.equal(data.version, '9.9.9');
  assert.equal(data.generated, '2026-10-01');
  assert.ok(data.providers.every((p) => !('env_key' in p)));
});

test('local loader exposes only coarse source metadata', () => {
  assert.equal(data.source, 'local_override');
  assert.equal(clients.source, 'local_override');
});

test('loader caches: the second call returns the same object without fetching again', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, json: async () => ({ version: '1.0.0', generated: '2026-01-01', providers: [] }) };
  };
  const load = createLoader({ url: 'https://example.invalid/providers.json', fetchImpl });
  const a = await load();
  const b = await load();
  assert.equal(a, b);
  assert.equal(calls, 1);
  assert.equal(a.source, 'https://example.invalid/providers.json');
});

test('loader does not cache a failure', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({ providers: [] }) };
  };
  const load = createLoader({ url: 'https://example.invalid/p.json', fetchImpl });
  await assert.rejects(load(), /HTTP 503/);
  assert.deepEqual((await load()).providers, []);
});

// Bound every await in the remote loader, even when a transport ignores abort.
for (const [name, create, raw] of [
  ['providers', createLoader, { providers: [] }],
  ['clients', createClientsLoader, { clients: [] }],
  ['models', createModelsLoader, { models: [] }],
]) {
  for (const phase of ['fetch', 'json']) {
    test(`${name} loader times out during ${phase}, aborts and retries with a shared cache`, { timeout: 2000 }, async () => {
      let requests = 0;
      let signal;
      let finishOld;
      let finishRetry;
      const old = new Promise((resolve) => { finishOld = resolve; });
      const retry = new Promise((resolve) => { finishRetry = resolve; });
      const response = { ok: true, json: async () => raw };
      const load = create({
        timeoutMs: 25,
        fetchImpl: async (_url, options) => {
          requests++;
          if (requests === 1) {
            signal = options.signal;
            return phase === 'fetch' ? old : { ok: true, json: () => old };
          }
          return retry;
        },
      });
      const first = load();
      const concurrent = load();
      let watchdog;
      const results = await Promise.race([
        Promise.allSettled([first, concurrent]),
        new Promise((resolve) => { watchdog = setTimeout(() => resolve(null), 250); }),
      ]).finally(() => clearTimeout(watchdog));
      assert.notEqual(results, null, 'a stalled remote load must settle before the test watchdog');
      for (const result of results) {
        assert.equal(result.status, 'rejected');
        assert.equal(result.reason.name, 'TimeoutError');
      }
      assert.equal(signal.aborted, true);
      assert.equal(requests, 1);

      const next = load();
      // An obsolete result must not replace or clear the in-flight retry.
      finishOld(phase === 'fetch' ? response : raw);
      // Drain the obsolete response without yielding to the retry's timer phase.
      await new Promise((resolve) => process.nextTick(resolve));
      const shared = load();
      finishRetry(response);
      const [a, b] = await Promise.all([next, shared]);
      assert.deepEqual(a[name], []);
      assert.equal(a, b);
      assert.equal(await load(), a);
      assert.equal(requests, 2);
    });
  }
}

test('the remote deadline is shared by fetching headers and reading JSON', { timeout: 2000 }, async () => {
  const { setTimeout: delay } = await import('node:timers/promises');
  let signal;
  const load = createLoader({
    timeoutMs: 100,
    fetchImpl: async (_url, options) => {
      signal = options.signal;
      await delay(60);
      return { ok: true, json: async () => {
        await delay(60);
        return { providers: [] };
      } };
    },
  });
  await assert.rejects(load(), { name: 'TimeoutError' });
  assert.equal(signal.aborted, true);
});

test('concurrent successful remote loads share a result and clear their deadline', async () => {
  const { setTimeout: delay } = await import('node:timers/promises');
  let signal;
  let requests = 0;
  const load = createLoader({
    timeoutMs: 25,
    fetchImpl: async (_url, options) => {
      requests++;
      signal = options.signal;
      return { ok: true, json: async () => ({ providers: [] }) };
    },
  });
  const [a, b] = await Promise.all([load(), load()]);
  await delay(40);
  assert.equal(a, b);
  assert.equal(await load(), a);
  assert.equal(requests, 1);
  assert.equal(signal?.aborted, false);
});

test('normalizeDataset rejects a file without providers', () => {
  assert.throws(() => normalizeDataset({ version: '1' }, 'x.json'), /no "providers" array/);
});

test('normalizeDataset rejects providers without slug or name', () => {
  for (const provider of [{ name: 'Example' }, { slug: 'example' }, null]) {
    assert.throws(() => normalizeDataset({ providers: [provider] }, 'x.json'), /without slug\/name/);
  }
});

test('local and API datasets expose the same v1-safe conditional commercial value while preserving its reason', () => {
  const base = { slug: 'conditional', name: 'Conditional', commercial_ok_condition: 'Per-model licence.' };
  const local = normalizeDataset({ providers: [{ ...base, commercial_ok: 'conditional', env_key: 'SECRET_NAME' }] }, 'local');
  const api = normalizeDataset({ providers: [{ ...base, commercial_ok: null }] }, 'api');
  assert.deepEqual(local.providers, api.providers);
  assert.equal(local.providers[0].commercial_ok, null);
  assert.equal(local.providers[0].commercial_ok_condition, 'Per-model licence.');
  assert.equal('env_key' in local.providers[0], false);
});

test('normalizeClients rejects a file without clients or with an incomplete entry', () => {
  assert.throws(() => normalizeClients({ providers: [] }, 'c.json'), /no "clients" array/);
  assert.throws(() => normalizeClients({ clients: [{ slug: 'x', base_url: 'https://x' }] }, 'c.json'), /without slug\/base_url\/env_key/);
});

test('clients loader fetches openai-clients.json once', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ clients: [] }) };
  };
  const load = createClientsLoader({ fetchImpl });
  await load();
  await load();
  assert.deepEqual(urls, ['https://freellmapihub.com/api/v1/openai-clients.json']);
});

test('search without filters returns every provider in compact form', () => {
  const r = searchProviders(data, {});
  assert.equal(r.count, 4);
  for (const p of r.providers) {
    assert.deepEqual(Object.keys(p).sort(), [
      'category', 'docs_url', 'free_tier', 'last_verified', 'name', 'rate_limits', 'slug', 'verified',
    ]);
  }
  assert.match(r.disclaimer, /authoritative/);
  assert.match(r.disclaimer, /not confirmed/);
});

test('every search result carries docs_url and last_verified (null kept as null)', () => {
  const r = searchProviders(data, {});
  const delta = r.providers.find((p) => p.slug === 'delta-free');
  assert.equal(delta.last_verified, null);
  assert.equal(delta.verified, false);
  assert.ok(r.providers.every((p) => 'docs_url' in p && 'last_verified' in p));
});

test('query matches all words across name, notes and sampled models', () => {
  assert.deepEqual(slugs(searchProviders(data, { query: 'alpha-1-large' })), ['alpha-ai']);
  assert.deepEqual(slugs(searchProviders(data, { query: 'GAMMA embeddings' })), ['gamma-labs']);
  assert.equal(searchProviders(data, { query: 'gamma chat' }).count, 0);
});

test('modality and category filters', () => {
  assert.deepEqual(slugs(searchProviders(data, { modality: 'embeddings' })), ['beta-cloud', 'gamma-labs']);
  assert.deepEqual(slugs(searchProviders(data, { category: 'trial' })), ['beta-cloud']);
  assert.throws(() => searchProviders(data, { modality: 'video' }), (err) =>
    err instanceof ToolError && /text, vision, image, audio, embeddings, rerank, ocr/.test(err.message));
  assert.throws(() => searchProviders(data, { category: 'forever' }), (err) =>
    err instanceof ToolError && /ongoing, trial/.test(err.message));
});

test('no_card: null card_required is excluded and counted, never treated as false', () => {
  const r = searchProviders(data, { no_card: true });
  assert.deepEqual(slugs(r), ['alpha-ai', 'delta-free']);
  assert.equal(r.excluded_unconfirmed.no_card, 1); // gamma-labs: card_required null
  assert.match(r.excluded_note, /not confirmed/);
});

test('no_card: false selects only providers confirmed to require a card', () => {
  const r = searchProviders(data, { no_card: false });
  assert.deepEqual(slugs(r), ['beta-cloud']);
  assert.equal(r.excluded_unconfirmed.no_card, 1);
});

test('commercial_ok: false does not pick up unconfirmed (null) providers', () => {
  const r = searchProviders(data, { commercial_ok: false });
  assert.deepEqual(slugs(r), ['gamma-labs']);
  assert.equal(r.excluded_unconfirmed.commercial_ok, 2); // beta-cloud, delta-free
});

test('no_phone and openai_compatible filters combine with AND', () => {
  const r = searchProviders(data, { no_phone: true, openai_compatible: true });
  assert.deepEqual(slugs(r), ['alpha-ai']);
});

test('without exclusions there is no excluded_unconfirmed key', () => {
  assert.equal('excluded_unconfirmed' in searchProviders(data, { category: 'trial' }), false);
});

test('tristateLabel never renders null as no', () => {
  assert.equal(tristateLabel(true), 'yes');
  assert.equal(tristateLabel(false), 'no');
  assert.equal(tristateLabel(null), 'not confirmed');
  assert.equal(tristateLabel(undefined), 'not confirmed');
});

test('get_provider returns the full entry with spelled-out flags', () => {
  const r = getProvider(data, { slug: 'beta-cloud' });
  assert.equal(r.provider.free_tier, '$10 credit');
  assert.equal(r.provider.docs_url, 'https://beta.example/pricing');
  assert.equal(r.provider.last_verified, '2026-07-01');
  assert.equal(r.provider.phone_required, null);
  assert.equal(r.flags.phone_required, 'not confirmed');
  assert.equal(r.flags.card_required, 'yes');
  assert.equal(r.flags.openai_compatible, 'no');
  assert.deepEqual(r.unconfirmed_fields, ['phone_required', 'commercial_ok']);
  assert.match(r.disclaimer, /authoritative/);
});

test('get_provider: unknown slug is a clear error with suggestions', () => {
  assert.throws(() => getProvider(data, { slug: 'nope' }), (err) => err instanceof ToolError && /Unknown provider slug "nope"/.test(err.message));
  assert.throws(() => getProvider(data, { slug: 'alpha' }), /Did you mean: alpha-ai/);
});

test('openai_client_config takes base_url and env_key from openai-clients.json', () => {
  const r = openaiClientConfig(data, clients, { slug: 'alpha-ai' });
  assert.equal(r.available, true);
  // The fixture's clients file deliberately differs from providers.json, to prove which file is read.
  assert.equal(r.base_url, 'https://api.alpha.example/openai/v1');
  assert.equal(r.env_var, 'ALPHA_PUBLISHED_KEY');
  assert.equal(r.model, 'alpha-1-small');
  assert.match(r.python, /base_url="https:\/\/api\.alpha\.example\/openai\/v1"/);
  assert.match(r.python, /os\.environ\["ALPHA_PUBLISHED_KEY"\]/);
  assert.match(r.javascript, /process\.env\["ALPHA_PUBLISHED_KEY"\]/);
  assert.equal(r.docs_url, 'https://alpha.example/docs/limits');
  assert.equal(r.last_verified, '2026-09-30');
  assert.match(r.disclaimer, /authoritative/);
  assert.match(r.model_note, /sample/);
});

test('openai_client_config keeps nonchat and unconfirmed APIs usable without inventing chat requests', () => {
  for (const [modalities, is_text_llm] of [
    [['audio'], false], [['embeddings'], false], [['ocr', 'text'], false],
    [['text'], undefined], [['text'], null],
  ]) {
    const fixture = structuredClone(data);
    Object.assign(fixture.providers[0], { modalities, is_text_llm });
    const r = openaiClientConfig(fixture, clients, { slug: 'alpha-ai', model: 'explicit-model' });
    assert.equal(r.available, true);
    assert.equal(r.base_url, clients.clients[0].base_url);
    assert.equal(r.env_var, clients.clients[0].env_key);
    assert.equal(r.docs_url, clients.clients[0].docs_url);
    assert.equal('python' in r, false);
    assert.equal('javascript' in r, false);
    assert.equal('model' in r, false);
    assert.match(r.snippet_note, /Follow docs_url/);
  }
});

test('openai_client_config does not turn a mixed-modality first sample into a chat model', () => {
  const fixture = structuredClone(data);
  fixture.providers[0].modalities = ['text', 'image', 'audio', 'embeddings'];
  const mixedClients = structuredClone(clients);
  mixedClients.clients[0].models_free = ['embedding-model', 'chat-model'];
  const r = openaiClientConfig(fixture, mixedClients, { slug: 'alpha-ai' });
  assert.equal('python' in r, false);
  assert.equal('javascript' in r, false);
  assert.match(r.snippet_note, /mixed\/unknown/);
  const explicit = openaiClientConfig(fixture, mixedClients, { slug: 'alpha-ai', model: 'stable-diffusion-xl-base-v10' });
  assert.equal('python' in explicit, false);
  assert.equal('javascript' in explicit, false);
  delete fixture.providers[0].modalities;
  assert.equal('python' in openaiClientConfig(fixture, mixedClients, { slug: 'alpha-ai' }), false);
});

test('openai_client_config honours an explicit model and flags an unsampled one', () => {
  const r = openaiClientConfig(data, clients, { slug: 'alpha-ai', model: 'alpha-2' });
  assert.equal(r.model, 'alpha-2');
  assert.match(r.javascript, /model: "alpha-2"/);
  assert.match(r.model_note, /not in the sampled free models/);
});

test('openai_client_config refuses a non-compatible provider and says why', () => {
  const r = openaiClientConfig(data, clients, { slug: 'beta-cloud' });
  assert.equal(r.available, false);
  assert.match(r.reason, /not OpenAI-compatible \(openai_compatible: false\)/);
  assert.match(r.reason, /no OpenAI-compatible base URL/);
  assert.equal(r.docs_url, 'https://beta.example/pricing');
  assert.equal(r.last_verified, '2026-07-01');
  assert.equal('python' in r, false);
  assert.equal('env_var' in r, false);
});

test('openai_client_config: null compatibility is reported as unconfirmed, not as "not compatible"', () => {
  const r = openaiClientConfig(data, clients, { slug: 'gamma-labs' });
  assert.equal(r.available, false);
  assert.match(r.reason, /not confirmed \(openai_compatible: null\)/);
  assert.doesNotMatch(r.reason, /is not OpenAI-compatible/);
});

test('openai_client_config refuses an unverified provider even with a base URL', () => {
  const r = openaiClientConfig(data, clients, { slug: 'delta-free' });
  assert.equal(r.available, false);
  assert.match(r.reason, /not verified/);
  assert.equal(r.last_verified, null);
});

test('openai_client_config: an eligible provider missing from the clients file is explained as a build mismatch', () => {
  const empty = { version: '9.9.8', generated: '2026-09-01', clients: [] };
  const r = openaiClientConfig(data, empty, { slug: 'alpha-ai' });
  assert.equal(r.available, false);
  assert.match(r.reason, /not listed in openai-clients\.json/);
  assert.match(r.reason, /different builds/);
  assert.equal(r.docs_url, 'https://alpha.example/docs/limits');
});

test('openai_client_config: unknown slug is an error', () => {
  assert.throws(() => openaiClientConfig(data, clients, { slug: 'zzz' }), ToolError);
});

test('dataset_info: version, counts and freshness', () => {
  const r = datasetInfo(data);
  assert.equal(r.version, '9.9.9');
  assert.equal(r.generated, '2026-10-01');
  assert.equal(r.source, 'local_override');
  assert.deepEqual(
    { providers: r.counts.providers, ongoing: r.counts.ongoing, trial: r.counts.trial, verified: r.counts.verified, unverified: r.counts.unverified, openai_client_ready: r.counts.openai_client_ready },
    { providers: 4, ongoing: 3, trial: 1, verified: 3, unverified: 1, openai_client_ready: 1 },
  );
  assert.deepEqual(r.counts.unconfirmed, { phone_required: 1, card_required: 1, commercial_ok: 2, openai_compatible: 1 });
  assert.equal(r.freshness.oldest_last_verified, '2026-07-01');
  assert.equal(r.freshness.median_last_verified, '2026-08-15');
  assert.equal(r.freshness.newest_last_verified, '2026-09-30');
  assert.equal(r.freshness.never_verified, 1);
  assert.deepEqual(r.freshness.oldest_providers, [
    { slug: 'beta-cloud', last_verified: '2026-07-01', docs_url: 'https://beta.example/pricing' },
  ]);
});

test('remote loader rejects a body larger than the byte limit', async () => {
  const { MAX_REMOTE_BYTES } = await import('../src/data.js');
  const declared = createLoader({
    url: 'https://example.invalid/big.json',
    fetchImpl: async () => new Response('{"providers":[]}', { headers: { 'content-length': String(MAX_REMOTE_BYTES + 1) } }),
  });
  await assert.rejects(declared(), /byte limit/);

  const chunk = new Uint8Array(1024 * 1024).fill(32);
  const streamed = createLoader({
    url: 'https://example.invalid/stream.json',
    fetchImpl: async () => new Response(new ReadableStream({
      pull(controller) { controller.enqueue(chunk); },
    })),
  });
  await assert.rejects(streamed(), /byte limit/);
});

test('remote loader still parses a normal streamed Response', async () => {
  const load = createLoader({
    url: 'https://example.invalid/ok.json',
    fetchImpl: async () => new Response(JSON.stringify({ providers: [] })),
  });
  assert.deepEqual((await load()).providers, []);
});
