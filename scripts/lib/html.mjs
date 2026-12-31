// html.mjs — the HTML escaper, in one place. Every script that writes HTML imports it from here.
//
// It escapes & < > " and ', so the result is safe in text and in attribute values with either quote. null and undefined
// become the empty string, anything else String(value), and `&` goes first so no entity is escaped twice.

export const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
