// opencode-schema-check.mjs — does OpenCode still accept the opencode.json we generate?
//
// The monthly routine (scripts/monthly-checks.mjs) runs it through scripts/check-opencode-schema.mjs: it builds opencode.json in
// memory with scripts/lib/opencode-config.mjs, fetches OpenCode's published JSON Schema and validates the one against the other with
// the Ajv the repository already uses. OpenCode's config format has changed once already; this is what notices the next change.
//
// The schema's URL: https://opencode.ai/docs/config/ (read 2026-12-11) gives `"$schema": "https://opencode.ai/config.json"` in its
// opencode.json examples and links that URL as the schema; it is OPENCODE_SCHEMA in opencode-config.mjs. On that day it answered a
// draft 2020-12 JSON Schema whose `$id` is the same URL.
//
// External references: that schema has `$ref`s to another host (on 2026-12-11, three to https://models.dev/model-schema.json, none of
// them under `providers`). The maintainer decided (issue #1379) not to fetch them: before compiling, every `$ref` that resolves outside
// the schema's own origin is replaced with an open schema, and the report says how many were opened, so a change there is visible.
//
// The network is injected, so the tests never need a connection. The report carries our own URLs, the schema's `$id`, instance paths
// and Ajv's messages about them, never page text.
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { discardBody, readBoundedText } from './bounded-read.mjs';
import { fetchPublicUrl } from './public-fetch.mjs';
import { createRobotsGate, isRobotsBlocked, PERSON_ONLY, STRICT } from './robots-gate.mjs';
import { OPENCODE_SCHEMA } from './opencode-config.mjs';

export const USER_AGENT = 'free-llm-api-hub-opencode-schema-check/1.0 (+https://github.com/pacocartones/free-llm-api-hub)';
export const TIMEOUT_MS = 15000;
export const MAX_SCHEMA_BYTES = 2 * 1024 * 1024;
export const MAX_REPORTED_ERRORS = 20;
export const UNFETCHED = 'could not fetch';
export const MISMATCH = 'mismatch';
export const OK = 'ok';

/**
 * A copy of `schema` in which every `$ref` that resolves to another origin than the schema's own (its `$id`, else `base`) is removed,
 * so that subschema is open (`{}` when the `$ref` stood alone). Same-document (`#/$defs/…`) and same-origin references are kept.
 * Pure: the input is not changed. Returns { schema, opened, hosts }.
 */
export function openExternalRefs(schema, base = OPENCODE_SCHEMA) {
  const root = typeof schema?.$id === 'string' ? new URL(schema.$id, base).href : base;
  const origin = new URL(root).origin;
  const hosts = new Set();
  let opened = 0;
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    let rest = node;
    if (typeof node.$ref === 'string') {
      let target = null;
      try { target = new URL(node.$ref, root); } catch { /* left as is: Ajv reports it when it compiles */ }
      if (target && target.origin !== origin) {
        rest = Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$ref'));
        opened++;
        hosts.add(target.host);
      }
    }
    return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, walk(v)]));
  };
  return { schema: walk(schema), opened, hosts: [...hosts].sort() };
}

const errorText = (error) => (error?.name === 'AbortError' || error?.name === 'TimeoutError' ? 'timeout' : String(error?.message || error || 'fetch error'));

/** One Ajv error as `<instance path>: <message>`, with the offending property when Ajv names one. */
const errorLine = (e) => {
  const extra = e.params?.additionalProperty ?? e.params?.missingProperty;
  const message = e.message || e.keyword;
  return `${e.instancePath || '/'}: ${message}${extra !== undefined && !String(message).includes(`'${extra}'`) ? ` (${extra})` : ''}`;
};

/**
 * Fetches the schema at `url` through the robots.txt gate (scripts/lib/robots-gate.mjs) under USER_AGENT and validates `config`.
 * Resolves to one of:
 *   { status: 'ok', url, id, opened, hosts }
 *   { status: 'mismatch', url, id, opened, hosts, errors: [...] }   the schema rejects the config, or does not compile
 *   { status: 'person_only', url, detail }                          robots.txt does not let this check request the schema
 *   { status: 'could not fetch', url, error }                       no answer, a non-2xx status, robots.txt unread, not JSON
 */
export async function checkOpencodeSchema({ config, url = OPENCODE_SCHEMA, mode = STRICT, fetchImpl = fetchPublicUrl, timeoutMs = TIMEOUT_MS } = {}) {
  const robots = createRobotsGate({ userAgent: USER_AGENT, mode, fetchImpl, timeoutMs });
  let text;
  try {
    const res = await robots.fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/schema+json,application/json;q=0.9,*/*;q=0.1' },
      timeoutMs,
      maxBytes: MAX_SCHEMA_BYTES,
    });
    if (!res.ok) {
      discardBody(res);
      return { status: UNFETCHED, url, error: `HTTP ${res.status || 0}` };
    }
    text = await readBoundedText(res, MAX_SCHEMA_BYTES, { requireBody: true });
  } catch (error) {
    if (isRobotsBlocked(error)) return { status: PERSON_ONLY, url, detail: error.detail };
    return { status: UNFETCHED, url, error: error?.status ? `HTTP ${error.status}: ${errorText(error)}` : errorText(error) };
  }
  let schema;
  try { schema = JSON.parse(text); } catch { return { status: UNFETCHED, url, error: 'the answer is not JSON' }; }
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return { status: UNFETCHED, url, error: 'the answer is not a JSON Schema object' };
  const id = typeof schema.$id === 'string' ? schema.$id : url;
  const { schema: open, opened, hosts } = openExternalRefs(schema, url);
  // strict: false because the schema is OpenCode's, not ours: a keyword Ajv's strict mode does not know must not fail the month.
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: true, logger: false });
  addFormats(ajv);
  let validate;
  try { validate = ajv.compile(open); } catch (error) {
    return { status: MISMATCH, url, id, opened, hosts, errors: [`the schema does not compile: ${String(error?.message || error).slice(0, 300)}`] };
  }
  if (validate(config)) return { status: OK, url, id, opened, hosts };
  const errors = [...new Set(validate.errors.map(errorLine))];
  return { status: MISMATCH, url, id, opened, hosts, errors };
}

/** What fails the month: a mismatch or a schema that could not be fetched. A schema robots.txt keeps from this check does not. */
export const isFailure = (result) => result.status !== OK && result.status !== PERSON_ONLY;

/** The line monthly-checks.mjs shows next to the result in the routine issue's table. */
export const noteLine = (result) => (Number.isInteger(result.opened)
  ? `Note: ${result.opened} external $ref opened${result.hosts?.length ? ` (${result.hosts.join(', ')})` : ''}`
  : '');

export function formatReport(result, { providers } = {}) {
  const what = `opencode.json${Number.isInteger(providers) ? ` (${providers} providers)` : ''}`;
  const lines = [];
  if (result.status === OK) lines.push(`✓ ${what} is valid against ${result.id}.`);
  else if (result.status === PERSON_ONLY) lines.push(`– ${result.url} not checked: ${PERSON_ONLY} (${result.detail}). A person checks it.`);
  else if (result.status === UNFETCHED) lines.push(`✗ ${UNFETCHED} ${result.url}: ${result.error}`);
  else {
    const shown = result.errors.slice(0, MAX_REPORTED_ERRORS);
    lines.push(`✗ ${what} does not match ${result.id} (${result.errors.length} error${result.errors.length === 1 ? '' : 's'}):`, ...shown.map((e) => `  ${e}`));
    if (result.errors.length > shown.length) lines.push(`  … ${result.errors.length - shown.length} more`);
  }
  const note = noteLine(result);
  if (note) lines.push(note);
  return lines.join('\n');
}
