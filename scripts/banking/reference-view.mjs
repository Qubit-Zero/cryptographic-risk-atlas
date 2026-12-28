import { referencePlan } from './reference-policy.mjs';

// Keep this adapter self-contained for the online design and the offline
// bundle. Its result is a display model, never a replacement database export.
export function referenceView(catalog, plan) {
  const ensure = ok => { if (!ok) throw Error('Invalid reference data'); };
  const pick = (object, keys) => Object.fromEntries(
    keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]),
  );
  ensure(catalog.snapshot.sha256 === plan.edition.snapshot);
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
    const note = plan.rows[id];
    ensure(note && note.tags.length === a.citations.length);
    const held = note.tier === 'context';
    const open = a.status === 'to-confirm';
    const qualified = !!a.decision || note.tags.some(Boolean);
    if (held) {
      ensure(!open && ['draft', 'adjudicated'].includes(note.status) && !note.reason);
    } else {
      ensure(note.status === a.status && note.tier === (open ? 'open' : qualified ? 'scoped' : 'direct'));
      ensure(!a.adjudication && (open || catalog.items[a.scope.entity].specificationStatus !== 'draft'));
    }
    const basis = new Set([...a.basis, ...(a.binding_basis || [])]);
    const cited = new Set(a.citations.map(t => t.fact));
    ensure(basis.size && basis.size === cited.size);
    const citations = a.citations.map((ref, index) => {
      ensure(basis.has(ref.fact) && catalog.sources[ref.source]);
      const valuation = note.tags[index];
      ensure([null, 'project-inference', 'source-estimate'].includes(valuation));
      return { ...pick(ref, ['source', 'passage']), valuation };
    });
    return {
      id,
      scope: a.scope,
      tier: note.tier,
      status: note.status,
      ...(a.decision && { mapped: true }),
      ...(!held && pick(a, ['question', 'resolution_needed'])),
      ...(note.boundary && { boundary: note.boundary }),
      ...(!held && { reason: note.reason ?? a.reason }),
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
      'usedBy', 'sourceIds', 'summary', 'assessmentNote', 'assessmentState',
      'searchTerms', 'specificationStatus', 'exchange',
    ]);
    out.identifiers = item.identifiers.map(row => pick(row, [
      'namespace', 'value', 'fieldLabel', 'origin', 'declared', 'sourceIds',
    ]));
    out.components = item.components.map(row => pick(row, [
      'target', 'role', 'selection', 'sourceIds', 'origin', 'context', 'namespace', 'value', 'declared',
    ]));
    out.assessments = item.assessments.map(assessment);
    out.outcomes = [...new Set(out.assessments.map(a => a.status))];
    if (out.assessments.length && out.assessments.every(a => ['context', 'open'].includes(a.tier))) {
      out.assessmentState = out.assessments.some(a => a.tier === 'context') ? 'context' : 'open';
    }
    if (item.paymentGuide) out.paymentGuide = pick(item.paymentGuide, ['operation', 'checks', 'boundary', 'sourceIds']);
    if (item.registration) out.registration = pick(item.registration, ['statement', 'sourceIds']);
    if (item.scenarioLabels) {
      out.scenarioLabels = Object.fromEntries(Object.entries(item.scenarioLabels)
        .map(([id, text]) => [caseKey(item.id, id), text]));
    }
    if (item.relatedAssessments) out.relatedAssessments = item.relatedAssessments.map(related);
    else if (plan.links[item.id]) out.relatedAssessments = plan.links[item.id];
    // This is an ordered route through public entities, independent of the
    // database derivation of a decision. Preserve it for the curve diagrams.
    if (item.curveApplications) out.curveApplications = item.curveApplications.map(row => ({
      ...pick(row, ['category', 'title', 'path', 'selected', 'role']),
      ...related(row),
    }));
    return out;
  }

  const items = Object.fromEntries(Object.entries(catalog.items).map(([key, item]) => [key, project(item)]));
  ensure(cases.size === Object.keys(plan.rows).length);
  return {
    view: 'reference',
    edition: plan.edition,
    ...pick(catalog, ['formatVersion', 'language', 'audience', 'snapshot', 'dimensions', 'sources']),
    items,
  };
}

export function buildReferenceView(catalog, publicBytes) {
  return referenceView(catalog, referencePlan(catalog, publicBytes));
}
