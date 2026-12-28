import { referenceNotes } from './reference-copy.mjs';

// Keep this adapter self-contained for the online design and the offline
// bundle. Its result is a display model, never a replacement database export.
export function referenceView(catalog, notes, legacyTags) {
  const ensure = ok => { if (!ok) throw Error('Invalid reference data'); };
  const pick = (object, keys) => Object.fromEntries(
    keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]),
  );
  const valuations = catalog.factValuations;
  const legacy = !Object.hasOwn(catalog, 'factValuations');
  if (legacy) ensure(legacyTags);
  else ensure(valuations && typeof valuations === 'object' && !Array.isArray(valuations));
  const facts = new Set();
  const cases = new Map();
  for (const item of Object.values(catalog.items)) {
    item.assessments.forEach((a, index) => {
      ensure(a.scope.entity === item.id && !cases.has(a.id));
      cases.set(a.id, { owner: item.id, key: item.id + ':' + (index + 1) });
    });
  }

  function caseKey(subject, id) {
    const row = cases.get(id);
    ensure(row && row.owner === subject);
    return row.key;
  }

  function assessment(a) {
    const id = caseKey(a.scope.entity, a.id);
    const note = notes[id] || {};
    const basis = new Set([...a.basis, ...(a.binding_basis || [])]);
    const cited = new Set(a.citations.map(t => t.fact));
    ensure(basis.size && basis.size === cited.size);
    const citations = a.citations.map((ref, index) => {
      ensure(basis.has(ref.fact) && catalog.sources[ref.source]);
      facts.add(ref.fact);
      if (!legacy) ensure(Object.hasOwn(valuations, ref.fact));
      const valuation = legacy ? legacyTags[id]?.[index] ?? null : valuations[ref.fact];
      ensure([null, 'project-inference', 'source-estimate'].includes(valuation));
      return { ...pick(ref, ['source', 'passage']), valuation };
    });
    return {
      id,
      ...pick(a, ['scope', 'status', 'question', 'resolution_needed']),
      ...(note.boundary && { boundary: note.boundary }),
      reason: note.reason ?? a.reason,
      citations,
    };
  }

  function related(row) {
    return {
      ...pick(row, ['subject', 'via']),
      assessmentId: caseKey(row.subject, row.assessmentId),
    };
  }

  function project(item) {
    const out = pick(item, [
      'id', 'dimension', 'group', 'entityId', 'kind', 'name', 'displayName', 'aliases',
      'usedBy', 'sourceIds', 'outcomes', 'summary', 'assessmentNote', 'assessmentState',
      'searchTerms', 'specificationStatus', 'exchange',
    ]);
    out.identifiers = item.identifiers.map(row => pick(row, [
      'namespace', 'value', 'fieldLabel', 'origin', 'declared', 'sourceIds',
    ]));
    out.components = item.components.map(row => pick(row, [
      'target', 'role', 'selection', 'sourceIds', 'origin', 'context', 'namespace', 'value', 'declared',
    ]));
    out.assessments = item.assessments.map(assessment);
    if (item.paymentGuide) out.paymentGuide = pick(item.paymentGuide, ['operation', 'checks', 'boundary', 'sourceIds']);
    if (item.registration) out.registration = pick(item.registration, ['statement', 'sourceIds']);
    if (item.scenarioLabels) {
      out.scenarioLabels = Object.fromEntries(Object.entries(item.scenarioLabels)
        .map(([id, text]) => [caseKey(item.id, id), text]));
    }
    if (item.relatedAssessments) out.relatedAssessments = item.relatedAssessments.map(related);
    // This is an ordered route through public entities, independent of the
    // database derivation of a decision. Preserve it for the curve diagrams.
    if (item.curveApplications) out.curveApplications = item.curveApplications.map(row => ({
      ...pick(row, ['category', 'title', 'path', 'selected', 'role']),
      ...related(row),
    }));
    return out;
  }

  const items = Object.fromEntries(Object.entries(catalog.items).map(([key, item]) => [key, project(item)]));
  if (!legacy) ensure(Object.keys(valuations).length === facts.size);
  return {
    view: 'reference',
    ...pick(catalog, ['formatVersion', 'language', 'audience', 'snapshot', 'dimensions', 'sources']),
    items,
  };
}

export function buildReferenceView(catalog) {
  return referenceView(catalog, referenceNotes(catalog));
}
