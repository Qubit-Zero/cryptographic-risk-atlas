import assert from 'node:assert/strict';
import test from 'node:test';
import receipts from '../../catalogs/banking-source-reviews.json' with { type: 'json' };
import { prepare } from '../../scripts/authority-check.mjs';
import { sourceCoverage } from '../../scripts/authority/coverage.mjs';
import { applySourceReviews, citationScope } from '../../scripts/banking/source-reviews.mjs';

const inputs = prepare();
const { catalog, atlas, edition } = inputs;
const evidence = new Set(atlas.evidence.map(row => row.id));
const source = id => catalog.sources[id];

test('each catalogue review has its own locator, document fingerprint and list of uses', () => {
  assert.equal(receipts.length, 43);
  const documents = new Map();
  let total = 0;
  for (const row of receipts) {
    const ref = source(row.id);
    assert.ok(!evidence.has(row.id));
    assert.equal(ref.reviewedAt, row.reviewed_at);
    assert.ok(!('reviewed_at' in ref));
    assert.equal(citationScope(catalog, row.id).sha256, row.scope_sha256);
    const document = ref.url.split('#')[0];
    if (documents.has(document)) assert.equal(documents.get(document), row.document_sha256);
    documents.set(document, row.document_sha256);
    total += row.occurrences;
  }
  assert.equal(documents.size, 36);
  assert.equal(total, 147);
  assert.equal(receipts.filter(row => row.disposition === 'clarify').length, 3);
  const due = date => sourceCoverage(inputs, { date, edition, lastComplete: {}, coverage: [] })
    .rows.filter(row => row.catalogueOnly && row.manualReviewDue);
  assert.equal(due('2027-06-28').length, 0);
  assert.equal(due('2027-06-29').length, 43);
  assert.ok(due('2027-06-29').every(row => row.observation === 'outside this observation'));
});

test('a stale locator, changed role, shared URL or network access cannot inherit a review', () => {
  const id = 'pin-translation';
  const record = receipts.find(row => row.id === id);
  const copy = () => {
    const data = structuredClone(catalog);
    delete data.sources[id].reviewedAt;
    return data;
  };
  const modified = copy();
  modified.items[id].components[0].target = 'iso-pin-block-0';
  assert.throws(() => applySourceReviews(modified, evidence, [record]), /stale/);
  assert.equal(modified.sources[id].reviewedAt, undefined);
  for (const key of ['publisher', 'url', 'version', 'locator']) {
    const altered = copy();
    altered.sources[id][key] += 'changed';
    assert.throws(() => applySourceReviews(altered, evidence, [record]), /stale/);
  }
  for (const patch of [{ reviewed_at: undefined }, { reviewed_at: '2026-02-31T00:00:00.000Z' },
    { accessed_at: '2027-01-01T00:00:00.000Z' }, { document_sha256: '' }, { reviewer: '' },
    { id: 'adapter-jca-mac-94deb11a63' }, { occurrences: 1 }, { disposition: 'fetched' }]) {
    assert.throws(() => applySourceReviews(copy(), evidence, [{ ...record, ...patch }]), /stale/);
  }
  const shared = copy();
  applySourceReviews(shared, evidence, []);
  assert.equal(shared.sources[id].reviewedAt, undefined);
  assert.throws(() => applySourceReviews(shared, evidence, [record, record]), /Conflicting/);
  assert.equal(shared.sources[id].reviewedAt, undefined);
  assert.throws(() => applySourceReviews(shared, new Set([id]), [record]), /Conflicting/);
  assert.throws(() => applySourceReviews(shared, evidence, [{ ...record, id: 'missing-source' }]), /Unknown/);
});
