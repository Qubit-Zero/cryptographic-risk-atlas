import { isDeepStrictEqual } from 'node:util';
import { readBaseline } from './baseline.mjs';
import { connectRows, readRegistry, selectors } from './iana.mjs';

const ordered = items => [...new Set(items)].sort();

// A candidate for review is not a change to a published assessment. Retain
// the facts used by a projection, including those used only along its path.
export function sourceImpact(atlas, source, { catalog, owners } = {}) {
  const usage = atlas.evidence_usage[source];
  if (!usage || !Object.hasOwn(atlas.evidence_usage, source)) throw Error('Unknown evidence: ' + source);
  const relevant = new Set(usage.facts);
  const direct = atlas.entities.flatMap(entity => {
    if (owners && !owners.has(entity.id)) return [];
    return entity.facts.filter(f => relevant.has(f.id));
  });
  const facts = new Set(direct.map(f => f.id));
  const cases = new Set([...usage.decisions, ...usage.projections]);
  const matched = [...atlas.decisions, ...atlas.projections].filter(a =>
    cases.has(a.id) && a.citations.some(c => c.source === source && facts.has(c.fact)));
  const ids = new Set(matched.map(a => a.id));
  const subjects = new Set([...direct, ...matched].map(row => row.scope.entity));
  const links = Object.values(catalog?.items ?? {});
  const parameterFacts = (atlas.bindings ?? []).flatMap(binding =>
    Object.entries(binding.parameters).filter(([, p]) => facts.has(p.fact))
      .map(([name, p]) => ({ binding: binding.id, owner: binding.scope.entity, name, fact: p.fact })));
  const bindings = new Set(parameterFacts.map(p => p.binding));
  for (const binding of atlas.bindings ?? []) {
    if (binding.binding_facts.some(f => facts.has(f))) bindings.add(binding.id);
  }
  const uses = matched.map(row => ({
    assessment: row.id, scope: row.scope,
    facts: ordered(row.citations.filter(c => c.source === source && facts.has(c.fact)).map(c => c.fact)),
  }));
  const identifiers = atlas.entities.flatMap(t => t.identifiers
    .filter(row => row.facts.some(id => facts.has(id)))
    .map(row => ({ entity: t.id, namespace: row.namespace, value: row.value })));
  const references = links.filter(item => [...item.curveApplications ?? [], ...item.relatedAssessments ?? []]
    .some(row => ids.has(row.assessmentId)));
  const components = links.filter(item => item.components.some(row => subjects.has(row.target)));
  const mappings = components.filter(t => t.dimension === 'libraries').flatMap(t => t.components
    .filter(row => subjects.has(row.target))
    .map(row => ({ library: t.id, namespace: row.namespace, value: row.value, target: row.target })));
  return {
    facts: ordered(facts), identifiers, bindings: ordered(bindings), parameterFacts, uses,
    decisions: ordered(usage.decisions.filter(id => ids.has(id))),
    projections: ordered(usage.projections.filter(id => ids.has(id))),
    subjects: ordered(subjects),
    ...(catalog && { website: {
      entries: ordered(links.filter(t => subjects.has(t.id)).map(t => t.id)),
      cases: ordered(links.flatMap(t => t.assessments.filter(a => ids.has(a.id)).map(a => a.id))),
      references: ordered(references.map(t => t.id)),
      componentParents: ordered(components.map(t => t.id)), mappings,
    } }),
  };
}

// Keep nested reference attributes, row dates and changes of type. A new
// document timestamp, by itself, cannot establish that a cited field changed.
export function changedFields(before, after, path = []) {
  if (isDeepStrictEqual(before, after)) return [];
  if (before && after && typeof before === 'object' && typeof after === 'object' &&
      Array.isArray(before) === Array.isArray(after)) {
    return ordered([...Object.keys(before), ...Object.keys(after)]).flatMap(key =>
      changedFields(before[key], after[key], [...path, key]));
  }
  return [{ path, before: before ?? null, after: after ?? null }];
}

function review(atlas, catalog, watch, code) {
  const owners = new Set();
  const ambiguous = [];
  for (const [id, codes] of watch.byEntity) {
    if (codes.size !== 1) ambiguous.push(id);
    if (codes.has(code) || codes.size !== 1) owners.add(id);
  }
  // A table-level reference can be more precise than the entity identifiers.
  // When attribution is ambiguous, widen the review rather than silently drop it.
  const entireSource = code === null || !owners.size;
  return {
    evidence: watch.source.id,
    scope: entireSource ? 'evidence' : 'row',
    ambiguous: ordered(ambiguous),
    impact: sourceImpact(atlas, watch.source.id, { catalog, owners: entireSource ? undefined : owners }),
  };
}

function dateDifferences(source, row) {
  if (!row) return [];
  const dates = [['source_published_at', '@_date'], ['source_updated_at', '@_updated']];
  return dates.filter(([field, key]) => source[field] && source[field] !== row[key])
    .map(([field, key]) => ({ field, recorded: source[field], observed: row[key] ?? null }));
}

export function compareRegistries(atlas, beforeBytes, afterBytes, catalog) {
  const saved = beforeBytes.toString('utf8', 0, 64).trimStart().startsWith('{');
  const before = saved ? readBaseline(atlas, beforeBytes) : readRegistry(beforeBytes);
  const comparable = before.compareValue ?? ((previous, value) => value);
  const after = readRegistry(afterBytes);
  if (before.registry !== after.registry) throw Error('Different IANA registries');
  const watches = selectors(atlas, before.registry);
  const changes = [], issues = [], discovery = [], watched = [];
  for (const [table, group] of Map.groupBy(watches, w => w.table)) {
    const old = before.table(table);
    const current = after.table(table);
    const all = ordered([...old.rows.keys(), ...current.rows.keys()]);
    const available = new Set(all);
    const connected = group.map(w => connectRows(atlas, w, available));
    const meta = changedFields(old.metadata, comparable(old.metadata, current.metadata));
    if (meta.length) {
      changes.push({ table, code: null, type: 'table', fields: meta,
        review: connected.map(w => review(atlas, catalog, w, null)) });
    }
    for (const watch of connected) {
      if (!watch.codes.size || [...watch.byEntity.values()].some(codes => codes.size !== 1)) {
        issues.push({ table, reason: 'unresolved locator', review: review(atlas, catalog, watch, null) });
      }
      for (const code of watch.codes) {
        const row = current.rows.get(code);
        watched.push({ table, code, evidence: watch.source.id });
        if (!row && !old.rows.has(code)) {
          issues.push({ table, code, reason: 'cited row missing in both inputs', review: review(atlas, catalog, watch, code) });
        }
        const dates = dateDifferences(watch.source, row);
        if (dates.length) issues.push({ table, code, reason: 'cited date differs', dates, review: review(atlas, catalog, watch, code) });
      }
    }
    for (const code of all) {
      const previous = old.rows.get(code), row = current.rows.get(code);
      const fields = changedFields(previous, comparable(previous, row));
      if (!fields.length) continue;
      const type = !previous ? 'added' : !row ? 'removed' : 'changed';
      const affected = connected.filter(w => w.codes.has(code));
      if (!affected.length) discovery.push({ table, code, type });
      else changes.push({ table, code, type, fields, review: affected.map(w => review(atlas, catalog, w, code)) });
    }
  }
  const status = issues.length || changes.length ? 'review-required' : discovery.length ? 'discovery'
    : before.sha256 === after.sha256 ? 'unchanged' : 'watched-rows-unchanged';
  return {
    registry: before.registry, status, comparison: saved ? 'field-digests' : 'field-values',
    before: { digest: before.sha256, registryUpdated: before.updated },
    after: { digest: after.sha256, registryUpdated: after.updated },
    evidenceRecords: watches.length, rows: new Set(watched.map(w => JSON.stringify([w.table, w.code]))).size,
    watched, changes, issues, discovery,
  };
}
