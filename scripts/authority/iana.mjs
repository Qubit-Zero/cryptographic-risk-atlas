import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
  processEntities: false,
  isArray: name => name === 'registry' || name === 'record',
});

function unique(map, key, value) {
  if (typeof key !== 'string' || !key.trim() || map.has(key)) {
    throw Error('Missing or ambiguous registry key: ' + key);
  }
  map.set(key, value);
}

// Compare values as strings. Code points, OID suffixes and leading zeros
// have meaning within a particular registry, not across an entire feed.
export function readRegistry(bytes) {
  if (bytes.length > 16 * 1024 * 1024) throw Error('Registry exceeds size limit');
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw Error('Invalid registry XML or unsupported declaration');
  }
  const document = parser.parse(xml);
  const [root] = document.registry ?? [];
  if (document.registry?.length !== 1 || root['@_xmlns'] !== 'http://www.iana.org/assignments' ||
      !root['@_id'] || !root.registry?.length) throw Error('Expected an IANA registry');
  const tables = new Map();
  function visit(table, depth) {
    if (depth > 24) throw Error('Unexpected registry nesting');
    unique(tables, table['@_id'], table);
    for (const child of table.registry ?? []) visit(child, depth + 1);
  }
  visit(root, 0);
  return {
    registry: root['@_id'],
    updated: root.updated ?? null,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    table(id) {
      const table = tables.get(id);
      if (!table?.record?.length) throw Error('Missing or empty subregistry: ' + id);
      const { record, registry, updated, ...metadata } = table;
      const rows = new Map();
      for (const row of record) unique(rows, row.value, row);
      return { metadata, updated: updated ?? null, rows };
    },
  };
}

// A shared download can contain individually cited rows. Only narrow a review
// when every locator is explicit and the changes agree with the adapter.
export function affectedRegistryRows(job, { changes, affected }) {
  if (job?.type !== 'iana' || affected.some(r => r.scope !== 'row' || r.ambiguous?.length)) return;
  const rows = changes.filter(c => !c.discovery);
  if (!rows.length || rows.some(c => !c.table || !c.code || c.type === 'table')) return;
  const targets = new Set();
  const found = new Set();
  for (const ref of job.refs) {
    const exact = ref.locator.match(/^registry\[@id="([^"]+)"\]\/record\[value="([^"]+)"\](?:,|$)/);
    if (!exact || ref.locator.includes(']/record[', exact[0].length)) return;
    for (const change of rows) {
      if (change.table !== exact[1] || change.code !== exact[2]) continue;
      targets.add(ref.id);
      found.add(change);
    }
  }
  if (found.size === rows.length) return targets;
}

export function selectors(atlas, registry) {
  const watches = [];
  for (const source of atlas.evidence) {
    const url = new URL(source.url);
    if (url.origin !== 'https://www.iana.org' || !url.pathname.startsWith('/assignments/' + registry + '/')) continue;
    const csv = url.pathname.endsWith('.csv') && url.pathname.split('/').at(-1).slice(0, -4);
    const table = source.locator.match(/registry\[@id="([^"]+)"\]/)?.[1] || url.hash.slice(1) || csv;
    if (!table) throw Error('Unresolved IANA locator: ' + source.id);
    const values = [...source.locator.matchAll(/\bvalue="([^"]+)"/g)].map(m => m[1]);
    watches.push({ source, table, values });
  }
  if (!watches.length) throw Error('No Atlas evidence matches the registry: ' + registry);
  // A defining RFC may own the identifier fact while IANA supplies a separate
  // registration fact. Learn the namespace from the same subtable only.
  const byTable = Map.groupBy(watches, w => w.table);
  for (const group of byTable.values()) {
    const known = new Set(group.flatMap(w => atlas.evidence_usage[w.source.id].facts));
    const namespaces = new Set(atlas.entities.flatMap(e => e.identifiers)
      .filter(key => key.facts.some(id => known.has(id))).map(key => key.namespace));
    for (const watch of group) watch.namespaces = namespaces;
  }
  return watches;
}

// Older locators can name a whole table or several rows in prose. Only use
// identifiers tied to that evidence, and retain uncertainty for other owners.
export function connectRows(atlas, watch, availableKeys) {
  const { source, table, values } = watch;
  const usage = atlas.evidence_usage[source.id];
  const affected = new Set(usage.facts);
  const codes = new Set(values);
  const byEntity = new Map();
  const oidPrefix = table.startsWith('smi-numbers-') ? table.slice('smi-numbers-'.length) + '.' : null;
  for (const entity of atlas.entities) {
    if (!entity.facts.some(f => affected.has(f.id))) continue;
    const matches = new Set(values.length === 1 ? values : []);
    for (const identifier of entity.identifiers) {
      if (!watch.namespaces.has(identifier.namespace)) continue;
      let code = identifier.value;
      if (oidPrefix && code.startsWith(oidPrefix)) code = code.slice(oidPrefix.length);
      if (values.length ? codes.has(code) : availableKeys.has(code)) {
        matches.add(code);
        codes.add(code);
      }
    }
    byEntity.set(entity.id, matches);
  }
  return { ...watch, codes, byEntity };
}
