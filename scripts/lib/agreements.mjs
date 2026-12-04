// agreements.mjs — data/sponsorships.json: every paid relationship of the project, and every relationship without
// money that a reader would want to know about. It is a file apart on purpose.
//
// Rules the code enforces (each has a test):
//  - Nothing paid is in the dataset. A provider record cannot carry the retired `partner` / `partner_note` (the schema allows no extra property), and this
//    file is read by the agreements page and the provider-page disclosure only: not by the score, the API files
//    (/api/v1/), llms.txt, the structured data of a page or the ranking.
//  - The table is computed from the rows. With no row in force it says so in those words; nothing is written by hand.
//  - A relationship without money is a "disclosure": its own label, next to the provider page, never on the podium
//    and never in a table of providers.
//  - Copy that sells (featured, partner, recommended) does not appear in the text of a block or a row.

import { escapeHtml } from './html.mjs';
import { timeHtml } from './dates.mjs';
// The rules of the file are a data module of their own (lib/agreements-data.mjs); they are re-exported here so callers of
// this module keep working.
import { AGREEMENT_TYPES, DISCLOSURE_KINDS, inForce } from './agreements-data.mjs';

export { AGREEMENT_TYPES, DISCLOSURE_KINDS, FORBIDDEN_WORDS, agreementsErrors, inForce } from './agreements-data.mjs';

const date = (s) => (s ? escapeHtml(s) : 'no end date');

/** "Agreements in force": the table, or the one sentence when it is empty. Computed from the rows. */
export function agreementsTableHtml(file, day) {
  const rows = inForce(file, day);
  const head = '<h2 id="agreements">Agreements in force</h2><p>Every paid relationship Free LLM API Hub has today, with its dates and what each side gets. Updated ' + timeHtml(file.generated, escapeHtml) + '.</p>';
  if (!rows.length) return head + '<p class="agreements-empty"><strong>No agreement is in force.</strong> (as of ' + escapeHtml(day) + ')</p>';
  const body = rows.map((a) => '<tr><th scope="row"><a href="' + escapeHtml(a.url) + '" rel="sponsored nofollow noopener">' + escapeHtml(a.company) + '</a></th><td>' + escapeHtml(AGREEMENT_TYPES[a.type]) + '</td><td>' + date(a.since) + '</td><td>' + date(a.until) + '</td><td>' + escapeHtml(a.receives) + '</td><td>' + escapeHtml(a.does_not_receive) + '</td><td>' + escapeHtml(a.data_checked_by) + '</td><td>' + escapeHtml(a.last_review) + '</td></tr>').join('');
  return head + '<div class="table-scroll" role="region" aria-label="Agreements in force" tabindex="0"><table class="agreements"><thead><tr><th scope="col">Company</th><th scope="col">Type</th><th scope="col">Since</th><th scope="col">Until</th><th scope="col">What it receives</th><th scope="col">What it does not receive</th><th scope="col">Who checked its data</th><th scope="col">Last review of this row</th></tr></thead><tbody>' + body + '</tbody></table></div>';
}

/** One labelled block. The label is text, stuck to the block, and the same text is its aria-label. */
export function sponsoredBlockHtml(a) {
  const label = 'Sponsored. Paid placement. Not part of the ranking and not affected by it.';
  if (a.type === 'sponsored_section') {
    return '<section class="sponsored" aria-label="' + escapeHtml(label) + '"><p class="sponsored-label"><strong>Sponsored</strong> Paid placement. Not part of the ranking and not affected by it.</p>' +
      '<p><strong>Sponsored by ' + escapeHtml(a.company) + '.</strong> Written and verified by Free LLM API Hub. ' + escapeHtml(a.company) + ' did not edit the data. ' + escapeHtml(a.company) + (a.company_reviewed_text ? ' did' : ' did not') + ' review this text.</p>' +
      '<p>' + escapeHtml(a.text) + '</p><p><a href="' + escapeHtml(a.url) + '" target="_blank" rel="sponsored nofollow noopener">Go to ' + escapeHtml(a.company) + '</a> (opens in a new tab)</p></section>';
  }
  return '<aside class="sponsored" aria-label="' + escapeHtml(label) + '"><p class="sponsored-label"><strong>Sponsored</strong> Paid placement. Not part of the ranking and not affected by it.</p>' +
    '<p>' + escapeHtml(a.text) + (a.company_wrote_text ? ' <em>(Text written by ' + escapeHtml(a.company) + '.)</em>' : '') + '</p>' +
    '<p><a href="' + escapeHtml(a.url) + '" target="_blank" rel="sponsored nofollow noopener">Go to ' + escapeHtml(a.company) + '</a> (opens in a new tab)</p>' +
    '<p class="sponsored-foot">' + escapeHtml(a.company) + ' paid for this block. It did not edit any data on this site. <a href="/agreements/#agreements">Agreements and policy</a></p></aside>';
}

/** The line for a relationship without money, or '' when the provider has none. Next to the provider page, nowhere else. */
export function disclosureHtml(file, slug) {
  const out = (file?.disclosures ?? []).filter((d) => d.slug === slug).map((d) => {
    const tail = ' It does not change how ' + escapeHtml(d.company) + ' is scored or described.';
    return d.kind === 'personal'
      ? '<p class="disclosure"><strong>Disclosure:</strong> ' + escapeHtml(d.relation) + tail + '</p>'
      : '<p class="disclosure"><strong>Disclosure:</strong> ' + escapeHtml(d.company) + ' gave us ' + DISCLOSURE_KINDS[d.kind] + ' to try its service. No money was paid.' + tail + '</p>';
  });
  return out.join('');
}

/** The public statement, short, for the policy and the foot of the page. */
export const NOT_IN_DATA_SENTENCE = 'Money does not buy a place in the ranking, a score, an order or a change to the data. Paid content stays outside the dataset, the API files and the ranking.';
export const MACHINE_SENTENCE = 'A paid item does not appear in /api/v1/, in llms.txt or in the structured data of a page. If one ever has to appear in a machine-readable place, its first words are “Sponsored”.';
