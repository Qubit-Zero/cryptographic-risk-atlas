import { isDeepStrictEqual } from 'node:util';
import { nextReview } from './periodic.mjs';

const links = ['facts', 'decisions', 'projections'];
const sorted = rows => [...rows].sort();

// Rebuild edges independently of evidence_usage. A stale reverse index would
// otherwise quietly remove a required review when a citation changes.
function usageIndex(atlas) {
  const edges = new Map(atlas.evidence.map(ref =>
    [ref.id, Object.fromEntries(links.map(k => [k, new Set()]))]));
  for (const entity of atlas.entities) {
    for (const fact of entity.facts) for (const id of fact.evidence) edges.get(id).facts.add(fact.id);
  }
  for (const kind of ['decisions', 'projections']) {
    for (const item of atlas[kind]) for (const ref of item.citations) edges.get(ref.source)[kind].add(item.id);
  }
  const totals = { facts: 0, decisions: 0, projections: 0 };
  if (edges.size !== Object.keys(atlas.evidence_usage).length) throw Error('Unexpected evidence usage inventory');
  for (const [id, uses] of edges) {
    for (const kind of links) {
      if (!isDeepStrictEqual(sorted(uses[kind]), sorted(atlas.evidence_usage[id][kind]))) {
        throw Error('Evidence usage differs for ' + id + ' / ' + kind);
      }
      totals[kind] += uses[kind].size;
    }
  }
  return totals;
}

export function sourceCoverage({ atlas, catalog, jobs, periodic }, report) {
  const pairs = usageIndex(atlas);
  const observed = new Map(report.coverage.map(row => [row.key, row]));
  const rows = [];
  for (const job of [...jobs, ...periodic]) {
    const current = observed.get(job.key);
    const daily = job.type !== 'periodic';
    for (const ref of job.refs) {
      const usage = atlas.evidence_usage[ref.id] ?? { facts: [], decisions: [], projections: [] };
      const priority = usage.decisions.length ? 'decision' : usage.projections.length ? 'projection' : 'reference';
      const reviewed = ref.reviewed_at?.slice(0, 10) ?? null;
      const reviewDays = job.category === 'bibliography' ? 365 : priority === 'reference' ? 180 : 90;
      const reviewBy = reviewed && nextReview(reviewed, reviewDays);
      rows.push({
        id: ref.id, url: ref.url, publisher: ref.publisher, version: ref.document_version ?? ref.version,
        locator: ref.locator, status: ref.specification_status ?? null, catalogueOnly: !!ref.catalogOnly,
        priority, group: job.key, category: job.category ?? job.type, interval: job.interval ?? 1,
        method: daily ? 'fields' : job.method === 'HEAD' ? 'metadata' : 'bytes',
        observation: current?.status ?? 'outside this observation',
        lastComplete: report.lastComplete[job.key] ?? null, next: current?.next ?? null,
        ...(!daily && { reviewed, reviewDays, reviewBy, manualReviewDue: !reviewBy || reviewBy <= report.date }),
        ...usage,
      });
    }
  }
  const all = new Set([...atlas.evidence.map(ref => ref.id), ...Object.keys(catalog.sources)]);
  if (rows.length !== all.size || rows.some(row => !all.delete(row.id))) throw Error('Source coverage is not exhaustive');
  rows.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const count = test => rows.filter(test).length;
  const summary = {
    references: rows.length, daily: count(row => row.method === 'fields'),
    periodic: count(row => row.method !== 'fields'),
    periodicDirect: count(row => row.method !== 'fields' && row.priority === 'decision'),
    observedToday: count(row => ['review', 'first observation', 'compared'].includes(row.observation)),
    outside: count(row => row.observation === 'outside this observation'),
    incomplete: count(row => row.observation === 'incomplete'), notDue: count(row => row.observation === 'not due'),
    manualDue: count(row => row.manualReviewDue), pairs,
  };
  return { edition: report.edition, date: report.date, summary, rows };
}
