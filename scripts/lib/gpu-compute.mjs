// gpu-compute.mjs — the "Free GPU compute" section (data/gpu-compute.json); its rules are in claim-section.mjs.
import { claimSectionErrors } from './claim-section.mjs';

export const CLAIM_FIELDS = ['gpu_access', 'quota', 'credit_amount', 'expires', 'card_required'];

export const gpuComputeErrors = (section, providerSlugs) =>
  claimSectionErrors(section, providerSlugs, { name: 'gpu-compute', owner: 'provider', claimFields: CLAIM_FIELDS });
