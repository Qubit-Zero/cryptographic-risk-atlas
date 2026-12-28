import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { authorityReport } from '../../scripts/authority-diff.mjs';
import { compareRegistries, sourceImpact } from '../../scripts/authority/impact.mjs';
import { jsonBytes } from '../../scripts/cli-files.mjs';
import { buildDataset } from '../../scripts/export-data.mjs';
import { publicDataset } from '../../scripts/export-public.mjs';

const atlas = publicDataset(buildDataset());
const snapshot = jsonBytes(atlas);
const catalog = readFileSync(new URL('../../banking-catalog.json', import.meta.url));
const fixture = readFileSync(new URL('../data-validation/fixtures/jose-row-dates.xml', import.meta.url));
const xml = fixture.toString();
const compare = text => compareRegistries(atlas, fixture, Buffer.from(text), JSON.parse(catalog));
const change = (before, after) => {
  assert.ok(xml.includes(before));
  return compare(xml.replace(before, after));
};

test('registry date, formatting, row dates and substantive changes remain distinct', () => {
  const original = compare(xml);
  assert.equal(original.status, 'unchanged');
  assert.equal(original.evidenceRecords, 27);
  assert.equal(original.rows, 48);
  const rootDate = change('<updated>2026-11-16', '<updated>2026-12-01');
  assert.equal(rootDate.status, 'watched-rows-unchanged');
  assert.notEqual(rootDate.before.digest, rootDate.after.digest);
  assert.deepEqual(rootDate.issues, []);
  assert.deepEqual(rootDate.changes, []);
  assert.equal(compare(xml.replaceAll('\n', '\r\n')).status, 'watched-rows-unchanged');

  const row = change('updated="2015-01-30"', 'updated="2015-01-31"');
  assert.equal(row.status, 'review-required');
  assert.equal(row.changes[0].code, 'HS256');
  assert.deepEqual(row.changes[0].fields[0].path, ['@_updated']);
  assert.equal(row.issues[0].dates[0].field, 'source_updated_at');
});

test('one field in a shared citation reaches the matching case without propagating a verdict', () => {
  const after = Buffer.from(xml.replace('AES GCM using 128-bit key', 'Synthetic field change'));
  const result = authorityReport({ snapshot, catalog, before: fixture, after });
  assert.equal(result.status, 'review-required');
  assert.equal(result.changes.length, 1);
  const [{ table, code, fields, review }] = result.changes;
  assert.equal(table, 'web-signature-encryption-algorithms');
  assert.equal(code, 'A128GCM');
  assert.deepEqual(fields[0].path, ['description']);
  assert.equal(review.length, 1);
  const [{ impact, evidence, scope }] = review;
  assert.equal(scope, 'row');
  assert.equal(evidence, 'iana-jose-jwe-gcm');
  assert.deepEqual(impact.subjects, ['jose-a128gcm']);
  assert.deepEqual(impact.website.cases, ['jose-a128gcm-aes-128-decision']);
  assert.deepEqual(impact.website.componentParents, ['jwe']);
  assert.equal(impact.identifiers[0].namespace, 'iana.jose.enc');
  assert.ok(atlas.evidence_usage[evidence].decisions.length > impact.decisions.length);
  assert.deepEqual(jsonBytes(atlas), snapshot);
});

test('compare nested references, discover new values and report removed rows', () => {
  const link = change('data="rfc7518" section="3.2"', 'data="rfc7518" section="test"');
  assert.equal(link.status, 'review-required');
  assert.deepEqual(link.changes[0].fields[0].path, ['xref', '@_section']);
  const added = change('<value>HS256</value>', '<value>TEST-NEW</value></record><record><value>HS256</value>');
  assert.equal(added.discovery[0].code, 'TEST-NEW');
  assert.equal(added.status, 'review-required'); // HS256 also lost its dates.
  const discovery = change('<registry id="web-signature-encryption-algorithms">',
    '<registry id="web-signature-encryption-algorithms"><record><value>TEST-NEW</value></record>');
  assert.equal(discovery.status, 'discovery');
  assert.deepEqual(discovery.changes, []);
  const removed = change('<value>HS256</value>', '<value>TEST-RENAMED</value>');
  assert.equal(removed.changes[0].type, 'removed');
  assert.equal(removed.changes[0].code, 'HS256');
  const missing = Buffer.from(xml.replace('<value>HS256</value>', '<value>TEST-MISSING</value>'));
  const absent = compareRegistries(atlas, missing, missing);
  assert.equal(absent.status, 'review-required');
  assert.equal(absent.issues[0].reason, 'cited row missing in both inputs');
});

test('ambiguous, wrong, truncated or unsafe inputs cannot produce a clean report', () => {
  assert.throws(() => compare(xml.slice(0, 500)), /Invalid registry XML/);
  assert.throws(() => compare('<!DOCTYPE registry>' + xml), /Invalid registry XML/);
  assert.throws(() => change('id="jose"', 'id="other"'), /Different IANA registries/);
  assert.throws(() => change('id="web-key-types"', 'id="renamed"'), /Missing or empty/);
  assert.throws(() => change('<value>HS256</value>', '<value>HS384</value>'), /ambiguous/);
  assert.throws(() => change('http://www.iana.org/assignments', 'urn:example'), /IANA registry/);
  assert.throws(() => authorityReport({ snapshot, before: fixture }), /Provide/);
  assert.throws(() => authorityReport({ snapshot, source: 'test', before: fixture }), /Provide/);
  assert.throws(() => authorityReport({ snapshot, catalog: jsonBytes({ snapshot: {} }), source: 'test' }), /editions differ/);
  assert.throws(() => sourceImpact(atlas, 'unregistered'), /Unknown evidence/);
});

test('document-level review includes projection inputs and keeps library links separate', () => {
  const source = 'nist-sp800-57pt1r5-table2-asymmetric-strengths';
  const { impact } = authorityReport({ snapshot, catalog, source });
  assert.deepEqual(impact.facts, [...atlas.evidence_usage[source].facts].sort());
  assert.deepEqual(impact.projections, [...atlas.evidence_usage[source].projections].sort());
  assert.ok(impact.bindings.length && impact.website.mappings.length);
  assert.ok(impact.website.cases.includes('rsa-short-sig-r16-a@rsa-1024-signature-rsa-binding'));
  assert.ok(impact.website.mappings.every(m => !impact.subjects.includes(m.library)));
});

test('field fingerprints can replace an archived registry and refuse a corrupt or stale baseline', () => {
  const receipt = authorityReport({ snapshot, capture: fixture });
  const before = jsonBytes(receipt);
  assert.ok(!before.toString().includes('AES GCM using 128-bit key'));
  assert.equal(compareRegistries(atlas, before, fixture).status, 'unchanged');
  const after = Buffer.from(xml.replace('AES GCM using 128-bit key', 'TEST: replacement'));
  const report = compareRegistries(atlas, before, after);
  assert.equal(report.comparison, 'field-digests');
  assert.equal(report.status, 'review-required');
  assert.deepEqual(report.changes[0].fields[0].path, ['description']);
  assert.match(report.changes[0].fields[0].before, /^[0-9a-f]{64}$/);
  assert.deepEqual(report.changes[0].review, compareRegistries(atlas, fixture, after).changes[0].review);
  assert.throws(() => compareRegistries(atlas, jsonBytes({ ...receipt, tables: [] }), after), /baseline/);
  assert.throws(() => compareRegistries({ ...atlas, release: {} }, before, after), /out-of-edition/);
  assert.throws(() => authorityReport({ snapshot, capture: fixture, source: 'other' }), /Provide/);
  assert.throws(() => authorityReport({ snapshot, capture: Buffer.from(xml.replace(
    '<value>HS256</value>', '<value>TEST-MISSING</value>')) }), /missing row/);
});
