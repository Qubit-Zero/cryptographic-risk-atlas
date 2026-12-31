import { sourceRecords } from './inventory.mjs';
import { affectedRegistryRows } from './iana.mjs';
import { affectedTimelines } from './transitions.mjs';
import { extraTerms, searchResidue } from './residue.mjs';
import {
  bindingParameterKey, factParameterKey, identifierKey, mappingKey, reviewCondition, statementKinds, versionSensitive,
} from './targets.mjs';

const sorted = items => [...items].sort();
const overlaps = (items, keys) => items?.some(id => keys.has(id));
const locator = ref => ({
  id: ref.id, url: ref.url, locator: ref.locator, status: ref.specification_status ?? null,
  version: ref.document_version ?? ref.version, document: ref.document_id ?? null,
});

function sourceSet(notice, jobs, records) {
  const group = jobs.get(notice.source);
  const direct = new Set(notice.affected.map(row => row.evidence));
  if (!group && !notice.source.startsWith('discovery:')) throw Error('Unknown source group');
  const timelines = affectedTimelines(group, notice.changes);
  const idsByRow = affectedRegistryRows(group, notice);
  if (timelines || idsByRow) {
    const ids = idsByRow ?? new Set(timelines.map(ref => ref.id));
    if (direct.size !== ids.size || [...direct].some(id => !ids.has(id))) {
      throw Error(idsByRow ? 'Mismatched IANA row impact' : 'Mismatched NIST timeline impact');
    }
    return { ids, direct };
  }
  if (group && (group.type !== 'iana' || (!direct.size && notice.changes.some(c => !c.discovery)))) {
    for (const ref of group.refs) direct.add(ref.id);
  }
  const ids = new Set(direct), documents = new Set(), urls = new Set();
  if (!group) {
    for (const change of notice.changes) {
      for (const row of [change.before, change.after]) {
        const groups = [...row?.linkedFrom ?? [], ...(row?.related ?? []).map(n => 'rfc:' + n)];
        for (const key of groups) for (const ref of jobs.get(key)?.refs ?? []) ids.add(ref.id);
      }
    }
  }
  for (const id of ids) {
    const ref = records.get(id);
    if (!ref || (direct.has(id) && !group?.refs.some(row => row.id === id))) throw Error('Unknown affected reference: ' + id);
    if (ref.document_id) documents.add(ref.document_id);
    urls.add(ref.url.split('#')[0]);
  }
  for (const ref of records.values()) {
    if (documents.has(ref.document_id) || urls.has(ref.url.split('#')[0])) ids.add(ref.id);
  }
  return { ids, direct };
}

function dependencies({ atlas, catalog }, refs) {
  const facts = new Set(), entities = new Set(), bindings = new Set(), identifiers = new Set();
  const parameters = new Set(), statements = new Set(), terms = new Set(), coCitations = new Set();
  for (const entity of atlas.entities) {
    for (const fact of entity.facts) {
      if (!overlaps(fact.evidence, refs)) continue;
      facts.add(fact.id);
      entities.add(entity.id);
      for (const id of fact.evidence) if (!refs.has(id)) coCitations.add(id);
      // Index short status phrases as well as technical identifiers.
      for (const phrase of (fact.statement ?? '').split(/[.!?]\s+/)) {
        if (/\b(?:expired|superseded|withdrawn|obsolete|deprecated|replaced)\b/i.test(phrase)) terms.add(phrase);
      }
    }
  }
  for (const entity of atlas.entities) {
    for (const id of entity.identifiers) {
      if (!overlaps(id.facts, facts)) continue;
      identifiers.add(identifierKey(entity.id, id));
      // A short TLS group number also occurs as an unrelated key length.
      if (id.namespace === 'iana.tls-supported-groups' && /^\d{1,3}$/.test(id.value)) {
        for (const label of ['group', 'key_exchange', id.namespace]) terms.add(label + ' ' + id.value);
      } else terms.add(String(id.value));
    }
    for (const kind of statementKinds) {
      for (const [index, item] of (entity[kind] ?? []).entries()) {
        if (overlaps(item.facts, facts)) statements.add([entity.id, kind, index].join('/'));
      }
    }
  }
  for (const value of atlas.parameters) {
    if (facts.has(value.fact)) parameters.add(factParameterKey(value));
  }
  for (const binding of atlas.bindings) {
    if (overlaps(binding.binding_facts, facts)) bindings.add(binding.id);
    for (const [name, value] of Object.entries(binding.parameters)) {
      if (!facts.has(value.fact)) continue;
      bindings.add(binding.id);
      parameters.add(bindingParameterKey(binding.id, name));
    }
  }
  const linked = row => row.citations.some(c => refs.has(c.source)) || overlaps(row.basis, facts);
  const decisions = new Set(atlas.decisions.filter(linked).map(d => d.id));
  const projections = new Set(atlas.projections.filter(p => linked(p) || decisions.has(p.decision) ||
    bindings.has(p.path) || overlaps(p.binding_basis, facts)).map(p => p.id));
  const cases = [...atlas.decisions, ...atlas.projections].filter(d => decisions.has(d.id) || projections.has(d.id));
  const conditions = new Set();
  for (const { id, scope, path } of cases) {
    entities.add(scope.entity);
    if (path) bindings.add(path);
    for (const [key, value] of Object.entries(scope.when ?? {})) {
      if (reviewCondition(key, value)) conditions.add(id + '/' + key);
      if (versionSensitive(key)) {
        terms.add(key);
        if (typeof value === 'string') terms.add(value);
      }
    }
  }
  for (const entity of atlas.entities) {
    if (!entities.has(entity.id)) continue;
    for (const term of [entity.id, entity.name, ...entity.synonyms ?? []]) terms.add(term);
  }
  const entries = new Set(), parents = new Set(), mappings = new Set(), references = new Set();
  const applies = ({ assessmentId }) => decisions.has(assessmentId) || projections.has(assessmentId);
  for (const item of Object.values(catalog.items)) {
    if (entities.has(item.entityId) || entities.has(item.id) ||
        [item, ...item.identifiers, item.registration, item.paymentGuide].some(t => overlaps(t?.sourceIds, refs)) ||
        overlaps(item.paymentGuide?.factIds, facts) ||
        item.assessments.some(a => decisions.has(a.id) || projections.has(a.id) ||
          a.citations.some(c => refs.has(c.source)))) {
      entries.add(item.id);
      for (const term of item.aliases) terms.add(term);
      for (const parent of item.usedBy) parents.add(parent);
    }
    for (const component of item.components) {
      if (!entities.has(component.target) && !overlaps(component.sourceIds, refs) && !overlaps(component.factIds, facts)) continue;
      if (!entities.has(item.entityId) && !entities.has(item.id)) parents.add(item.id);
      mappings.add(mappingKey(item.id, component));
    }
    if ([...item.relatedAssessments ?? [], ...item.curveApplications ?? []].some(applies)) references.add(item.id);
  }
  for (const parent of parents) {
    if (entities.has(parent) || entities.has(catalog.items[parent]?.entityId)) parents.delete(parent);
    else entries.delete(parent);
  }
  return {
    targets: { facts, identifiers, parameters, statements, bindings, decisions, projections, conditions,
      entities, entries, parents, mappings, references },
    terms, coCitations: sorted(coCitations), scopes: cases.map(({ id, scope }) => ({ id, scope })),
  };
}

export function reviewSet(inputs, packet, { terms = {}, files } = {}) {
  const jobs = new Map([...inputs.jobs, ...inputs.periodic].map(job => [job.key, job]));
  const records = sourceRecords(inputs.atlas, inputs.catalog);
  const { report, documents } = packet;
  for (const id of Object.keys(terms)) {
    if (!report.pending.some(row => row.id === id)) throw Error('Terms for unknown alert: ' + id);
  }
  const work = report.pending.map((notice, index) => {
    const { id, key, source, date, url } = notice;
    const { direct, ids } = sourceSet(notice, jobs, records);
    const { targets, scopes, terms: search, coCitations } = dependencies(inputs, ids);
    const sources = sorted(ids).map(k => locator(records.get(k)));
    for (const ref of sources) {
      for (const term of [ref.id, ref.document, ref.url.split('#')[0]]) {
        if (typeof term === 'string' && /[a-z]/i.test(term)) search.add(term);
      }
      if (/(?:draft-[a-z]|RFC\s*\d|FIPS\s*\d|SP\s*\d)/i.test(ref.version)) search.add(ref.version);
    }
    const candidates = new Set();
    for (const change of notice.changes) {
      if (change.replacement) search.add(change.replacement);
      if (change.code) search.add(String(change.code));
      if (change.discovery && change.path?.[2]) search.add(change.path[2]);
      if (change.discovery) candidates.add(change.path?.[2] ?? [change.table, change.code].join('/'));
    }
    for (const term of extraTerms(terms[id] ?? [])) search.add(term);
    const selected = Object.fromEntries(Object.entries({ evidence: ids, ...targets, candidates })
      .map(([kind, values]) => [kind, sorted(values)]));
    const current = documents[source] ?? null;
    // A carried alert's original file cannot be reconstructed from today's download.
    const carried = report.expandedFrom?.pending.includes(id);
    const original = notice.documents ?? notice.registry ?? (!carried && date === report.date && current
      ? { before: null, after: current } : null);
    return {
      id, key, source, date, url, link: '../alerts.json#/pending/' + index, original, current,
      direct: sorted(direct), sources, coCitations, scopes, selected, terms: sorted(search),
    };
  });
  const matches = searchResidue(work.map(item => [item.id, item.terms]), files);
  for (const item of work) {
    item.residue = matches.get(item.id);
    item.selected.files = item.residue.map(hit => hit.path);
    item.selected.alert = [item.id];
  }
  return work;
}
