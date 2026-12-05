// sort.mjs — the column comparator of the provider tables, including the
// "Recommended" order (lib/model-groups.mjs sorts the dataset's model groups with it).
//
// Provider fields come from providers.json, which community PRs can edit —
// treat every field as untrusted: comparisons must never throw on null,
// missing keys, or non-numeric values.

export const nameCmp = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The explorer's row comparator. `sortKey` is the th data-key, `sortDir` is
 * 1 for ascending, -1 for descending. Two columns map onto a more useful
 * criterion than their raw field:
 *   - 'verified' sorts by last_verified (YYYY-MM-DD), not the boolean, with
 *     rows that have no date always sinking to the bottom.
 *   - 'free_tier' sorts by the free_type taxonomy (permanent tiers first,
 *     one-time trial credits last), since the free_tier text is free-form
 *     prose and alphabetising it is noise.
 * 'recommended' is the shared order of rules.mjs (recommendedCmp): intent group,
 * flag score, modality, model quality, free_type, name; it ignores sortDir.
 * Every other column sorts by its raw value, with a deterministic name
 * tiebreak for the two mapped columns.
 */
export function comparator(sortKey, sortDir, a, b) {
  if (sortKey === 'recommended') return recommendedCmp(a, b);
  if (sortKey === 'verified') {
    // Sort by last_verified, not the boolean: every verified row would
    // compare equal. Rows without a date always sink to the bottom.
    const vd = (p) => (p.last_verified ? Date.parse(p.last_verified + 'T00:00:00Z') : null);
    const aU = vd(a) === null, bU = vd(b) === null;
    if (aU !== bU) return aU ? 1 : -1;
    if (aU) return nameCmp(a, b);
    const d = vd(a) - vd(b) || nameCmp(a, b);
    return sortDir === 1 ? d : -d;
  }
  if (sortKey === 'free_tier') {
    // "What's free" is free-form prose — alphabetising it is noise. Sort by
    // the free_type taxonomy instead: permanently-free models first, one-time
    // trial credits last, with the name as a stable tiebreak.
    const d = freeTypeRank(a) - freeTypeRank(b) || nameCmp(a, b);
    return sortDir === 1 ? d : -d;
  }
  if (sortKey === 'notes') {
    // The «Needs / not stated» column (key kept as 'notes' so shared URLs and the GA4 sort key stay valid): fewest
    // requirements first, then fewest flags not stated, with the name as a stable tiebreak. A requirement weighs more
    // than a flag not stated. Self-contained, because it is serialised into shared-sort.js.
    const rank = (p) => {
      const tr = p.data_policy && typeof p.data_policy === 'object' ? p.data_policy.trains_on_prompts : undefined;
      const req = (p.card_required === true) + (p.phone_required === true) + (p.commercial_ok === false || p.commercial_ok === 'conditional') + (tr === true);
      const unk = (p.card_required !== true && p.card_required !== false) + (p.phone_required !== true && p.phone_required !== false) +
        (p.commercial_ok !== true && p.commercial_ok !== false && p.commercial_ok !== 'conditional') + (tr !== true && tr !== false);
      return req * 10 + unk;
    };
    const d = rank(a) - rank(b) || nameCmp(a, b);
    return sortDir === 1 ? d : -d;
  }
  let av = a[sortKey], bv = b[sortKey];
  if (typeof av === 'boolean') { av = av ? 1 : 0; bv = bv ? 1 : 0; }
  av = (av ?? ''); bv = (bv ?? '');
  return av < bv ? -sortDir : av > bv ? sortDir : 0;
}

// recommendedCmp (the "Recommended" order, which lives in rules.mjs) and
// freeTypeRank are referenced by name inside comparator.
import { recommendedCmp, freeTypeRank } from './rules.mjs';
