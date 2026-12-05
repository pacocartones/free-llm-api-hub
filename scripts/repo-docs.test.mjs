// The repository docs that `npm run repo-docs` writes from the data (lib/repo-docs-outputs.mjs): the README regions, the
// collections and the docs they quote, and the rules of the freshness badge they describe. Moved from
// scripts/build.test.mjs when the website left this repository (#1280); the pages that showed the same data left with it.
// Like the deleted file ran the build, these tests run `npm run repo-docs` in a private copy of the tree (see
// lib/private-tree.mjs), so they never write in the tree of the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { privateTree } from './lib/private-tree.mjs';
import { testGitEnv } from './lib/test-tools.mjs';
import { escapeText } from './lib/html.mjs';
import { esc, stripTags } from './lib/escape.mjs';
import { ageInDays, freshnessBadge, freshnessColor, freshnessStatus, SLA_DAYS, DUE_SOON_DAYS } from './lib/rules.mjs';
import { humanDate } from './lib/dates.mjs';
import { topEntries } from './lib/best.mjs';
import { datasetAsOf } from './lib/release-stamp.mjs';
import { providerFigures, figureErrors } from './lib/figures.mjs';
import { curlChatQuickstart, posixShellQuote, pythonChatQuickstart, pythonEmbeddingsQuickstart, pythonStringLiteral } from './lib/quickstart.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = privateTree(REPO);
const DATA = join(ROOT, 'data/providers.json');
const PACKAGE = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
// `npm run repo-docs`, without npm in between: the script it names, run by this Node (npm is npm.cmd on Windows).
const repoDocs = () => {
  assert.equal(PACKAGE.scripts['repo-docs'], 'node scripts/repo-docs.mjs', 'npm run repo-docs runs scripts/repo-docs.mjs');
  execFileSync(process.execPath, ['scripts/repo-docs.mjs'], { cwd: ROOT, stdio: 'pipe', env: testGitEnv() });
};

test('the freshness badge is described with the real thresholds and grading', () => {
  const methodology = readFileSync(join(ROOT, 'docs/methodology.md'), 'utf8');
  const bullet = methodology.match(/The freshness badge is computed[^\n]*/)?.[0];
  assert.ok(bullet, 'methodology.md should describe the freshness badge');
  assert.ok(bullet.includes('oldest'), 'the description must say the badge grades the OLDEST entry');
  assert.ok(bullet.includes(String(DUE_SOON_DAYS)), `the description must state the due-soon threshold (${DUE_SOON_DAYS})`);
  assert.ok(bullet.includes(String(SLA_DAYS)), `the description must state the SLA (${SLA_DAYS})`);
});

test('every README collection has a generated description', () => {
  repoDocs();
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const rows = readme.split('\n').filter((line) => /^- \*\*\[.+\]\(collections\//.test(line));
  const collections = readdirSync(join(ROOT, 'collections')).filter((file) => file.endsWith('.md') && file !== 'README.md');
  assert.equal(rows.length, collections.length);
  for (const row of rows) {
    const description = row.match(/ — (.*?) · \[live page/);
    assert.ok(description?.[1].trim(), `missing description: ${row}`);
    assert.doesNotMatch(description[1], /^(undefined|null)$/, row);
  }
  for (const slug of ['renewing-free-tier', 'free-signup-credit']) {
    assert.ok(rows.some((row) => row.includes(`(collections/${slug}.md)`)), `${slug} is listed`);
  }
});

test('the README header has no computed stats line', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.doesNotMatch(readme, /independently verified against the provider's own docs/, 'no computed stats line in the README header');
});

const topOfData = () => {
  const data = JSON.parse(readFileSync(DATA, 'utf8'));
  return topEntries(data.providers, {
    editorial: JSON.parse(readFileSync(join(ROOT, 'data/editorial.json'), 'utf8')),
    probeReport: JSON.parse(readFileSync(join(ROOT, 'data/probe-report.json'), 'utf8')),
    now: new Date(datasetAsOf(data) + 'T12:00:00Z'),
  });
};

test('the README top-10 table renders every provider of the score top with its score and verified date', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const top = topOfData();
  assert.ok(top.length > 0 && top.length <= 10, 'the README shows up to ten providers');
  for (const e of top) {
    assert.ok(readme.includes(`[${e.p.name}](${e.p.docs_url})`), `${e.p.slug}: README links the provider docs`);
    assert.ok(readme.includes(`✅ ${humanDate(e.p.last_verified)}`), `${e.p.slug}: README shows the verification date`);
    assert.ok(readme.includes(`${e.total.toFixed(1)}<br><sub>${e.confirmed} of ${e.of} inputs</sub>`), `${e.p.slug}: README shows the score and its confirmed inputs`);
  }
  assert.ok(!/top 20|top-20/i.test(readme), 'no top 20 text remains in the README');
});

test('a confirmed card requirement is never hidden in the README top 10', () => {
  const { providers } = JSON.parse(readFileSync(DATA, 'utf8'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const walled = providers.filter((p) => p.card_required === true);
  assert.ok(walled.length, 'dataset has at least one card-gated provider to check');

  // README: any pick of the README table (the score top, not data/best.json) that requires a card must say so.
  for (const e of topOfData()) {
    const p = e.p;
    if (p && p.card_required === true) {
      const row = readme.split('\n').find((l) => l.includes(`](${p.docs_url})`));
      assert.ok(row, `${p.slug}: no README top 10 row found`);
      assert.match(row, /💳 card required/, `${p.slug}: README hides the card requirement`);
    }
  }

});

// ---------- output sanitizers (CodeQL js/incomplete-sanitization + multi-char) ----------
// esc and stripTags write the README and collection tables (lib/escape.mjs).

test('esc handles null and undefined gracefully', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
});

test('esc does not double-escape an already-escaped backslash', () => {
  // Backslash is escaped FIRST so subsequent passes never double up.
  const once = esc('a\\b');
  assert.equal(once, 'a\\\\b');
  assert.equal(esc(once), 'a\\\\\\\\b'); // second pass → 4 backslashes (correct)
});

test('esc escapes angle brackets to HTML entities', () => {
  assert.equal(esc('<x>'), '&lt;x&gt;');
  assert.equal(esc('a < b && c > d'), 'a &lt; b && c &gt; d');
});

test('esc escapes pipe and markdown link brackets with backslash', () => {
  assert.equal(esc('a|b'), 'a\\|b');        // backslash + pipe so GFM cell is safe
  assert.equal(esc('[link](url)'), '\\[link\\](url)');
});

test('esc is safe when fields contain a mix of all special chars', () => {
  const out = esc('check|<a>link[ref]');
  assert.equal(out, 'check\\|&lt;a&gt;link\\[ref\\]');
});

test('esc replaces newlines with a space and trims', () => {
  assert.equal(esc('\nhello\nworld\n'), 'hello world');
  assert.equal(esc('\r\nwindows\r\n'), 'windows');
});

test('stripTags removes a normal HTML tag', () => {
  assert.equal(stripTags('hello <b>world</b>'), 'hello world');
});

test('stripTags removes nested fragments with fixed-point iteration', () => {
  // A single pass of /<[^>]*>/ leaves <<script>LANG> as <LANG> — not stripped.
  // The fixed-point loop catches it on the second pass; a trailing `>` that
  // was never opened survives (stripTags removes tag pairs, not stray angles).
  assert.equal(stripTags('<<script>alert(1)<</script>>'), 'alert(1)>');
  // Nested tags collapse in one match; the orphan `>` survives.
  assert.equal(stripTags('<scr<script>ipt>'), 'ipt>');
});

test('stripTags passes clean text through unchanged', () => {
  // stripTags is aggressive on purpose: bare < and > ARE treated as tag
  // boundaries. In the build pipeline text reaches stripTags already escaped
  // by escapeHtml/esc, so this is only reached with clean payloads or
  // pre-stripped fragments.
  assert.equal(stripTags('no tags here'), 'no tags here');
  assert.equal(stripTags('&lt; &amp; &gt;'), '&lt; &amp; &gt;');
});

// ---------- the freshness badge has to be able to go amber and red ----------
// The previous badge was graded on the share of entries inside the 90-day SLA.
// With the list re-verified in sweeps it could not leave brightgreen without
// months of silence, so it never reported anything. These cases pin the three
// states to fabricated dates: if someone re-grades the badge on a number that
// cannot decay, one of them fails.
const NOW = new Date('2026-08-07T00:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000).toISOString().slice(0, 10);
const entries = (...ages) => ages.map((a) => ({ verified: true, last_verified: daysAgo(a) }));

test('badge is brightgreen while every entry is inside the due-soon window', () => {
  const { badge, oldest } = freshnessBadge(entries(4, 8, DUE_SOON_DAYS), NOW);
  assert.equal(oldest, DUE_SOON_DAYS);
  assert.equal(badge.color, 'brightgreen');
  assert.equal(badge.message, `3/3 verified · oldest ${DUE_SOON_DAYS}d`);
});

test('badge turns yellow as soon as one entry is due for re-verification', () => {
  const { badge } = freshnessBadge(entries(4, 8, DUE_SOON_DAYS + 1), NOW);
  assert.equal(badge.color, 'yellow');
  assert.match(badge.message, new RegExp(`oldest ${DUE_SOON_DAYS + 1}d$`));
});

test('badge turns red as soon as one entry breaches the SLA', () => {
  const { badge } = freshnessBadge(entries(4, 8, SLA_DAYS + 1), NOW);
  assert.equal(badge.color, 'red');
  assert.match(badge.message, new RegExp(`oldest ${SLA_DAYS + 1}d$`));
});

test('badge decays on its own: the same data goes green → yellow → red as time passes', () => {
  const data = entries(0, 10, 27); // roughly today's real spread
  const at = (d) => freshnessBadge(data, new Date(NOW.getTime() + d * 86400000)).badge.color;
  assert.equal(at(0), 'brightgreen');
  assert.equal(at(40), 'yellow'); // oldest is now 67d — nothing was re-verified
  assert.equal(at(70), 'red'); // oldest is now 97d — SLA breached
});

test('badge cannot be brightgreen when most rows were never verified', () => {
  const half = [...entries(1, 1), { verified: false, last_verified: null }, { verified: false, last_verified: null }];
  const { badge, coverage } = freshnessBadge(half, NOW);
  assert.equal(coverage, 0.5);
  assert.equal(badge.color, 'yellow');
  assert.equal(badge.message, '2/4 verified · oldest 1d');
});

test('badge is red with nothing verified at all', () => {
  const { badge } = freshnessBadge([{ verified: false, last_verified: null }], NOW);
  assert.equal(badge.color, 'red');
  assert.equal(badge.message, '0/1 verified');
});


// The worklist and the badge must bucket an entry identically at every age — the
// 60-day "due soon" threshold was once `>= 60` in one place and `> 60` in the
// other, so an entry exactly 60 days old was "due soon" to the worklist but
// brightgreen on the badge. Both now grade on freshnessStatus (rules.mjs).
test('badge and worklist bucket identically at the 60-day threshold', () => {
  assert.equal(freshnessStatus(59), 'fresh');
  assert.equal(freshnessStatus(60), 'fresh');
  assert.equal(freshnessStatus(61), 'due');
  assert.equal(freshnessStatus(90), 'due');
  assert.equal(freshnessStatus(91), 'stale');
  assert.equal(freshnessStatus(null), 'due');
  assert.equal(freshnessColor(60), 'brightgreen');
  assert.equal(freshnessColor(61), 'yellow');
  assert.equal(freshnessColor(91), 'red');
  assert.equal(freshnessColor(null), 'yellow');
});

// The verified badge of a row takes its colour from the age of the verification (rules.mjs): the data half of the
// row test whose markup (lib/rows.mjs) left with the website.
test('the verified badge colours by freshness — fresh / due / stale', () => {
  const now = new Date('2026-08-13T00:00:00Z');
  const mk = (daysAgo) => {
    const d = new Date('2026-08-13T00:00:00Z'); d.setUTCDate(d.getUTCDate() - daysAgo);
    return { slug: 'demo', name: 'Demo', category: 'ongoing', verified: true, last_verified: d.toISOString().slice(0, 10) };
  };
  const age = (p) => ageInDays(p.last_verified, now);
  assert.equal(freshnessStatus(age(mk(10))), 'fresh', 'fresh entry must stay green');
  assert.equal(freshnessColor(age(mk(10))), 'brightgreen', 'fresh entry must stay green');
  assert.equal(freshnessStatus(age(mk(75))), 'due', 'due entry must turn yellow');
  assert.equal(freshnessColor(age(mk(75))), 'yellow', 'due entry must turn yellow');
  assert.equal(freshnessStatus(age(mk(95))), 'stale', 'stale entry must turn red');
  assert.equal(freshnessColor(age(mk(95))), 'red', 'stale entry must turn red');
  assert.equal(age(mk(75)), 75, 'due badge explains its age');
});

// ---------- quickstarts (lib/quickstart.mjs, quoted by the collections) ----------
const decodeShellWord = (word) => {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word)) return word;
  assert.ok(word.startsWith("'") && word.endsWith("'"), `not one quoted shell word: ${word}`);
  return word.slice(1, -1).split("'\\''").join("'");
};
const decodeCodeHtml = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('quickstarts keep contributor values inside Python, JSON and shell argument boundaries', () => {
  const base = 'https://evil.example/v1"; __import__("os").system("id") #/$(id)';
  const model = "model'; id; #\nnext";
  const python = pythonChatQuickstart(base, model);
  const literals = [...python.matchAll(/(?:base_url|model)=("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(literals, [base, model], 'both hostile values remain complete Python string values');
  assert.equal(pythonStringLiteral('line\n\u2028next'), '"line\\n\\u2028next"', 'line separators become Python escapes, not source lines');

  const curl = curlChatQuickstart(base, model);
  const curlLines = curl.split('\n');
  const endpointWord = curlLines[0].slice('curl '.length, -2);
  const bodyWord = curlLines.find((line) => line.startsWith('  -d ')).slice('  -d '.length);
  assert.equal(decodeShellWord(endpointWord), `${base}/chat/completions`, 'the complete endpoint remains one shell word');
  assert.deepEqual(JSON.parse(decodeShellWord(bodyWord)), { model, messages: [{ role: 'user', content: 'Hello!' }] }, 'the request remains one quoted JSON argument');
  assert.equal(posixShellQuote('https://api.example/v1'), 'https://api.example/v1', 'an inert URL stays readable');
});

test('quickstarts preserve ordinary chat, embeddings and copied HTML output', () => {
  const base = 'https://api.example/v1';
  const model = 'org/model:free';
  assert.match(pythonChatQuickstart(base, model), /base_url="https:\/\/api\.example\/v1"[\s\S]*model="org\/model:free"/);
  assert.match(pythonEmbeddingsQuickstart(base, model), /client\.embeddings\.create\(model="org\/model:free", input="Hello world"\)/);
  const curl = curlChatQuickstart(base, model, { apiKeyVariable: 'YOUR_FREE_API_KEY', spacedJson: true });
  assert.match(curl, /^curl https:\/\/api\.example\/v1\/chat\/completions \\/);
  assert.match(curl, /Bearer \$YOUR_FREE_API_KEY/);
  assert.equal(escapeText('<tag>&'), '&lt;tag&gt;&amp;', 'HTML encoding preserves decoded clipboard text without creating markup');
  assert.equal(decodeCodeHtml(escapeText(curl)), curl, 'browser-decoded code remains the safely quoted shell program');
});

test('no source or generated page states a provider count that differs from providers.json', () => {
  repoDocs();
  const figs = providerFigures(JSON.parse(readFileSync(DATA, 'utf8')).providers);
  // The generated pages of the website left with it; README.md and data/best.json stay.
  const files = ['README.md', 'data/best.json'];
  const errs = files.flatMap((rel) => figureErrors(readFileSync(join(ROOT, rel), 'utf8'), figs, rel));
  assert.deepEqual(errs, []);
});

test('version is described the same way everywhere: the dataset release, not a schema version', () => {
  const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
  repoDocs();
  const claimsSchemaVersion = /dataset schema version|schema v\d|dataset schema\b/i;
  const sources = {
    'data/schema.json': JSON.parse(read('data/schema.json')).properties.version.description,
    'docs/api.md': read('docs/api.md').split('\n').find((l) => l.startsWith('- **`version`**')),
    'CHANGELOG.md (intro)': read('CHANGELOG.md').split('\n').slice(0, 8).join('\n'),
  };
  for (const [name, text] of Object.entries(sources)) {
    assert.ok(text, `${name}: has a description of version`);
    assert.doesNotMatch(text, claimsSchemaVersion, `${name} calls version a schema version`);
  }
  assert.match(sources['docs/api.md'], /release version/);
  assert.match(sources['data/schema.json'], /release version/);
});

// The collection of providers that say they do not train on prompts is built from
// data_policy.trains_on_prompts === false on verified rows (collections list verified providers only): a provider with
// true or an unstated policy is never listed, and the page links each row's own source.
test('the no-training collection lists exactly the providers whose data_policy says false', () => {
  repoDocs();
  const providers = JSON.parse(readFileSync(DATA, 'utf8')).providers;
  const expected = providers.filter((p) => p.verified === true && p.data_policy && p.data_policy.trains_on_prompts === false).map((p) => p.slug).sort();
  assert.ok(expected.length >= 8, 'the card asks for at least 8 before the collection exists');
  const md = readFileSync(join(ROOT, 'collections/no-training.md'), 'utf8');
  const rows = md.split('\n').filter((l) => l.startsWith('| **['));
  assert.equal(rows.length, expected.length, 'one row per provider whose policy says false');
  const listed = providers.filter((p) => rows.some((r) => r.startsWith(`| **[${p.name}]`))).map((p) => p.slug).sort();
  assert.deepEqual(listed, expected);
  for (const p of providers.filter((q) => q.data_policy && q.data_policy.trains_on_prompts !== false)) {
    assert.ok(!listed.includes(p.slug), `${p.slug} is listed but its policy is not false`);
  }
});


// Whether a sentence covers the free plan is a separate fact. Until data_policy.plan_named is set (true | false | null) every row of the
// collection says "plan: not checked yet"; the page and the .md carry the header line; nobody leaves the collection for it.
test('the no-training collection carries the plan header and a plan mark on every row', () => {
  repoDocs();
  const header = 'Each row is the provider’s own sentence. Many sources do not say whether it covers the free plan; read the row’s note.';
  const md = readFileSync(join(ROOT, 'collections/no-training.md'), 'utf8');
  assert.ok(md.includes(header), 'the .md has the header line');
  const rows = md.split('\n').filter((l) => l.startsWith('| **['));
  assert.ok(rows.length >= 13, 'the collection keeps its rows, LlamaParse among them');
  assert.ok(rows.some((r) => r.startsWith('| **[LlamaParse')), 'LlamaParse is listed');
  // every row's mark follows its plan_named: unset or null reads "not checked yet", never "not named"
  const providers = JSON.parse(readFileSync(DATA, 'utf8')).providers;
  const word = (v) => (v === true ? 'plan named in the source' : v === false ? 'plan not named in the source' : 'plan: not checked yet');
  let marks = 0;
  for (const p of providers.filter((q) => q.verified === true && q.data_policy && q.data_policy.trains_on_prompts === false)) {
    const row = rows.find((r) => r.startsWith(`| **[${p.name.split(' (')[0]}`));
    assert.ok(row, `${p.slug} is a row`);
    assert.ok(row.includes(`_${word(p.data_policy.plan_named)}_`), `${p.slug}: the .md mark follows plan_named`);
    marks += 1;
  }
  assert.equal(marks, rows.length, 'one mark per row');
  const other = readFileSync(join(ROOT, 'collections/no-credit-card.md'), 'utf8');
  assert.ok(!other.includes('plan: not checked yet') && !other.includes('plan not named') && !other.includes(header), 'other collections are unchanged');
});

// Collections list verified providers only (owner decision 2026-11-19): an unverified row stays on its provider page and
// in the explorer, but no collection page or collection .md lists it.
test('no collection lists an unverified provider', async () => {
  repoDocs();
  const providers = JSON.parse(readFileSync(DATA, 'utf8')).providers;
  const unverified = providers.filter((p) => p.verified !== true);
  // The dataset may have no unverified rows (2026-11-20: all 62 verified), so every collection filter is
  // also checked against an unverified copy of each provider: none may admit it.
  const { COLLECTIONS } = await import('./lib/collections.mjs');
  for (const c of COLLECTIONS) {
    for (const p of providers) assert.equal(c.filter({ ...p, verified: false }), false, `${c.slug} admits an unverified copy of ${p.slug}`);
  }
  for (const f of readdirSync(join(ROOT, 'collections')).filter((n) => n.endsWith('.md') && n !== 'README.md')) {
    const md = readFileSync(join(ROOT, 'collections', f), 'utf8');
    for (const p of unverified) {
      assert.ok(!md.includes(`| **[${p.name}`), `${f} lists the unverified ${p.slug}`);
    }
  }
});
