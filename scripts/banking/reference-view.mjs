import { createHash } from 'node:crypto';
import { jsonBytes } from '../cli-files.mjs';
import { referenceView } from './reference-adapter.mjs';
import { referencePlan } from './reference-policy.mjs';

export { referenceView };

export function buildReferenceView(catalog, publicBytes) {
  return referenceView(catalog, referencePlan(catalog, publicBytes));
}

// Publish the disclosure instructions alongside the exact catalogue they describe.
// The digest covers the final projection, including boundaries and attribution.
export function referenceFiles(catalog, publicBytes) {
  const plan = referencePlan(catalog, publicBytes);
  const view = referenceView(catalog, plan);
  const viewSha256 = createHash('sha256').update(JSON.stringify(view)).digest('hex');
  return {
    'banking-catalog.json': jsonBytes(catalog),
    'reference-plan.json': Buffer.from(JSON.stringify({ version: 1, ...plan, viewSha256 }) + '\n'),
  };
}
