// repo-docs-outputs.mjs — the committed public files that are generated from the data: the AUTOGEN regions of README.md
// (headline, tagline, not-free, coverage, collections and the best table, with the inline figures checked by
// figureErrors), docs/schema.md, the examples of docs/api.md, the flag gaps of docs/comparison-dimensions.md, the version
// of CITATION.cff, the root badge-verified.json, collections/*.md with collections/README.md, and the tables of
// docs/credit-programs.md.
//
// No page markup and no git: every file is a function of the data (lib/dataset-inputs.mjs coreInputs) and of the file's
// own hand-written text around its generated regions. `node scripts/repo-docs.mjs` writes them without building the
// site, and build.mjs writes them with the same call (writeRepoDocs), so the two cannot differ.

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { shortenProse } from './short-text.mjs';
import { esc } from './escape.mjs';
import { humanDate } from './dates.mjs';
import { TAGLINE } from './brand.mjs';
import { notFreeReadmeMd } from './not-free-data.mjs';
import { injectInlineFigures, figureErrors } from './figures.mjs';
import { readmeHeadline, withReadmeHeadline } from './readme-headline.mjs';
import { apiExamplesMarkdown } from './api-examples.mjs';
import { COLLECTIONS, quickstartExample } from './collection-copy.mjs';
import { schemaDocs } from '../schema-docs.mjs';

// ---------- markdown helpers ----------
function flags(p) {
  const parts = [];
  if (p.card_required === false) parts.push('💳 no card');
  if (p.card_required === true) parts.push('💳 card required');
  if (p.phone_required === false) parts.push('📵 no phone');
  if (p.phone_required === true) parts.push('📱 phone');
  if (p.commercial_ok === true) parts.push('🏢 commercial OK');
  if (p.commercial_ok === 'conditional') parts.push('🏢 commercial OK (conditional)');
  if (p.commercial_ok === false) parts.push('🔬 eval only');
  if (p.openai_compatible === true) parts.push('🔌 OpenAI-compat');
  return parts.length ? `<br><sub>${parts.join(' · ')}</sub>` : '';
}

// docs_url becomes a link only when it is an https URL. The validator enforces
// this for every entry; the guard keeps an unexpected value (an empty string,
// another scheme) from ever turning into a self-link or a script URL.
const docsHref = (u) => (typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u) ? u : '');

function nameCell(p) {
  const label = `**${esc(p.name)}**`;
  const linked = docsHref(p.docs_url) ? `**[${esc(p.name)}](${docsHref(p.docs_url)})**` : label;
  return `${linked}${flags(p)}`;
}

function verifiedCell(p) {
  return p.verified ? `✅ ${humanDate(p.last_verified) || p.last_verified}` : '⚠️ unverified';
}

// The single README table: the top 10 by the FLLMAPIHUB score, in rank order. The score and
// how many of its six inputs are confirmed sit next to the name; the method is on /best/methodology/.
function bestTable(entries, site) {
  const head =
    '| # | Provider | Score | What\'s free | The catch | Verified |\n' +
    '|---|---|---|---|---|---|';
  const body = entries
    .map((e) => {
      const { p } = e;
      const label = docsHref(p.docs_url) ? `**[${esc(p.name)}](${docsHref(p.docs_url)})**` : `**${esc(p.name)}**`;
      // Long catches are cut at a sentence for the README; the provider page keeps the full text.
      const catchText = shortenProse(p.notes);
      const catchCell = esc(catchText.text) + (catchText.shortened ? ` [More ↗](${site}/p/${p.slug})` : '');
      return `| ${e.rank} | ${label}${flags(p)} | ${e.total.toFixed(1)}<br><sub>${e.confirmed} of ${e.of} inputs</sub> | ${esc(p.free_tier)} | ${catchCell} | ${verifiedCell(p)} |`;
    })
    .join('\n');
  return `${head}\n${body}`;
}

const typeLabel = (p) => (p.category === 'ongoing' ? 'Ongoing' : 'Trial');

// Markdown table for a collection. With opts.baseUrl, the 2nd column shows the
// OpenAI base URL instead of the tier type (used on the openai-compatible page).
function collectionTableMd(rows, opts = {}) {
  const bu = opts.baseUrl;
  const head = bu
    ? "| Provider | OpenAI base URL | What's free | The catch | Verified |\n|---|---|---|---|---|"
    : "| Provider | Type | What's free | The catch | Verified |\n|---|---|---|---|---|";
  const body = rows
    .map((p) => {
      const col2 = bu ? (p.openai_base_url ? `\`${esc(p.openai_base_url)}\`` : '_see docs_') : typeLabel(p);
      const mark = opts.rowMark ? `<br>_${esc(opts.rowMark(p))}_` : '';
      return `| ${nameCell(p)}${mark} | ${col2} | ${esc(p.free_tier)} | ${esc(p.notes)} | ${verifiedCell(p)} |`;
    })
    .join('\n');
  return `${head}\n${body}`;
}

function quickstartMd(providers) {
  const { name: QS_NAME, python: QS_PYTHON, curl: QS_CURL } = quickstartExample(providers);
  return `## Quickstart — reuse the OpenAI SDK

Most of these accept the OpenAI SDK with two changes: point \`base_url\` at the provider and use its free key. The base URLs are in the table above; grab a key from each provider's console.

### Python — example: ${QS_NAME}

\`\`\`python
${QS_PYTHON}
\`\`\`

### curl

\`\`\`bash
${QS_CURL}
\`\`\`

Swap the \`base_url\` (and a model that provider offers free) for any row above.
`;
}

// ---------- inject into README ----------
function inject(md, name, content) {
  const re = new RegExp(
    `(<!-- AUTOGEN:${name}:start -->)([\\s\\S]*?)(<!-- AUTOGEN:${name}:end -->)`
  );
  if (!re.test(md)) throw new Error(`Missing AUTOGEN markers for "${name}" in README.md`);
  // Use a replacement FUNCTION: the injected content contains literal '$1', '$0 cost', etc.
  // which String.replace would otherwise interpret as capture-group references.
  return md.replace(re, (_m, start, _mid, end) => `${start}\n${content}\n${end}`);
}

const BLURB = {
  'no-credit-card': 'start without a payment method',
  'no-phone': 'no SMS/phone verification',
  'anonymous-access': 'call the API with no account at all',
  'commercial-use': 'safe to ship, not eval-only',
  'openai-compatible': 'drop-in OpenAI SDK swap',
  'always-free': '$0 models, no trial clock',
  'multimodal': 'vision, audio, embeddings',
  'no-training': 'says it does not train on your prompts (some only without opt-in)',
  'renewing-free-tier': 'free quotas or credits that reset',
  'free-signup-credit': 'one-time signup credits, not renewing allowances',
};

// "What's covered" — modality breakdown, generated from the data so it never goes stale.
const MODALITY_LABELS = {
  text: 'Text / LLM', audio: 'Speech (STT / TTS)', image: 'Image generation',
  vision: 'Vision', embeddings: 'Embeddings', rerank: 'Rerank', ocr: 'OCR / documents',
};
function coverageTable(providers) {
  const coverageRows = Object.entries(MODALITY_LABELS)
    .map(([m, label]) => {
      const ps = providers.filter((p) => (p.modalities || []).includes(m));
      return { label, count: ps.length, ex: ps.slice(0, 3).map((p) => p.name.replace(/\s*\(.*\)/, '')) };
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
  return '| Category | Providers | Examples |\n|---|---|---|\n' +
    coverageRows.map((r) => `| **${r.label}** | ${r.count} | ${r.ex.join(', ')} |`).join('\n');
}

const GEN_NOTE = '<!-- Generated from data/providers.json by scripts/build.mjs — do not edit by hand. -->';
const FUNDS_MD = { yes: '✅ LLM API', partial: '◐ via cloud', no: '✖ perks only' };

/** README.md with its generated regions filled in; throws when a figure quoted in its prose no longer matches the data. */
function readmeMd({ root, site, providers, asOf, notFree, topList, figures }) {
  const collRows = (c) => providers.filter(c.filter);
  const collectionsIndexMd = COLLECTIONS.map((c) => {
    const n = collRows(c).length;
    return `- **[${c.title}](collections/${c.slug}.md)** (${n}) — ${BLURB[c.slug]} · [live page ↗](${site}/collections/${c.slug})`;
  }).join('\n');
  let readme = readFileSync(join(root, 'README.md'), 'utf8');
  // Line 1 is generated: "# Free LLM API list: N providers, checked <as-of day>" (lib/readme-headline.mjs).
  readme = withReadmeHeadline(readme, readmeHeadline({ providers, asOf }));
  readme = inject(readme, 'tagline', `**${TAGLINE}**`);
  readme = inject(readme, 'not-free', notFreeReadmeMd(notFree, { site }));
  readme = inject(readme, 'coverage', coverageTable(providers));
  readme = inject(readme, 'collections', collectionsIndexMd);
  readme = inject(readme, 'best', bestTable(topList, site));
  readme = injectInlineFigures(readme, figures);
  {
    const stale = figureErrors(readme, figures, 'README.md');
    if (stale.length) throw new Error(stale.join('\n'));
  }
  return readme;
}

// The copy-paste examples of docs/api.md come from the same list as the /api/ page (scripts/lib/api-examples.mjs).
function apiDocMd(root) {
  const apiDoc = readFileSync(join(root, 'docs/api.md'), 'utf8');
  if (!apiDoc.includes('<!-- AUTOGEN:api-examples:start -->') || !apiDoc.includes('<!-- AUTOGEN:api-examples:end -->')) {
    throw new Error('Missing api-examples markers in docs/api.md');
  }
  return apiDoc.replace(
    /(<!-- AUTOGEN:api-examples:start -->)[\s\S]*?(<!-- AUTOGEN:api-examples:end -->)/,
    (_m, start, end) => `${start}\n${apiExamplesMarkdown()}\n${end}`,
  );
}

// Counts in the field reference follow the data, just like README tables.
function dimensionsMd(root, providers) {
  const gapCounts = ['phone_required', 'commercial_ok', 'card_required']
    .map((key) => `\`${key}\` ${providers.filter((p) => p[key] === null).length}/${providers.length}`)
    .join(', ');
  const dimensions = readFileSync(join(root, 'docs/comparison-dimensions.md'), 'utf8');
  if (!dimensions.includes('<!-- AUTOGEN:flag-gaps:start -->') || !dimensions.includes('<!-- AUTOGEN:flag-gaps:end -->')) {
    throw new Error('Missing flag-gaps markers in docs/comparison-dimensions.md');
  }
  return dimensions.replace(
    /(<!-- AUTOGEN:flag-gaps:start -->)[\s\S]*?(<!-- AUTOGEN:flag-gaps:end -->)/,
    `$1\nCurrent gaps: ${gapCounts}.\n$2`,
  );
}

// ---------- keep CITATION.cff pinned to the dataset it describes ----------
// The citation metadata is derived, not hand-maintained: it drifted to 2.3.0
// while the dataset shipped 2.6.0. Same rule as everything else here.
function citationCff(root, data) {
  return readFileSync(join(root, 'CITATION.cff'), 'utf8')
    .replace(/^version: .*$/m, `version: "${data.version}"`)
    .replace(/^date-released: .*$/m, `date-released: "${data.generated}"`);
}

// ---------- collections (repo markdown) ----------
// The Markdown twin of each /collections/<slug> page, and the hub of them; the HTML pages are the site's.
function collectionFiles({ site, providers, asOf }) {
  const total = providers.length;
  const collRows = (c) => providers.filter(c.filter);
  const collNavMd = COLLECTIONS.map((c) => `[${c.title}](${c.slug}.md)`).join(' · ');
  const QUICKSTART_MD = quickstartMd(providers);
  const out = [];
  for (const c of COLLECTIONS) {
    const rows = collRows(c);
    const fill = (t) => t.replaceAll('{n}', String(rows.length)).replaceAll('{total}', String(total)).replaceAll('{date}', humanDate(asOf));
    const h1 = fill(c.h1);
    const md =
      `${GEN_NOTE}\n\n# ${h1}\n\n${c.desc}\n\n` +
      `[← All collections](README.md) · [Interactive explorer ↗](${site}/) · [Main list](../README.md)\n\n` +
      `${c.intro}\n\n**${rows.length} of ${total} tracked providers** match.\n\n` +
      `${c.header ? `${c.header}\n\n` : ''}${collectionTableMd(rows, { baseUrl: c.quickstart, rowMark: c.rowMark })}\n\n` +
      (c.quickstart ? `${QUICKSTART_MD}\n` : '') +
      `---\n\nOther collections: ${collNavMd}\n\n` +
      `_Generated from [providers.json](../data/providers.json). Terms change without notice — always confirm against each provider's own docs._\n`;
    out.push([`collections/${c.slug}.md`, md]);
  }
  // --- collections hub (repo markdown) ---
  const hubMd =
    `${GEN_NOTE}\n\n# Collections\n\n` +
    `Curated, always-current slices of the [dataset](../data/providers.json) — each one filters the list by a single constraint a builder actually has. Generated on every change; each has a [live web page](${site}/guides-and-collections/).\n\n` +
    COLLECTIONS.map((c) => `- **[${c.title}](${c.slug}.md)** — ${c.desc} _(${collRows(c).length} providers)_`).join('\n') +
    `\n\n[← Back to the main list](../README.md)\n`;
  out.push(['collections/README.md', hubMd]);
  return out;
}

// regenerate the companion doc tables from the same source (data-first)
function creditProgramsMd(root, programs) {
  const startupsMd = '| Program | What you get | Funds LLM API? | Who qualifies |\n|---|---|---|---|\n' +
    programs.startups.map((r) => `| **[${esc(r.name)}](${r.url})** | ${esc(r.what)} | ${FUNDS_MD[r.funds]} | ${esc(r.who)} |`).join('\n');
  const researchMd = '| Program | Audience | What you get | Funds LLM API? | Who qualifies |\n|---|---|---|---|---|\n' +
    programs.research.map((r) => `| **[${esc(r.name)}](${r.url})** | ${esc(r.audience)} | ${esc(r.what)} | ${FUNDS_MD[r.funds]} | ${esc(r.who)} |`).join('\n');
  let creditDoc = readFileSync(join(root, 'docs/credit-programs.md'), 'utf8');
  creditDoc = inject(creditDoc, 'startups', startupsMd);
  creditDoc = inject(creditDoc, 'research', researchMd);
  return creditDoc;
}

/** The directories that hold only generated files: written from scratch, so a retired collection leaves no file. */
export const REPO_DOC_DIRS = ['collections'];

/**
 * Every repository doc as [path relative to the repository root, content], in a fixed order. `inputs` is coreInputs()
 * (or datasetInputs(), which extends it) of lib/dataset-inputs.mjs. Throws, before anything is written, when a generated
 * region's markers are missing or a figure quoted in the README no longer matches the data.
 */
export function repoDocFiles(inputs) {
  const { root, site, data, providers, asOf, notFree, topList, figures, programs, badgeVerified } = inputs;
  return [
    ['README.md', readmeMd({ root, site, providers, asOf, notFree, topList, figures })],
    // The field reference follows the schema, without hand-maintained descriptions.
    ['docs/schema.md', schemaDocs(JSON.parse(readFileSync(join(root, 'data/schema.json'), 'utf8')))],
    ['docs/api.md', apiDocMd(root)],
    ['docs/comparison-dimensions.md', dimensionsMd(root, providers)],
    ['CITATION.cff', citationCff(root, data)],
    // badge-verified.json — live shields.io endpoint badge for the companion doc (docs/credit-programs.md), read from the
    // repository root (raw.githubusercontent badge in the docs). Deterministic per dataset snapshot (NOT date-relative
    // like badge-freshness.json), so it IS a diff-gate target; the dataset serves the same object (lib/dataset-outputs.mjs).
    ['badge-verified.json', JSON.stringify(badgeVerified, null, 2) + '\n'],
    ...collectionFiles({ site, providers, asOf }),
    ['docs/credit-programs.md', creditProgramsMd(root, programs)],
  ];
}

/** Writes every repository doc under `root`; the generated-only directories are emptied first. Returns the paths written. */
export function writeRepoDocs(root, inputs) {
  const files = repoDocFiles(inputs);
  for (const dir of REPO_DOC_DIRS) {
    rmSync(join(root, dir), { recursive: true, force: true });
    mkdirSync(join(root, dir), { recursive: true });
  }
  for (const [rel, content] of files) writeFileSync(join(root, rel), content);
  return files.map(([rel]) => rel);
}
