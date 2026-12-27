// Opens a GitHub issue with an issue type. Shared by the routines that publish an issue
// (scripts/monthly-checks.mjs, scripts/monthly-issues.mjs, scripts/source-watch.mjs).
import { spawnSync } from 'node:child_process';

/** Runs gh with `input` on stdin and returns its output, trimmed; a non-zero exit throws with what gh printed. */
export const gh = (args, input) => {
  const r = spawnSync('gh', args, { encoding: 'utf8', input });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
};

/**
 * Opens the issue with its type (Task by default) and labels. `gh issue create` cannot set a type, so this goes through the
 * REST API; GitHub drops `type` silently when the token has no push access, which only prints a warning.
 */
export function openIssue(runGh, { repo, title, body, type = 'Task', labels = [] }, warn = console.warn) {
  const out = runGh(['api', '-X', 'POST', `repos/${repo}/issues`, '-f', `title=${title}`, '-F', 'body=@-', '-f', `type=${type}`,
    ...labels.flatMap((l) => ['-f', `labels[]=${l}`])], body);
  let created;
  try { created = JSON.parse(out); } catch { created = null; }
  if (!created || !Number.isInteger(created.number)) throw new Error('Issue create returned no issue number');
  const got = created.type?.name;
  if (got !== type) warn(`Warning: issue #${created.number} (${title}) was opened without the type ${type}${got ? ` (it has ${got})` : ''}; the token may not be allowed to set issue types.`);
  return created.number;
}
