import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { attachCatalog } from './authority-diff.mjs';
import { readBaseline } from './authority/baseline.mjs';
import { collector, digest } from './authority/fetch.mjs';
import { inventory } from './authority/inventory.mjs';
import { periodicJobs, periodicUrl } from './authority/periodic.mjs';
import { periodicRequest } from './authority/periodic-request.mjs';
import { runOnce } from './authority/store.mjs';
import { isMain, jsonBytes } from './cli-files.mjs';
import { buildDataset } from './export-data.mjs';
import { assertPublicSnapshot, publicDataset } from './export-public.mjs';

export function prepare({ snapshot, catalogPath, seedPath } = {}) {
  if (Boolean(snapshot) !== Boolean(catalogPath)) throw Error('Supply both --snapshot and --catalog, or neither');
  const bytes = snapshot ? readFileSync(snapshot) : jsonBytes(publicDataset(buildDataset()));
  const atlas = JSON.parse(bytes);
  assertPublicSnapshot(atlas);
  const raw = readFileSync(catalogPath || 'banking-catalog.json');
  const edition = { snapshot: digest(bytes), catalog: digest(raw), adapter: 2 };
  const catalog = attachCatalog(raw, edition.snapshot);
  const jobs = inventory(atlas, catalog);
  if (!['iana', 'rfc', 'draft', 'nist'].every(k => jobs.some(t => t.type === k))) {
    throw Error('Incomplete primary source inventory');
  }
  const seeds = {};
  if (seedPath) {
    for (const job of jobs.filter(t => t.type === 'iana')) {
      const file = readFileSync(join(seedPath, job.id + '.json'));
      if (readBaseline(atlas, file).registry !== job.id) throw Error('Wrong registry seed: ' + job.id);
      seeds[job.id] = JSON.parse(file);
    }
  }
  return { atlas, catalog, edition, jobs, seeds, periodic: periodicJobs(atlas, catalog, jobs) };
}

export function collectors() {
  return { get: collector(), getPeriodic: collector({ request: periodicRequest, resolveUrl: periodicUrl,
    interval: 750, retries: 2, maxWaitMs: 60_000, timeoutMs: 15_000, maxBytes: 16 * 1024 * 1024 }) };
}

export async function check(args, get) {
  const strings = ['state', 'snapshot', 'catalog', 'iana-baselines', 'ack', 'reviewer', 'note'];
  const options = Object.fromEntries(strings.map(name => [name, { type: 'string' }]));
  const { values } = parseArgs({ args, options });
  const review = values.ack || values.note || values.reviewer;
  if (review && !(values.ack && values.note && values.reviewer)) {
    throw Error('Supply --ack, --reviewer and --note together');
  }
  const sources = prepare({ snapshot: values.snapshot, catalogPath: values.catalog, seedPath: values['iana-baselines'] });
  return runOnce({
    ...sources, ...(get ? { get } : collectors()), directory: resolve(values.state || 'dist/authority-monitor'),
    review: review ? { id: values.ack, reviewer: values.reviewer, note: values.note } : undefined,
  });
}

if (isMain(import.meta)) {
  try {
    const result = await check(process.argv.slice(2));
    console.log(JSON.stringify(result));
    process.exitCode = result.exitCode;
  } catch (error) {
    console.error(JSON.stringify({ action: 'failed', exitCode: 1, message: error.message }));
    process.exitCode = 1;
  }
}
