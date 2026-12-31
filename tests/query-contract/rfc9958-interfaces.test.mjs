import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { lookup } from '../../scripts/query.mjs';
import { readPublic } from '../../examples/public-reader/read-public.mjs';
import families from './fixtures/variants.json' with { type: 'json' };

const { atlas, catalog } = prepare();
const signatures = families.filter(f => ['ml-dsa', 'slh-dsa'].includes(f.family))
  .flatMap(f => f.variants.map(([name, id]) => ({ name, id, family: f.family })))
  .filter(({ id }) => id !== 'ml-dsa-44');
const previous = "The original message is signed directly using the standard's pure signature interface.";
const bits = eq => ({ eq, unit: 'bits' });
const messages = eq => ({ eq, unit: 'log2-count' });

function signingInputs(strength, slh) {
  const conditions = [`Key generation uses an approved, standards-compliant random bit generator with at least ${strength} bits of security strength.`];
  if (slh) conditions.push('At most 2^64 messages are signed per key pair; the assessed property is existential unforgeability under chosen-message attack (EUF-CMA).');
  return {
    use: 'digital-signature', property: 'signature-unforgeability',
    threat: 'An adversary with quantum computing capabilities.', conditions,
    when: { rbg_strength: bits(strength), ...(slh && { log2_messages_per_key: messages(64) }) },
  };
}

test('the direct interface governs the assessment, category and decision through all three entry points', () => {
  assert.equal(signatures.length, 14);
  for (const [index, { name, id, family }] of signatures.entries()) {
    const slh = family === 'slh-dsa';
    const strength = slh ? Number(name.slice(-4, -1)) : name.endsWith('65') ? 192 : 256;
    const category = { 128: 1, 192: 3, 256: 5 }[strength];
    const base = signingInputs(strength, slh);
    const pure = { ...base.when, signature_interface: 'pure-direct' };
    const legacy = [previous, ...base.conditions];
    const expected = id + '-qs';
    const probe = (value, namespace, observations, status) => {
      const record = lookup(atlas, value, namespace, 'full', observations).entities[0];
      assert.equal(record.id, id);
      assert.equal(record.decision_coverage, status, value);
      const decision = (status === 'excluded' ? record.excluded_decisions : record.decisions)[0];
      assert.equal(decision.id, expected);
      const fact = id + '-category-' + category;
      assert.equal(record.definitions.find(d => d.fact === fact)?.applicability,
        status === 'excluded' ? undefined : status);
      const reader = readPublic(atlas, { value, ...(namespace && { namespace }), observations });
      assert.equal(reader.status, status, value);
      assert.deepEqual(reader.applicableDecisions, status === 'matched' ? [{ id: expected, status: 'quantum-safe' }] : []);
      const [item] = reader.categoryFacts;
      assert.equal(item.provenance.id, fact);
      assert.equal(item.applicability, status);
      return decision;
    };
    for (const [value, namespace, fixed] of [
      [name], [family, undefined, { parameter_set: name }], ['2.16.840.1.101.3.4.3.' + (18 + index), 'asn1.oid'],
    ]) {
      const check = (when, status, conditions = base.conditions) =>
        probe(value, namespace, { ...base, when: { ...when, ...fixed }, conditions }, status);
      const match = check(pure, 'matched');
      assert.deepEqual(match.scope.conditions, base.conditions);
      assert.deepEqual(match.scope, catalog.items[id].assessments.find(a => a.id === expected).scope);
      const basis = [id + '-assessment'];
      if (id === 'slh-dsa-shake-256s') basis.push(id + '-category-5');
      assert.deepEqual(match.basis, basis);
      assert.deepEqual(check(base.when, 'conditional', legacy).applicability_details.requirements,
        [{ field: 'when', parameter: 'signature_interface', predicate: 'pure-direct' }]);
      for (const signature_interface of ['prehash', 'application-prehashed']) {
        check({ ...pure, signature_interface }, 'excluded', legacy);
      }
    }
    const direct = (when, status, conditions = base.conditions) => probe(id, undefined, { ...base, when, conditions }, status);
    direct(pure, 'conditional', []);
    direct({ ...pure, rbg_strength: bits(strength - 1) }, 'excluded');
    direct({ ...pure, rbg_strength: bits(strength + 1) }, 'matched');
    if (slh) direct({ ...pure, log2_messages_per_key: messages(65) }, 'excluded');
  }
});

test('an older prose-only snapshot cannot accept an explicit interface through the example reader', () => {
  const snapshot = structuredClone(atlas);
  const row = snapshot.decisions.find(d => d.id === 'ml-dsa-65-qs');
  delete row.scope.when.signature_interface;
  row.scope.conditions.unshift(previous);
  const observations = signingInputs(192, false);
  observations.conditions.unshift(previous);
  observations.when.signature_interface = 'prehash';
  const result = readPublic(snapshot, { value: 'ml-dsa-65', observations });
  assert.equal(result.status, 'unsupported');
  assert.deepEqual(result.applicableDecisions, []);
  assert.equal(readPublic(atlas, { value: 'ml-dsa-65', observations: {
    when: { signature_interface: 'unrecognized' },
  } }).status, 'invalid-input');
});

test('only the three JWE transports cite the dedicated Section 4 locator', () => {
  const source = 'rfc9958-key-transport';
  const shared = 'rfc9958-agreement-and-signatures';
  const operations = [['RSA1_5', 'jose-rsa1-5'], ['RSA-OAEP', 'jose-rsa-oaep'], ['RSA-OAEP-256', 'jose-rsa-oaep-256']];
  const facts = operations.map(([, id]) => id + '-transport');
  assert.deepEqual(new Set(atlas.evidence_usage[source].facts), new Set(facts));
  assert.deepEqual(new Set(atlas.evidence_usage[source].decisions), new Set(facts.map(id => id + '-decision')));
  assert.deepEqual(atlas.evidence_usage[source].projections, []);
  assert.equal(atlas.evidence_usage[shared].facts.length, 45);
  assert.equal(catalog.sources[source].url, 'https://www.rfc-editor.org/rfc/rfc9958.html#section-4');
  for (const [value, id] of operations) {
    const when = { method_selected: true, observed_modulus_length: bits(2048),
      recipient_public_key_known: true, encrypted_key_recorded: true };
    const query = use => lookup(atlas, value, 'iana.jose.alg', 'full', {
      protocol: 'JWE', use, property: 'key-transport-confidentiality', threat: 'CRQC running Shor’s algorithm', when,
    }).entities[0];
    const [decision] = query('key-transport').decisions;
    assert.equal(decision.id, id + '-transport-decision');
    assert.equal(decision.applicability, 'matched');
    assert.equal(decision.status, 'quantum-vulnerable');
    assert.ok(decision.citations.some(c => c.source === source && c.fact === id + '-transport'));
    assert.ok(decision.citations.some(c => c.source === 'nist-ir8547-key-establishment'));
    assert.ok(!decision.citations.some(c => c.source === shared));
    assert.deepEqual(catalog.items[id].assessments.find(a => a.id === decision.id).citations, decision.citations);
    assert.deepEqual(query('content-encryption').decisions, []);
  }
});
