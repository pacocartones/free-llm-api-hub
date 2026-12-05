// html.mjs — the HTML escapers, in one place. Every script that writes HTML imports from here.
//
// All three turn null and undefined into the empty string and anything else into String(value), and always escape `&`
// first so no entity is escaped twice. They differ only in which quote characters they also escape:
//
//   escapeHtml  & < > " '   safe anywhere: text, and attribute values in double or single quotes. The default.
//   escapeAttr  & < > "     text and double-quoted attribute values (every attribute this build writes is double-quoted).
//   escapeText  & < >       text nodes only, e.g. a <pre><code> block whose quotes must stay readable in the source.
//
// escapeAttr and escapeText exist so generated files stay byte-identical to what the older per-file helpers wrote; for new
// code, use escapeHtml.

export const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

export const escapeText = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

export const escapeAttr = (s) => escapeText(s).replace(/"/g, '&quot;');
