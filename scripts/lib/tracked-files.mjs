// Tracked files that are present in the working tree.
//
// `git ls-files` reads the index, so a file deleted but not yet staged is still listed.
// That is the normal state right after `npm run release:prepare`, which deletes the
// changelog fragments before the release commit. A scan of tracked files skips those
// paths instead of crashing on them; once the deletion is committed they are gone anyway.
//
// Only regular files are kept. A tracked path can also be a directory on disk: a staged symlink to a directory (a
// node_modules link staged by mistake) or a path that was a file and is now a directory. Reading one fails with EISDIR.
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';

const isRegularFile = (path) => {
  try { return lstatSync(path).isFile(); } catch (err) { if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false; throw err; }
};

export function trackedFilesOnDisk(cwd) {
  return execFileSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0').filter(Boolean)
    .filter((rel) => isRegularFile(join(cwd, rel)));
}
