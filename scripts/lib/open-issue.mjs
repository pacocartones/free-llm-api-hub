// Opens a GitHub issue with the issue type Task. Shared by the routines that publish a tracking issue
// (scripts/monthly-checks.mjs, scripts/source-watch.mjs).

/**
 * Opens the issue with the issue type Task. `gh issue create` cannot set a type, so this goes through the
 * REST API; GitHub drops `type` silently when the token has no push access, which only prints a warning.
 */
export function openIssue(runGh, { repo, title, body }, warn = console.warn) {
  const out = runGh(['api', '-X', 'POST', `repos/${repo}/issues`, '-f', `title=${title}`, '-F', 'body=@-', '-f', 'type=Task'], body);
  let created;
  try { created = JSON.parse(out); } catch { created = null; }
  if (!created || !Number.isInteger(created.number)) throw new Error('Issue create returned no issue number');
  if (!created.type || created.type.name !== 'Task') warn(`Warning: issue #${created.number} (${title}) was opened without the type Task; the token may not be allowed to set issue types.`);
  return created.number;
}
