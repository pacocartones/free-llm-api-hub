// Opens a GitHub issue with an issue type. Shared by the routines that publish an issue
// (scripts/monthly-checks.mjs, scripts/monthly-issues.mjs, scripts/source-watch.mjs).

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
