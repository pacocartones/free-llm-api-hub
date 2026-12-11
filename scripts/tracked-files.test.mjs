import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { linkDir } from './lib/private-tree.mjs';
import { join } from 'node:path';
import { makeTmpDir } from './lib/tmp.mjs';
import { trackedFilesOnDisk } from './lib/tracked-files.mjs';

test('trackedFilesOnDisk skips a tracked file deleted but not yet staged (as after release:prepare)', () => {
  const dir = makeTmpDir('tracked-files-');
  try {
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    mkdirSync(join(dir, 'changes', 'unreleased'), { recursive: true });
    writeFileSync(join(dir, 'README.md'), '# Test\n');
    writeFileSync(join(dir, 'changes', 'unreleased', 'fragment.md'), '### Added\n\n- Something.\n');
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'init');
    rmSync(join(dir, 'changes', 'unreleased', 'fragment.md'));

    assert.match(git('ls-files'), /changes\/unreleased\/fragment\.md/, 'the index still lists the unstaged deletion');
    assert.deepEqual(trackedFilesOnDisk(dir), ['README.md']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A tracked path that is a directory on disk is skipped, not read (EISDIR in the mailbox guard of repo-guards.test.mjs).
// Two ways it happens: a symlink to a directory got staged (a node_modules link, recorded with mode 120000), or a path
// that was a tracked file is now a directory. The link is a junction where symlinks need privileges (Windows), or a copy
// where no link can be made: either way a directory sits at a tracked path.
test('trackedFilesOnDisk skips a tracked symlink to a directory and a tracked path that is now a directory', () => {
  const dir = makeTmpDir('tracked-files-');
  try {
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    mkdirSync(join(dir, 'modules', 'pkg'), { recursive: true });
    writeFileSync(join(dir, 'modules', 'pkg', 'index.js'), 'export default 1;\n');
    writeFileSync(join(dir, 'README.md'), '# Test\n');
    writeFileSync(join(dir, 'was-a-file'), 'one\n');
    git('add', '--', 'README.md', 'was-a-file', 'modules/pkg/index.js');
    // Stage node_modules as a symlink entry without asking git to read the link, so the test does not depend on how
    // the platform makes it.
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: 'modules', encoding: 'utf8' }).trim();
    git('update-index', '--add', '--cacheinfo', `120000,${blob},node_modules`);
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'init');
    linkDir(join(dir, 'modules'), join(dir, 'node_modules'));
    rmSync(join(dir, 'was-a-file'));
    mkdirSync(join(dir, 'was-a-file'));

    const listed = git('ls-files').split('\n');
    assert.ok(listed.includes('node_modules') && listed.includes('was-a-file'), 'the index still lists both paths');
    assert.deepEqual(trackedFilesOnDisk(dir).sort(), ['README.md', 'modules/pkg/index.js']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
