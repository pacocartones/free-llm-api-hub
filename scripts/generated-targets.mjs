#!/usr/bin/env node
// generated-targets.mjs — the files the build writes and that are committed, so the drift gate can compare them.
//
// `npm run build` (scripts/dataset.mjs, then scripts/repo-docs.mjs) writes these and nothing else that git tracks: the
// README regions, collections/, the generated docs, CITATION.cff, the probe report, the root badge and
// derived-fingerprints.json, which pins every file of dist/dataset/ that is neither date-relative nor mined from the git
// log. dist/ itself is ignored, so a change to a file of the dataset shows up through the pins.
//
//   node scripts/generated-targets.mjs              the targets, one line, separated by spaces
//   node scripts/generated-targets.mjs --untracked  generated files the build wrote that are neither committed nor
//                                                   ignored (a new collection nobody ran `git add` on); empty when none
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const STATIC_TARGETS = [
  'README.md', 'collections', 'docs/api.md', 'docs/credit-programs.md', 'docs/comparison-dimensions.md', 'docs/schema.md', 'CITATION.cff', 'data/probe-report.json',
  'badge-verified.json', 'derived-fingerprints.json',
];

// A path the build writes: a target, or a file under a target directory (collections/).
export const isGeneratedOutput = (path) => STATIC_TARGETS.some((target) => path === target || path.startsWith(target + '/'));

export const generatedTargets = () => [...STATIC_TARGETS];

// `-z`: git ends each path with a NUL and writes it as it is. Without it git puts a path with a non-ASCII
// character in quotes ("caf\303\251.md"), which matches no file, and the gate would skip it without a word.
export const parseNul = (out) => out.split('\0').filter(Boolean);
const git = (args) => parseNul(execFileSync('git', args, { encoding: 'utf8' }));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--untracked')) {
    console.log(git(['ls-files', '-z', '--others', '--exclude-standard', '--', ...STATIC_TARGETS]).filter(isGeneratedOutput).join(' '));
  } else {
    console.log(generatedTargets().join(' '));
  }
}
