import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildReferenceView } from '../../scripts/banking/reference-view.mjs';

const input = readFileSync(new URL('../../banking-catalog.json', import.meta.url), 'utf8');
const catalog = JSON.parse(input);
const display = buildReferenceView(catalog);
const raw = Object.values(catalog.items).flatMap(item => item.assessments);
const records = Object.values(display.items).flatMap(item => item.assessments);
const get = (item, index = 0) => display.items[item].assessments[index];

test('reference data preserves the assessed object, scope, outcome and attribution at every citation', () => {
  assert.deepEqual(catalog, JSON.parse(input));
  assert.deepEqual(display.dimensions, catalog.dimensions);
  assert.deepEqual(display.sources, catalog.sources);
  assert.deepEqual(Object.keys(display.items), Object.keys(catalog.items));
  assert.equal(records.length, raw.length);
  assert.equal(new Set(records.map(a => a.id)).size, records.length);
  for (const [i, a] of raw.entries()) {
    const shown = records[i];
    for (const field of ['scope', 'status', 'question', 'resolution_needed']) {
      assert.deepEqual(shown[field], a[field], a.id + ' ' + field);
    }
    assert.ok(shown.reason.trim(), a.id);
    assert.deepEqual(shown.citations, a.citations.map(({ fact, ...citation }) => ({
      ...citation, valuation: catalog.factValuations[fact],
    })), a.id);
  }
  const inferred = records.filter(a => a.citations.some(t => t.valuation === 'project-inference'));
  assert.equal(inferred.length, 158);
  assert.equal(inferred.filter(a => a.status === 'to-confirm').length, 2);
  assert.deepEqual(new Set(get('rsa-1024-signature').citations.map(t => t.valuation)),
    new Set([null, 'source-estimate', 'project-inference']));
});

test('public JSON omits internal rules, binding identifiers and decision links even in free text', () => {
  const text = JSON.stringify(display);
  assert.equal(display.view, 'reference');
  assert.doesNotMatch(text, /\b(?:R\d+-[A-Z]|M-Q[SV]-\d+|needs_context)\b|#assessment-/i);
  assert.doesNotMatch(text, /"(?:criteria|decision|adjudication|binding_basis|parameters|basis|fact|factId|factIds|facts|factValuations|definitionFact)":/);
  const privateValues = new Set(raw.flatMap(a => [a.id, a.decision, a.path, ...(a.criteria || [])]).filter(Boolean));
  for (const key of privateValues) assert.ok(!text.includes(key), key);
  for (const a of records) assert.ok(!Object.hasOwn(a, 'path'), a.id);
  assert.match(get('rsa-1024-signature').reason, /< 112 bits/);
  assert.match(get('rsa-2048-signature').reason, /at the project’s classical strength threshold/);
  assert.equal(records.filter(a => a.reason.includes('classical strength threshold')).length, 66);
});

test('the same reviewed scope is used by navigation, curves and the assessment owner', () => {
  let ikeUses = 0;
  for (const item of Object.values(catalog.items)) {
    const shown = display.items[item.id];
    assert.deepEqual(shown.outcomes, item.outcomes);
    assert.deepEqual(shown.searchTerms, item.searchTerms);
    assert.deepEqual(shown.components, item.components.map(({ factIds, ...link }) => link));
    assert.deepEqual(shown.identifiers, item.identifiers.map(({ facts, ...row }) => row));
    for (const [i, a] of item.assessments.entries()) {
      assert.equal(shown.assessments[i].id, item.id + ':' + (i + 1));
      assert.equal(shown.scenarioLabels?.[shown.assessments[i].id], item.scenarioLabels?.[a.id]);
    }
    for (const field of ['curveApplications', 'relatedAssessments']) {
      assert.equal(shown[field]?.length, item[field]?.length);
      for (const [i, link] of (item[field] || []).entries()) {
        const index = catalog.items[link.subject].assessments.findIndex(a => a.id === link.assessmentId);
        assert.notEqual(index, -1);
        const target = get(link.subject, index);
        assert.deepEqual(shown[field][i], { ...link, assessmentId: target.id });
        if (field === 'curveApplications' && link.subject.startsWith('ikev2-ke-')) {
          assert.match(target.boundary, /selected primary.*additional exchanges.*IKE SA keys/);
          ikeUses++;
        }
      }
    }
  }
  assert.equal(ikeUses, 5);
});

test('limits are explicit, including primary exchanges, application exclusions and evidence gaps', () => {
  for (const n of [14, 19, 20, 21, 31, 32, 35, 36, 37]) {
    assert.match(get('ikev2-ke-' + n).boundary, /selected primary.*additional exchanges.*IKE SA keys/);
  }
  for (const n of [512, 768, 1024]) assert.match(get('tls-mlkem' + n).boundary, /Peer authentication.*traffic keys/);
  assert.match(get('aes-kw').boundary, /wrapped key.*integrity check/);
  assert.match(get('aes-xts').boundary, /second key/);
  assert.match(get('kzg').boundary, /different curve/);
  assert.match(get('iso-pin-block-0').boundary, /receiving endpoint/);
  assert.equal(get('iso-pin-block-0').status, 'to-confirm');
  assert.equal(display.items['tls-1-3'].assessments.length, 0);
  assert.ok(display.items['tls-1-3'].components.length > 0);
  assert.equal(records.filter(a => a.boundary).length, 250);
  for (const a of records) {
    if (a.boundary) assert.ok(!a.reason.includes(a.boundary), a.id);
  }
  const changed = structuredClone(catalog);
  changed.items['ikev2-ke-19'].assessments[0].reason += ' A later editorial note.';
  assert.equal(buildReferenceView(changed).items['ikev2-ke-19'].assessments[0].boundary,
    get('ikev2-ke-19').boundary);
});

test('reference data fails closed on broken references, unclear provenance and unreviewed copy', () => {
  const invalid = change => {
    const altered = structuredClone(catalog);
    change(altered, altered.items);
    assert.throws(() => buildReferenceView(altered));
  };
  invalid(c => { delete c.factValuations; });
  invalid(c => { delete c.factValuations[raw[0].citations[0].fact]; });
  invalid(c => { c.factValuations[raw[0].citations[0].fact] = 'unsupported'; });
  invalid((c, items) => { items['rsa-1024-signature'].assessments[0].binding_basis = []; });
  invalid((c, items) => { items.secp256r1.curveApplications[0].subject = 'aes-128'; });
  invalid((c, items) => { items['ikev2-ke-14'].assessments = []; });
  invalid((c, items) => { items['aes-128'].assessments[0].reason += ' R16-B'; });
});
