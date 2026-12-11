#!/usr/bin/env node
// monthly-checks.mjs — the monthly maintenance routine, run by .github/workflows/monthly-checks.yml.
// It runs the four checks that are outside npm test because they read the network or are slow:
//   links (internal links, offline) · check-sources (provider and evidence URLs) · verify-quotes (quoted passages)
//   · check-opencode-schema (the generated opencode.json against OpenCode's published schema)
// and prints one Markdown report. With --publish it opens a GitHub issue when something failed, comments on
// the open routine issue if there is one, and closes that issue once a later run is clean.
// It only reports: it never edits data. Output is our own URLs, ids and statuses, never page text.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openIssue } from './lib/open-issue.mjs';

export { openIssue };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TITLE_PREFIX = 'Monthly source check';
const MAX_LINES = 80;

// The routine runs unattended, so the three readers of public pages read robots.txt as RFC 9309 says, under their own names
// (--robots=rfc9309). A page they may not request is person_only and does not make a check fail; a page whose robots.txt did not
// answer or answered 5xx is not requested either, and counts as a page that could not be read.
export const ROBOTS_RFC9309 = '--robots=rfc9309';
export const CHECKS = [
  { name: 'Internal links', script: 'scripts/check-links.mjs', args: [] },
  { name: 'Source URLs (check-sources)', script: 'scripts/check-sources.mjs', args: [ROBOTS_RFC9309] },
  { name: 'Quoted passages (verify-quotes)', script: 'scripts/verify-quotes.mjs', args: [ROBOTS_RFC9309] },
  { name: 'OpenCode schema (check-opencode-schema)', script: 'scripts/check-opencode-schema.mjs', args: [ROBOTS_RFC9309] },
];

const FENCE = '`'.repeat(3);
// eslint-disable-next-line no-control-regex
const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const tail = (s, n = MAX_LINES) => {
  const lines = stripAnsi(s).trimEnd().split('\n');
  return lines.length > n ? [`… (${lines.length - n} earlier lines omitted)`, ...lines.slice(-n)].join('\n') : lines.join('\n');
};

/** The first `Note: ` line of a check's output, shown next to its result in the table (for example how many external $ref the
 * OpenCode schema check opened), or ''. */
export const noteOf = (output) => (stripAnsi(output).match(/^Note: (.+)$/m)?.[1] ?? '').trim().replaceAll('|', '\\|');

/** Renders the issue body for a set of check results: [{ name, ok, output, note? }]. */
export function renderReport(results, { month, runUrl } = {}) {
  const failed = results.filter((r) => !r.ok);
  const out = [
    `Automated run of the monthly maintenance checks${month ? ` for ${month}` : ''}.${runUrl ? ` [Workflow run](${runUrl}).` : ''}`,
    '',
    failed.length ? `**${failed.length} of ${results.length} checks need attention.**` : `**All ${results.length} checks passed.**`,
    '',
    '| Check | Result |',
    '|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.ok ? '✅ passed' : '❌ needs attention'}${r.note ? ` · ${r.note}` : ''} |`),
  ];
  for (const r of failed) out.push('', `### ${r.name}`, '', FENCE + 'text', tail(r.output).split(FENCE).join("'''"), FENCE);
  if (failed.length) {
    out.push('', '_Provider CDNs often answer GitHub runners with 403 or a timeout, so "unreachable" from here is a lead, not a verdict: re-check from a normal connection before changing data, following docs/update-playbook.md._');
  }
  return out.join('\n');
}

const gh = (args, input) => {
  const r = spawnSync('gh', args, { encoding: 'utf8', input });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = CHECKS.map(({ name, script, args }) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, VERIFY_RUNNER: 'github-actions' } });
    const output = `${r.stdout || ''}${r.stderr || ''}`;
    return { name, ok: r.status === 0, output, note: noteOf(output) };
  });
  const month = new Date().toISOString().slice(0, 7);
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
  const runUrl = GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : '';
  const body = renderReport(results, { month, runUrl });
  console.log(body);
  if (process.argv.includes('--publish')) {
    const open = JSON.parse(gh(['issue', 'list', '--state', 'open', '--search', `in:title "${TITLE_PREFIX}"`, '--json', 'number,title']))
      .filter((i) => i.title.startsWith(TITLE_PREFIX));
    const failed = results.some((r) => !r.ok);
    if (open.length) {
      gh(['issue', 'comment', String(open[0].number), '--body-file', '-'], body);
      if (!failed) gh(['issue', 'close', String(open[0].number), '--reason', 'completed']);
    } else if (failed) {
      openIssue(gh, { repo: GITHUB_REPOSITORY || 'pacocartones/free-llm-api-hub', title: `${TITLE_PREFIX}: ${month}`, body });
    }
  }
}
