#!/usr/bin/env node
// release-pr.mjs — script 1 of a dataset release: prepare the release pull request and its checklist in one run.
//
//   npm run release:pr -- X.Y.Z --reason <a|b|c> --ok-file <file> --title-file <file> --summary-file <file> \
//     [--date YYYY-MM-DD] [--dry-run [--keep-going]]
//
// It checks the preconditions (each prints OK or STOP; the first STOP ends the run with nothing pushed), then does
// exactly steps P2–P4 of docs/releases/v2.15.0-checklist.md on a branch chore/release-x-y-z made from
// refs/remotes/origin/main: release:prepare, contributors, the summary paragraph with the credits of the cycle, the
// README pin line, the removal of a vX.Y.Z-draft.md, build, release stamp, one commit `chore(release): vX.Y.Z`, the
// tests on that commit, the drift gate and a read-back of every version field. It builds the release notes from the
// new CHANGELOG section and opens one pull request with the release commit's subject as its title, ready for review,
// whose body carries the markers the `draft` job of tag-release.yml and scripts/release-publish.sh parse
// (scripts/lib/release-pr.mjs).
//
// --dry-run does everything locally on a detached HEAD and prints the body instead of pushing. --keep-going (dry run
// only) reports each STOP and carries on where it can, to preview the whole body while, for example, the merge queue is
// still busy; it then exits 1 and names the first STOP a real run would have stopped at.
//
// It never merges, labels, enables auto-merge or comments. Keep the OK, title and summary files outside the clone:
// the checkout must be clean. RELEASING.md, "Release with the scripts".
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FRAGMENT_DIR, mergedPullRequests, prNumbersFromSubjects } from './lib/changelog-fragments.mjs';
import { utcToday } from './lib/release-stamp.mjs';
import { tmpFile } from './lib/tmp.mjs';
import {
  ORIGIN_MAIN, ORIGIN_TAGS, buildNotes, changelogSection, contributorsStep, creditSentences, creditsWithStar, editSection, hasBreaking,
  insertSummary, missingThanks, missingThanksWarning, notesProblems, parseArgs, parsePrBody, prBody, releaseBranch, releasePrTitle,
  removeAgentAssisted, repoFromUrl, runPreconditions, sectionProblems, splitVerify, summaryWithCredits, thankedHandles, PLACEHOLDERS,
} from './lib/release-pr.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IDENTITY = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'];

class Stop extends Error {}

const realGit = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
const realGh = (args) => execFileSync('gh', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });

/** Run a command in the clone; returns { status, out } with stdout and stderr together. `env` replaces the environment. */
function sh(cmd, args, { env = process.env } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 512 * 1024 * 1024, shell: process.platform === 'win32' && cmd === 'npm' });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
const tail = (text, n = 6) => text.trimEnd().split('\n').slice(-n).join('\n');
const withoutIdentity = () => { const env = { ...process.env }; for (const k of IDENTITY) delete env[k]; return env; };

export function run(argv, { git = realGit, gh = realGh, print = console.log } = {}) {
  const opts = parseArgs(argv);
  const tag = `v${opts.version}`;
  const read = (f) => readFileSync(f, 'utf8');
  const origin = git(['remote', 'get-url', 'origin']).trim();
  const repo = repoFromUrl(origin);
  if (!repo) throw new Error(`origin (${origin}) is not a github.com repository`);
  const ctx = {
    opts, git, gh, repo, today: utcToday(process.env.VALIDATE_TODAY),
    okText: read(opts.okFile), titleText: read(opts.titleFile), summaryText: read(opts.summaryFile),
  };
  print(`release:pr ${tag}${opts.dryRun ? ' (dry run)' : ''} — ${repo}, from ${origin}`);
  print('Preconditions:');
  const pre = runPreconditions(ctx, { keepGoing: opts.keepGoing, print: (l) => print(`  ${l}`) });
  const stops = pre.filter((r) => !r.ok);
  if (stops.length && !opts.keepGoing) {
    print(`STOP at "${stops[0].label}". Nothing was changed or pushed.`);
    return 1;
  }
  const checklist = pre.map((r) => ({ ...r }));
  const step = (label, ok, detail) => { checklist.push({ label, ok, detail }); print(`  ${ok === false ? 'STOP' : ok === null ? 'NOTE' : 'OK  '} ${label}: ${detail}`); if (ok === false && !opts.keepGoing) throw new Stop(`${label}: ${detail}`); };
  const title = ctx.titleText.replace(/\r?\n+$/, '');
  const date = ctx.date || ctx.opts.date || ctx.today;
  const branch = releaseBranch(opts.version);
  const startRef = (() => { try { return git(['symbolic-ref', '-q', '--short', 'HEAD']).trim(); } catch { return git(['rev-parse', 'HEAD']).trim(); } })();

  print(opts.dryRun ? `Steps (detached at ${ORIGIN_MAIN}; the checkout was on ${startRef}):` : `Steps (branch ${branch} from ${ORIGIN_MAIN}):`);
  let notes; let commit;
  try {
    git(opts.dryRun ? ['switch', '-q', '--detach', ORIGIN_MAIN] : ['switch', '-q', '-c', branch, ORIGIN_MAIN]);
    const ci = sh('npm', ['ci', '--ignore-scripts']);
    step('npm ci --ignore-scripts', ci.status === 0, ci.status === 0 ? `node ${process.versions.node}` : tail(ci.out, 3));

    // P2: release:prepare
    const prep = sh('npm', ['run', 'release:prepare', '--', opts.version, ...(opts.date ? ['--date', opts.date] : [])]);
    const said = /Release (\S+) → (\S+), dated (\S+); (\d+) changelog fragment/.exec(prep.out);
    step('npm run release:prepare', prep.status === 0 && !!said, said ? `${said[1]} → ${said[2]}, dated ${said[3]}; ${said[4]} fragment(s) collected${/warning/.test(prep.out) ? ' (with warnings: see below)' : ''}` : tail(prep.out, 3));
    const warning = prep.out.indexOf('release-prepare: warning');
    if (warning >= 0) print(prep.out.slice(warning).split('\n').filter((l) => /^(release-prepare: warning|  - )/.test(l)).map((l) => `       ${l}`).join('\n'));

    // P3.2: contributors, with gh when gh works; first, since the summary credits the cycle from its data.
    const withGh = sh('npm', ['run', 'contributors', '--', '--gh']);
    const contrib = contributorsStep({ gh: withGh, plain: withGh.status === 0 ? null : sh('npm', ['run', 'contributors']) });
    if (contrib.log) print(contrib.log);
    step('npm run contributors', contrib.ok, contrib.detail);
    const contributors = JSON.parse(read(join(ROOT, 'data/contributors.json'))).contributors;

    // Rule 5: an outside contributor's entry thanks its author. A warning, never a STOP. release:prepare removed the
    // fragments from the tree, so they are read from origin/main, where it collected them; the authors are the
    // data/contributors.json just written.
    let fragmentNames = [];
    try { fragmentNames = git(['ls-tree', '--name-only', `${ORIGIN_MAIN}:${FRAGMENT_DIR}`]).split('\n').filter((n) => n.endsWith('.md') && n !== 'README.md'); } catch { /* no fragment directory */ }
    const thanks = missingThanksWarning(missingThanks(fragmentNames.map((name) => ({ name, text: git(['show', `${ORIGIN_MAIN}:${FRAGMENT_DIR}/${name}`]) })), contributors));
    if (thanks) print(thanks.split('\n').map((l) => `       ${l}`).join('\n'));

    // P3.1: the summary paragraph with the credits of the cycle, then the retired marker, then the checks of the new
    // section only.
    const clPath = join(ROOT, 'CHANGELOG.md');
    const prepared = read(clPath);
    const newBody = changelogSection(prepared, opts.version).body;
    const cyclePrs = prNumbersFromSubjects(git(['log', '--first-parent', '--format=%s', `${ORIGIN_TAGS}v${ctx.from}..${ORIGIN_MAIN}`]));
    const credits = creditsWithStar(creditSentences({ contributors, cyclePrs, body: newBody, thankedBefore: thankedHandles(git(['show', `${ORIGIN_MAIN}:CHANGELOG.md`])) }));
    const summary = summaryWithCredits({ summary: ctx.summaryText, credits, breaking: hasBreaking(newBody) });
    let changelog = insertSummary(prepared, opts.version, summary);
    let removed = 0;
    changelog = editSection(changelog, opts.version, (body) => { const r = removeAgentAssisted(body); removed = r.count; return r.text; });
    writeFileSync(clPath, changelog);
    const section = changelogSection(changelog, opts.version);
    step('summary paragraph', true, `inserted under "${section.heading}"; ${credits ? 'credits appended' : 'nobody to credit'} (${cyclePrs.size} pull request(s) merged since v${ctx.from})`);
    step('"agent-assisted" markers removed', true, String(removed));
    const problems = sectionProblems(section.body, { prs: mergedPullRequests(ROOT) });
    step('CHANGELOG section checks (rules 5, 6; placeholders, HTML comments)', problems.length === 0, problems.length ? problems.join(' | ') : 'every entry cites a merged pull request; no AI attribution, placeholder or HTML comment');

    // P3.3: the README pin line.
    const readmePath = join(ROOT, 'README.md');
    const readme = read(readmePath);
    const pin = /(raw\.githubusercontent\.com\/[^/\s]+\/[^/\s]+\/)v\d+\.\d+\.\d+(\/data\/providers\.json\s+# )v\d+\.\d+\.\d+ was the latest on \d{4}-\d{2}-\d{2}/g;
    const pins = readme.match(pin) || [];
    step('README pin line', pins.length === 1, pins.length === 1 ? `${tag} was the latest on ${date}` : `expected one pin line, found ${pins.length}`);
    writeFileSync(readmePath, readme.replace(pin, `$1${tag}$2${tag} was the latest on ${date}`));

    // P3.4: the old notes draft, if there is one.
    const draft = `docs/releases/${tag}-draft.md`;
    if (existsSync(join(ROOT, draft))) { git(['rm', '-q', draft]); step('notes draft', true, `${draft} removed`); }
    else step('notes draft', true, `no ${draft}`);

    // P4: regenerate and check.
    const build = sh('npm', ['run', 'build']);
    step('npm run build', build.status === 0, build.status === 0 ? (/Dataset: [^\n]*/.exec(build.out)?.[0] ?? 'built') : tail(build.out, 3));
    const stamp = sh('node', ['scripts/check-release-stamp.mjs', '--base', ORIGIN_MAIN]);
    step('check-release-stamp --base origin/main', stamp.status === 0, tail(stamp.out, 1));

    git(['add', '-A']);
    git(['commit', '-q', '-m', `chore(release): ${tag}`]);
    commit = git(['rev-parse', 'HEAD']).trim();
    step(`commit chore(release): ${tag}`, true, commit);

    // The tests run on the commit just made, without the identity variables (fixtures expect the default identity).
    const test = sh('npm', ['test'], { env: withoutIdentity() });
    const count = (k) => new RegExp(`ℹ ${k} (\\d+)`).exec(test.out)?.[1] ?? '?';
    const leftover = git(['status', '--porcelain']).trim();
    step('npm test', test.status === 0, test.status === 0
      ? `on ${commit}: ${count('tests')} tests, ${count('pass')} pass, ${count('fail')} fail, ${count('skipped')} skipped (main moves after the merge with the regeneration commit; the \`snapshot\` job runs them again at the tag)`
      : tail(test.out, 8));
    step('the tests left the tree clean', !leftover, leftover ? leftover.split('\n').slice(0, 5).join('; ') : 'yes');

    const gate = sh('node', ['scripts/regenerate-guard.mjs', 'drift-gate'], { env: { ...process.env, BASE: ctx.originMain || git(['rev-parse', ORIGIN_MAIN]).trim(), REGEN_MODE: 'push', GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '' } });
    const verdict = /verdict=(\S+)/.exec(gate.out)?.[1]; const block = /block=(\S+)/.exec(gate.out)?.[1];
    step('drift gate (REGEN_MODE=push)', gate.status === 0 && verdict === 'in-sync' && block === 'false', `verdict=${verdict}, block=${block}`);

    // Read back every place the version and date live.
    const data = JSON.parse(read(join(ROOT, 'data/providers.json')));
    const pkg = JSON.parse(read(join(ROOT, 'package.json')));
    const lock = JSON.parse(read(join(ROOT, 'package-lock.json')));
    const cff = read(join(ROOT, 'CITATION.cff'));
    const cffVersion = /^version: "?([^"\n]+)"?$/m.exec(cff)?.[1];
    const cffDate = /^date-released: "?([^"\n]+)"?$/m.exec(cff)?.[1];
    const got = [data.version, data.generated, pkg.version, lock.version, lock.packages?.['']?.version, cffVersion, cffDate];
    const want = [opts.version, date, opts.version, opts.version, opts.version, opts.version, date];
    step('read-back', got.every((g, i) => g === want[i]),
      `providers.json ${data.version} / generated ${data.generated}; package.json ${pkg.version}; package-lock.json ${lock.version} / ${lock.packages?.['']?.version}; CITATION.cff ${cffVersion} / ${cffDate}${got.every((g, i) => g === want[i]) ? '' : ` (expected ${opts.version} and ${date})`}`);

    // The notes, from the section as committed.
    ({ notes } = buildNotes({ version: opts.version, from: ctx.from, body: changelogSection(read(clPath), opts.version).body }));
    const noteProblems = notesProblems(notes, { allowPlaceholders: true });
    const { verify } = splitVerify(notes);
    const placeholders = PLACEHOLDERS.every((p) => verify.split(`{{${p}}}`).length === 2);
    step('release notes', noteProblems.length === 0 && placeholders, noteProblems.length ? noteProblems.join(' | ') : `${notes.length} characters; ### Verify keeps ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')} for the draft job`);
  } catch (error) {
    if (!(error instanceof Stop)) print(`  STOP ${String(error.message || error).split('\n')[0]}`);
    print(`STOP. Nothing was pushed. The checkout is ${opts.dryRun ? 'detached' : `on ${branch}`}; return with \`git reset -q --hard && git clean -fdq && git switch ${startRef}\`${opts.dryRun ? '' : ` and \`git branch -D ${branch}\``}.`);
    return 1;
  }

  const body = prBody({ version: opts.version, reason: opts.reason, ok: ctx.okText, title, checklist, notes });
  const parsed = parsePrBody(body, opts.version); // the same parse as the draft job: fails here, not after the merge
  if (parsed.title !== title || parsed.reason !== opts.reason) throw new Error('the body does not parse back to its own title and reason');

  if (opts.dryRun) {
    print('\n----- pull request body (dry run, not opened) -----\n');
    print(body);
    print('----- end of body -----');
    const notGo = checklist.filter((c) => c.ok === false);
    print(notGo.length
      ? `Dry run with --keep-going: a real run would STOP at "${notGo[0].label}". Nothing was pushed.`
      : 'Dry run: nothing was pushed.');
    print(`HEAD is the release commit ${commit} (detached). Return with \`git switch ${startRef}\`.`);
    return notGo.length ? 1 : 0;
  }

  const push = sh('git', ['push', '-u', 'origin', branch]);
  if (push.status !== 0) { print(`STOP git push: ${tail(push.out, 3)}`); return 1; }
  const file = tmpFile('body.md');
  writeFileSync(file, body);
  const pr = JSON.parse(gh(['api', '-X', 'POST', `repos/${repo}/pulls`, '-f', `title=${releasePrTitle(opts.version)}`, '-f', `head=${branch}`, '-f', 'base=main', '-F', 'draft=false', '-F', `body=@${file}`]));
  print(`Opened ${pr.html_url} (ready for review).`);
  const milestones = JSON.parse(gh(['api', `repos/${repo}/milestones?state=open&per_page=100`]));
  const milestone = milestones.find((m) => m.title === tag);
  if (milestone) {
    gh(['api', '-X', 'PATCH', `repos/${repo}/issues/${pr.number}`, '-F', `milestone=${milestone.number}`]);
    print(`In milestone ${tag}.`);
  }
  print('Next: the maintainer merges it (merge queue held until the tag exists); Tag release then tags it and creates the draft release.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = run(process.argv.slice(2)); }
  catch (error) { console.error(`release:pr: ${error.message}`); process.exitCode = 1; }
}
