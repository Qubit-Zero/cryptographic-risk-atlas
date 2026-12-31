import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

export const project = 'https://csrc.nist.gov/projects/crypto-transitions';
export const news = 'https://csrc.nist.gov/Projects/crypto-transitions/news';
export const timetable = project + '/timelines';
const root = 'https://csrc.nist.gov/csrc/media/Projects/crypto-transitions/data/crypto-status';
export const exportsByType = {
  json: root + '.json', csv: root + '.csv', filtered: root + '-transitions.csv', schema: root + '.schema.json',
};

// Use the reviewed algorithm anchors for date changes. For any other change
// retain full-document impact, including shared terminology and exceptions.
export function affectedTimelines(job, changes) {
  if (job?.url !== timetable || !changes.length ||
      !changes.every(({ path }) => path?.[0] === 'metadata' && path[1] === 'active' && path.length === 3)) return;
  const ids = new Set(changes.map(({ path }) => path[2].split('/')[0]));
  const entries = job.refs.filter(ref => ids.has(new URL(ref.url).hash.slice(1)));
  if (new Set(entries.map(ref => new URL(ref.url).hash)).size === ids.size) return entries;
}

// Only compile the reviewed schema. Never resolve a publisher-supplied $ref over the network.
const approvedSchema = '016a4ed5b336eb2bce2febb1f8939028e2f96d5540a4b04ecb435375543fd8dd';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function validateCatalog(bundle) {
  if (digest(bundle.schema) !== approvedSchema) throw Error('Review the new NIST transition schema');
  const catalog = JSON.parse(bundle.json);
  const ajv = new Ajv({ strict: false, ownProperties: true });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(bundle.schema));
  if (catalog.schema_version !== '0.3.0' || catalog.dataset?.build_mode !== 'published' || !validate(catalog)) {
    throw Error('Invalid or unpublished NIST transition catalog');
  }
  return catalog.dataset.version;
}

// A single observation joins the five original files. No partial bundle can
// replace the last complete comparison point, including on a calendar change.
export async function transitions(get, date, extract) {
  const bundle = { date, url: timetable, links: Object.values(exportsByType) };
  const files = {};
  for (const [kind, url] of Object.entries({ html: timetable, ...exportsByType })) {
    const source = await get(url);
    if (source.url !== url || !source.bytes.length || source.bytes.length > 4 * 1024 * 1024) {
      throw Error('Missing, redirected or oversized NIST transition input: ' + url);
    }
    bundle[kind] = new TextDecoder('utf-8', { fatal: true }).decode(source.bytes);
    files[url] = { url, type: kind === 'filtered' ? 'csv' : kind, sha256: digest(source.bytes) };
  }
  const version = validateCatalog(bundle);
  const rows = await extract(Buffer.from(JSON.stringify(bundle)), 'transitions');
  for (const [kind, url] of Object.entries(exportsByType)) {
    if (kind === 'schema') files[url].units = { schema: files[url].sha256 };
    else files[url].units = kind === 'json' ? rows.units : rows[kind];
  }
  files[timetable].units = rows.html;
  files[timetable].publications = [];
  // Keep the effective status outside the byte cache. The same publication
  // can change policy at midnight without any file changing.
  return { files, metadata: { version, active: rows.active } };
}
