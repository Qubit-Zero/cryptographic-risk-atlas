import { createHash } from 'node:crypto';
import { connectRows, readRegistry, selectors } from './iana.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const format = 'iana-field-digests-v1';

// Retain field paths and string keys, not the bodies of publisher records.
// Unwatched rows need only a single digest to signal discovery.
function fingerprints(value) {
  if (Array.isArray(value)) return value.map(fingerprints);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, fingerprints(value[k])]));
  }
  return hash(value);
}

export function registryBaseline(atlas, bytes) {
  const feed = readRegistry(bytes);
  const tables = [];
  const groups = Map.groupBy(selectors(atlas, feed.registry), w => w.table);
  for (const [table, group] of groups) {
    const { metadata, rows } = feed.table(table);
    const watched = new Set();
    for (const watch of group) {
      const linked = connectRows(atlas, watch, rows);
      if (!linked.codes.size || [...linked.byEntity.values()].some(codes => codes.size !== 1)) {
        throw Error('Cannot baseline an ambiguous locator: ' + watch.source.id);
      }
      for (const key of linked.codes) {
        if (!rows.has(key)) throw Error('Cannot baseline a missing row: ' + key);
        watched.add(key);
      }
    }
    const records = [...rows].map(([key, value]) => {
      const fields = fingerprints(value);
      return [key, watched.has(key) ? fields : hash(fields)];
    });
    tables.push({ table, metadata: fingerprints(metadata), records });
  }
  const baseline = {
    format, revision: atlas.release.data_revision, registry: feed.registry,
    updated: feed.updated, sha256: feed.sha256, tables,
  };
  return { ...baseline, checksum: hash(baseline) };
}

export function readBaseline(atlas, bytes) {
  const { checksum, ...baseline } = JSON.parse(bytes);
  if (baseline.format !== format || baseline.revision !== atlas.release.data_revision ||
      checksum !== hash(baseline)) throw Error('Corrupt, unsupported or out-of-edition baseline');
  return {
    registry: baseline.registry, updated: baseline.updated, sha256: baseline.sha256,
    table(id) {
      const matches = baseline.tables.filter(t => t.table === id);
      if (matches.length !== 1) throw Error('Unresolved baseline table: ' + id);
      const [{ metadata, records }] = matches;
      const rows = new Map(records);
      if (!rows.size || rows.size !== records.length) throw Error('Ambiguous baseline records: ' + id);
      return { metadata, rows };
    },
    compareValue(oldValue, value) {
      if (value === undefined) return undefined;
      const fields = fingerprints(value);
      return typeof oldValue === 'string' ? hash(fields) : fields;
    },
  };
}
