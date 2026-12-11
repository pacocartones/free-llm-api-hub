// private-tree.mjs — a private copy of the repository tree for the test files that run the build.
//
// scripts/dataset.mjs removes and recreates dist/dataset/ and rewrites derived-fingerprints.json, and `node --test` runs
// the test files in parallel processes. Two builds on the same tree collide on a directory the other is writing
// (ENOTEMPTY in CI). A test file that builds works on its own copy instead: the working tree with its history (the build
// mines the git log), node_modules linked, made once per process and removed when the process exits (see tmp.mjs).
// Nothing it builds lands in the tree of the repository.
//
// node_modules is linked as a junction: on Windows a directory symlink needs Developer Mode or an administrator
// (EPERM otherwise, see #783) and a junction needs neither; elsewhere the type is ignored and it is a plain symlink.
// Where even a junction cannot be made (a network or FAT drive), the copy gets its own copy of node_modules.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { makeTmpDir } from './tmp.mjs';

const copies = new Map();
const CANNOT_LINK = new Set(['EPERM', 'EACCES', 'ENOTSUP', 'EINVAL', 'EXDEV', 'ENOSYS']);

// Links the directory `target` at `path`; copies it when the file system refuses the link. Absolute paths: a junction
// cannot be relative.
export function linkDir(target, path) {
  try {
    symlinkSync(resolve(target), resolve(path), 'junction');
  } catch (err) {
    if (!CANNOT_LINK.has(err.code)) throw err;
    cpSync(target, path, { recursive: true, dereference: true });
  }
}

export function privateTree(root) {
  if (copies.has(root)) return copies.get(root);
  const dir = makeTmpDir('flah-tree-');
  cpSync(root, dir, { recursive: true, filter: (src) => !/(^|[\\/])node_modules([\\/]|$)/.test(src) });
  if (existsSync(join(root, 'node_modules'))) linkDir(join(root, 'node_modules'), join(dir, 'node_modules'));
  // A linked worktree has a .git FILE, not a directory: "gitdir: <path>". The path can be relative to the worktree, and
  // copied as it is it would point elsewhere from the copy, so the build would mine an empty history. Write it absolute.
  // The copy then shares the original's git directory (index, HEAD, refs): inside a copy, never run a git command
  // that writes (add, commit, checkout, reset, stash, rm, mv, update-index, tag, branch), or it changes the checkout of
  // whoever runs the tests.
  const dotGit = join(root, '.git');
  if (existsSync(dotGit) && statSync(dotGit).isFile()) {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, 'utf8'));
    if (m) {
      rmSync(join(dir, '.git'));
      writeFileSync(join(dir, '.git'), `gitdir: ${isAbsolute(m[1]) ? m[1] : resolve(root, m[1])}\n`);
    }
  }
  copies.set(root, dir);
  return dir;
}

const datasets = new Map();

/**
 * dist/dataset/ of the private copy of `root`, built once per process with scripts/dataset.mjs (and --allow-shallow on a
 * shallow clone, where the git-mined files are short but present). Returns the absolute path of the directory.
 */
export function builtDataset(root) {
  const tree = privateTree(root);
  if (datasets.has(tree)) return datasets.get(tree);
  let shallow = false;
  try { shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: tree, encoding: 'utf8' }).trim() === 'true'; } catch { /* no git */ }
  execFileSync(process.execPath, [join(tree, 'scripts/dataset.mjs'), ...(shallow ? ['--allow-shallow'] : [])], { cwd: tree, stdio: 'pipe' });
  const dir = join(tree, 'dist/dataset');
  datasets.set(tree, dir);
  return dir;
}
