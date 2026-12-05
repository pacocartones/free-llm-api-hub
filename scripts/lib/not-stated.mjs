// not-stated.mjs — the one wording for a value the dataset does not hold.
//
// null (or absent, or empty) means the provider's pages do not say it, or nobody has recorded it yet. It never
// means "no" or "0". The README and the other text this repository writes show it as "not stated"; JSON keeps null
// and the machine reasons of field_checks (`source_silent`, `needs_account`, `sources_disagree`) stay as they are.
// A reason, when one is recorded, follows the words: "not stated in the provider's docs (checked 24 Nov 2026)".
//
// "—" is kept only for a cell that does not apply (no count to show), never for a missing value.

export const NOT_STATED = 'not stated';
