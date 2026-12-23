// slug.mjs — the kebab-case identifier rule shared by the dataset checks.
//
// data/schema.json enforces the same rule on the providers; the checks of the companion files read it from here.
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
