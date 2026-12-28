import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { jsonBytes } from '../cli-files.mjs';
import { referenceNotes } from './reference-copy.mjs';
import { edition, selection } from './reference-edition.mjs';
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
  const indexed = Object.hasOwn(catalog, 'factValuations');
  if (indexed && (!catalog.factValuations || typeof catalog.factValuations !== 'object' || Array.isArray(catalog.factValuations))) {
    throw Error('Invalid fact valuation index');
  }
  const entities = new Map(atlas.entities.map(e => [e.id, e]));
  const cases = new Map([...atlas.decisions, ...atlas.projections].map(a => [a.id, a]));
  const sources = new Map(atlas.evidence.map(s => [s.id, s]));
  const facts = new Map(atlas.entities.flatMap(e => e.facts.map(f => [f.id, f.valuation ?? null])));
  const valuations = Object.create(null);
  const checked = new Set();
  for (const item of Object.values(catalog.items)) {
    for (const a of item.assessments) {
      if (item.id !== item.entityId || !entities.get(item.id)?.review?.reviewed_at ||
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
  return { valuations, sources };
}

// Editorial limits on showing an existing verdict. Never assign a verdict here.
// The allowlist is necessary even if all of the exclusion checks pass.
function eligibleForDisplay(item, a, tags, sources) {
  return ['weak', 'quantum-vulnerable', 'quantum-safe'].includes(a.status) &&
    item.specificationStatus !== 'draft' && !a.decision && !a.adjudication &&
    a.scope.entity === item.id && !!a.scope.property && !!a.scope.use && !!a.reason?.trim() &&
    tags.length > 0 && tags.every(t => t === null) &&
    a.citations.every(c => sources.get(c.source).specification_status !== 'draft');
}

// The website uses the checked-in edition and its explicit case list. A new
// edition can be tested against both complete inputs before the change ships.
export function referencePlan(catalog, publicBytes, release = { edition, selection }) {
  const { valuations, sources } = publishedFacts(catalog, publicBytes, release.edition);
  const notes = referenceNotes(catalog, { earlierEdition: !catalog.factValuations });
  const selected = new Set(release.selection);
  if (selected.size !== release.selection.length) throw Error('Duplicate reference selection');
  const rows = {};
  const links = {};
  for (const item of Object.values(catalog.items)) {
    item.assessments.forEach((a, index) => {
      const key = item.id + ':' + (index + 1);
      const tags = a.citations.map(ref => valuations[ref.fact]);
      const featured = selected.delete(a.id);
      if (featured && !eligibleForDisplay(item, a, tags, sources)) {
        throw Error('Revisit the selected assessment: ' + a.id);
      }
      const note = notes[key] || {};
      const status = featured || a.status === 'to-confirm' ? a.status : 'atlas-only';
      rows[key] = {
        status,
        tags,
        ...(note.boundary && { boundary: note.boundary }),
        ...(status !== 'atlas-only' && note.reason && { reason: note.reason }),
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
  if (selected.size) throw Error('Missing selected assessments: ' + [...selected].join(', '));
  return { edition: release.edition, rows, links };
}
