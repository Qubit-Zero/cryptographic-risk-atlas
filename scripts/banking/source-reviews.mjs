import { createHash } from 'node:crypto';

// A shared document is not a shared review. Pin the claim and every use of
// this citation, independent of unrelated assessments and catalogue ordering.
export function citationScope({ sources, items }, id) {
  const source = sources[id];
  if (!source) throw Error('Unknown catalogue citation: ' + id);
  const { publisher, title, version, url, locator } = source;
  const uses = [];
  for (const page of Object.values(items)) {
    if (page.sourceIds.includes(id)) uses.push([page.id, 'entry', page.name, page.summary]);
    for (const kind of ['identifiers', 'components']) {
      for (const row of page[kind]) {
        if (row.sourceIds?.includes(id)) uses.push([page.id, kind, row]);
      }
    }
  }
  if (!uses.length) throw Error('Unused catalogue citation: ' + id);
  const claims = uses.map(row => JSON.stringify(row)).sort();
  const scope = JSON.stringify([id, publisher, title, version, url, locator, claims]);
  return { count: claims.length, sha256: createHash('sha256').update(scope).digest('hex') };
}

function timestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

// The receipt is a separate, reviewed source file. An access timestamp or
// another citation of the same document must never fill in a missing date.
export function applySourceReviews(catalog, evidence, receipts) {
  const seen = new Set();
  const updates = [];
  for (const row of receipts) {
    const { id, accessed_at, reviewed_at } = row;
    if (seen.has(id) || evidence.has(id)) throw Error('Conflicting catalogue review: ' + id);
    seen.add(id);
    const scope = citationScope(catalog, id);
    if (scope.sha256 !== row.scope_sha256 || scope.count !== row.occurrences ||
        !/^[a-f0-9]{64}$/.test(row.document_sha256) || !timestamp(accessed_at) ||
        !timestamp(reviewed_at) || reviewed_at < accessed_at ||
        !['retain', 'clarify'].includes(row.disposition) ||
        ![row.reviewer, row.finding].every(s => typeof s === 'string' && s.trim())) {
      throw Error('Missing or stale catalogue review: ' + id);
    }
    updates.push([id, reviewed_at]);
  }
  for (const [id, reviewedAt] of updates) {
    catalog.sources[id] = { ...catalog.sources[id], reviewedAt };
  }
}
