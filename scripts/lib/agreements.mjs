// agreements.mjs — data/sponsorships.json: every paid relationship of the project, and every relationship without
// money that a reader would want to know about. It is a file apart on purpose.
//
// Rules the code enforces (each has a test):
//  - Nothing paid is in the dataset. A provider record cannot carry the retired `partner` / `partner_note` (the schema
//    allows no extra property), and this repository reads the file only to validate it (validate.mjs): not for the
//    score, the API files (/api/v1/) or the ranking.
//  - A row is in force only inside its dates (inForce).
//  - A relationship without money is a "disclosure" (`disclosures`), with a kind of its own (DISCLOSURE_KINDS).
//  - Copy that sells (featured, partner, recommended) does not appear in the text of a block or a row.

// The rules of the file are a data module of their own (lib/agreements-data.mjs); they are re-exported here so callers of
// this module keep working.
export { AGREEMENT_TYPES, DISCLOSURE_KINDS, FORBIDDEN_WORDS, agreementsErrors, inForce } from './agreements-data.mjs';
