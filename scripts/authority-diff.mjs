import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { registryBaseline } from './authority/baseline.mjs';
import { compareRegistries, sourceImpact } from './authority/impact.mjs';
import { relatedAssessments } from './banking/related-assessments.mjs';
import { isMain, jsonBytes, writeOutput } from './cli-files.mjs';
import { assertPublicSnapshot } from './export-public.mjs';

export function attachCatalog(bytes, snapshot) {
  if (!bytes) return undefined;
  const catalog = JSON.parse(bytes);
  if (catalog.snapshot.sha256 !== snapshot) throw Error('Catalogue and Atlas editions differ');
  for (const item of Object.values(catalog.items)) {
    item.relatedAssessments ??= relatedAssessments(item, catalog.items);
  }
  return catalog;
}

// Inputs are local files. The report is a review queue, never a source update.
export function authorityReport({ snapshot, catalog, before, after, source, capture }) {
  if (!snapshot || [source, capture, before || after].filter(Boolean).length !== 1 || !!before !== !!after) {
    throw Error('Provide --snapshot and one of --source, --capture or the --before and --after pair');
  }
  const atlas = JSON.parse(snapshot);
  assertPublicSnapshot(atlas);
  if (capture) return registryBaseline(atlas, capture);
  const digest = createHash('sha256').update(snapshot).digest('hex');
  const site = attachCatalog(catalog, digest);
  const result = source
    ? { source, impact: sourceImpact(atlas, source, { catalog: site }) }
    : compareRegistries(atlas, before, after, site);
  return { snapshot: digest, ...result };
}

if (isMain(import.meta)) {
  try {
    const files = ['snapshot', 'catalog', 'before', 'after', 'capture'];
    const options = Object.fromEntries([...files, 'source', 'output'].map(k => [k, { type: 'string' }]));
    const { values } = parseArgs({ options });
    const inputs = Object.fromEntries(files.filter(k => values[k]).map(k => [k, readFileSync(values[k])]));
    const result = authorityReport({ ...inputs, source: values.source });
    writeOutput(jsonBytes(result), values.output);
    if (result.status === 'review-required') process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
