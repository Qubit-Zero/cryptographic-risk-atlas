import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { jsonBytes } from '../cli-files.mjs';
import { assertPublicSnapshot } from '../export-public.mjs';
import { referenceNotes } from './reference-copy.mjs';
import { edition } from './reference-edition.mjs';
import { relatedAssessments } from './related-assessments.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Compare the actual files. The catalogue alone cannot attest to a public
// release, and older catalogues do not carry a fact valuation index.
function publishedFacts(catalog, bytes, edition) {
  if (!bytes || sha256(bytes) !== edition.snapshot || catalog.snapshot.sha256 !== edition.snapshot ||
      sha256(jsonBytes(catalog)) !== edition.catalog) {
    throw Error('Review the Atlas and catalogue edition before publication');
  }
  const atlas = JSON.parse(bytes);
  assertPublicSnapshot(atlas);
  const indexed = Object.hasOwn(catalog, 'factValuations');
  if (indexed && (!catalog.factValuations || typeof catalog.factValuations !== 'object' || Array.isArray(catalog.factValuations))) {
    throw Error('Invalid fact valuation index');
  }
  const entities = new Map(atlas.entities.map(e => [e.id, e]));
  const cases = new Map([...atlas.decisions, ...atlas.projections].map(a => [a.id, a]));
  const owners = Map.groupBy([...cases.values()], a => a.scope.entity);
  const sources = new Map(atlas.evidence.map(s => [s.id, s]));
  const facts = new Map(atlas.entities.flatMap(e => e.facts.map(f => [f.id, f.valuation ?? null])));
  const valuations = Object.create(null);
  const checked = new Set();
  for (const item of Object.values(catalog.items)) {
    const expected = owners.get(item.id) ?? [];
    if (item.assessments.length !== expected.length || new Set(item.assessments.map(a => a.id)).size !== expected.length) {
      throw Error('Incomplete Atlas assessments: ' + item.id);
    }
    for (const a of item.assessments) {
      if (a.scope.entity !== item.id || item.id !== item.entityId || !entities.get(item.id)?.review?.reviewed_at ||
          item.specificationStatus !== entities.get(item.id).specification_status ||
          !isDeepStrictEqual(a, cases.get(a.id))) throw Error('Atlas case mismatch: ' + a.id);
      for (const { fact, source } of a.citations) {
        if (!checked.has(source)) {
          const cited = catalog.sources[source];
          const record = sources.get(source);
          if (!record?.reviewed_at || !cited || ['publisher', 'title', 'url', 'locator'].some(k => cited[k] !== record[k]) ||
              cited.version !== (record.document_version ?? 'Registry reviewed ' + record.reviewed_at.slice(0, 10))) {
            throw Error('Atlas source mismatch: ' + source);
          }
          checked.add(source);
        }
        if (!facts.has(fact) || (indexed && catalog.factValuations[fact] !== facts.get(fact))) {
          throw Error('Unverified Atlas citation: ' + a.id);
        }
        valuations[fact] = facts.get(fact);
      }
    }
  }
  if (indexed && Object.keys(catalog.factValuations).length !== Object.keys(valuations).length) {
    throw Error('Unexpected citation valuation');
  }
  return { valuations, sources, cases, entities };
}

// Apply one policy to an already validated public release. A mapping or an
// estimate changes the attribution, never the grade or its scope.
const criteria = {
  weak: ['R16-A', 'R16-B'],
  'quantum-vulnerable': ['M-QV-001'],
  'quantum-safe': ['M-QS-001'],
};

function disclosure(item, a, tags, { sources, cases, entities }) {
  const base = a.decision ? cases.get(a.decision) : a;
  if (!a.scope.property || !a.scope.use || !a.reason?.trim() || !tags.length ||
      !tags.every(tag => [null, 'project-inference', 'source-estimate'].includes(tag))) {
    throw Error('Missing assessment context: ' + a.id);
  }
  if (a.status === 'to-confirm') return { tier: 'open', status: a.status };
  if (!a.criteria?.length || !a.criteria.every(id => criteria[a.status]?.includes(id))) {
    throw Error('Unsupported assessment criterion: ' + a.id);
  }
  if (item.specificationStatus === 'draft' || entities.get(base.scope.entity).specification_status === 'draft' ||
      a.citations.some(c => sources.get(c.source).specification_status === 'draft')) {
    return { tier: 'context', status: 'draft' };
  }
  if (a.adjudication || base.adjudication) return { tier: 'context', status: 'adjudicated' };
  const qualified = a.decision || tags.some(Boolean);
  return { tier: qualified ? 'scoped' : 'direct', status: a.status };
}

// Older catalogues get valuation metadata and navigation from their own edition.
export function referencePlan(catalog, publicBytes, release = edition) {
  const published = publishedFacts(catalog, publicBytes, release);
  const notes = referenceNotes(catalog, { earlierEdition: !catalog.factValuations });
  const rows = {};
  const links = {};
  for (const item of Object.values(catalog.items)) {
    item.assessments.forEach((a, index) => {
      const key = item.id + ':' + (index + 1);
      const tags = a.citations.map(ref => published.valuations[ref.fact]);
      const level = disclosure(item, a, tags, published);
      const note = notes[key] || {};
      rows[key] = {
        ...level,
        tags,
        ...(note.boundary && { boundary: note.boundary }),
        ...(level.tier !== 'context' && note.reason && { reason: note.reason }),
      };
    });
    // An earlier edition lacks these navigation hints. Resolve them strictly
    // from its own edges and cases, never from the working tree's catalogue.
    if (!item.relatedAssessments) {
      const related = relatedAssessments(item, catalog.items);
      if (related.length) links[item.id] = related.map(({ subject, assessmentId, via }) => {
        const n = catalog.items[subject].assessments.findIndex(a => a.id === assessmentId);
        if (n < 0) throw Error('Unknown public assessment owner');
        return { subject, assessmentId: subject + ':' + (n + 1), ...(via && { via }) };
      });
    }
  }
  return { edition: release, rows, links };
}
