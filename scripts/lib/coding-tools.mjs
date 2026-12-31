// coding-tools.mjs — the "Free AI coding tools" section (data/coding-tools.json); its rules are in claim-section.mjs.
import { claimSectionErrors } from './claim-section.mjs';

export const CLAIM_FIELDS = ['free_access', 'limits', 'card_required', 'commercial_use', 'expires', 'trains_on_code'];
export const KINDS = ['ide-extension', 'editor', 'cli'];

export const codingToolsErrors = (section, providerSlugs) =>
  claimSectionErrors(section, providerSlugs, { name: 'coding-tools', owner: 'tool', claimFields: CLAIM_FIELDS, kinds: KINDS });
