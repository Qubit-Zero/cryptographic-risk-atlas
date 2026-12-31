// Keys are shared by impact tracing and comparison of the two reviewed editions.
// An entity can use the same component for several different roles. A binding and
// a fact can also share a name, even when their parameter records are distinct.
export const mappingKey = (parent, row) => [parent, row.target, row.role, row.namespace, row.value]
  .filter(part => part != null).map(part => encodeURIComponent(part)).join('/');
export const identifierKey = (entity, row) => [entity, row.namespace, row.value].map(encodeURIComponent).join('/');
export const factParameterKey = row => 'fact/' + row.fact + '/' + row.name;
export const bindingParameterKey = (id, name) => 'binding/' + id + '/' + name;
export const statementKinds = ['institutional_stances', 'operational_assumptions', 'notes'];

export const versionSensitive = name => /draft|profile|edition|revision|version/.test(name);
export const reviewCondition = (name, value) => typeof value === 'boolean' ||
  (typeof value === 'string' && versionSensitive(name));

function add(index, key, row) {
  if (index.has(key)) throw Error('Ambiguous review target: ' + key);
  index.set(key, row);
}

export function reviewedRows(atlas, catalog) {
  const byId = records => new Map(records.map(row => [row.id, row]));
  const rows = {
    evidence: byId(atlas.evidence), bindings: byId(atlas.bindings), entities: byId(atlas.entities),
    facts: byId(atlas.entities.flatMap(entity => entity.facts)),
    identifiers: new Map(), statements: new Map(), parameters: new Map(), conditions: new Map(),
    entries: new Map(Object.entries(catalog.items)), mappings: new Map(),
  };
  for (const entity of atlas.entities) {
    for (const row of entity.identifiers) add(rows.identifiers, identifierKey(entity.id, row), row);
    for (const kind of statementKinds) {
      for (const [index, row] of (entity[kind] ?? []).entries()) {
        add(rows.statements, [entity.id, kind, index].join('/'), row);
      }
    }
  }
  for (const row of atlas.parameters) add(rows.parameters, factParameterKey(row), row);
  for (const binding of atlas.bindings) {
    for (const [name, value] of Object.entries(binding.parameters)) {
      add(rows.parameters, bindingParameterKey(binding.id, name), value);
    }
  }
  for (const row of [...atlas.decisions, ...atlas.projections]) {
    for (const [name, value] of Object.entries(row.scope.when ?? {})) {
      if (reviewCondition(name, value)) add(rows.conditions, row.id + '/' + name, value);
    }
  }
  for (const [id, ref] of Object.entries(catalog.sources)) {
    if (!rows.evidence.has(id)) rows.evidence.set(id, ref);
  }
  for (const item of rows.entries.values()) {
    for (const component of item.components) add(rows.mappings, mappingKey(item.id, component), component);
  }
  rows.parents = rows.references = rows.entries;
  return rows;
}
