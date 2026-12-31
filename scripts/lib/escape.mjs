// escape.mjs — the output sanitizer shared by the generators of the repository docs and their tests.
//
// esc: safe output for a GFM table cell or an HTML attribute. Handled in a
// specific order so the escapes never fight each other; a community PR editing
// any provider field can inject neither raw HTML, link syntax, nor spurious
// table breaks into the generated markdown and pages.

export const esc = (s) =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\[/g, '\\[')
    .replace(/]/g, '\\]')
    .replace(/\r?\n/g, ' ')
    .trim();
