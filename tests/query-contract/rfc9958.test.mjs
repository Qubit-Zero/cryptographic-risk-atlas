import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { compareRegistries } from '../../scripts/authority/impact.mjs';
import { reviewSet } from '../../scripts/authority/review-set.mjs';
import { lookup } from '../../scripts/query.mjs';

const inputs = prepare();
const { atlas, catalog, jobs } = inputs;
const bytes = eq => ({ eq, unit: 'bytes' });
const count = eq => ({ eq, unit: 'count' });
const entity = id => atlas.entities.find(e => e.id === id);
const fact = (id, suffix) => entity(id).facts.find(f => f.id === id + '-' + suffix);

function query(id, observations = {}, namespace, view = 'full') {
  const result = lookup(atlas, id, namespace, view, observations);
  assert.equal(result.status, 'matched', id);
  return result.entities[0];
}

function applies(record, suffix) {
  return record.definitions.find(d => d.fact === record.id + '-' + suffix)?.applicability;
}

function checkIdentity(record, id) {
  assert.equal(record.id, id);
  assert.deepEqual(record.decisions, []);
  assert.deepEqual(record.excluded_decisions, []);
  assert.ok(record.bindings.length > 0);
  assert.ok(record.bindings.every(b => b.reuse === false));
  assert.equal(catalog.items[id], undefined);
}

// NIST CSOR sigAlgs 32–46 in registration order, independent of the site labels.
test('pre-hash identifiers select their own interface, digest and PKIX scope without a pure decision', () => {
  const sets = ['128s', '128f', '192s', '192f', '256s', '256f'];
  const profiles = [
    ...[44, 65, 87].map(n => ['ml-dsa-' + n, 'sha-512']),
    ...sets.map(n => ['slh-dsa-sha2-' + n, n.startsWith('128') ? 'sha-256' : 'sha-512']),
    ...sets.map(n => ['slh-dsa-shake-' + n, n.startsWith('128') ? 'shake128' : 'shake256']),
  ];
  const root = '2.16.840.1.101.3.4.3.';
  for (const [index, [member, hash]] of profiles.entries()) {
    const oid = root + (32 + index);
    const id = 'hash-' + member + '-with-' + hash.replace('-', '');
    const probe = when => query(oid, { use: 'digital-signature', protocol: 'X.509', when }, 'asn1.oid');
    const record = probe({ signature_interface: 'prehash' });
    checkIdentity(record, id);
    assert.deepEqual(record.bindings.map(b => b.target).sort(), [member, hash].sort());
    assert.equal(applies(record, 'input'), 'matched');
    assert.equal(applies(probe({}), 'input'), 'conditional');
    for (const signature_interface of ['pure-direct', 'application-prehashed']) {
      assert.equal(applies(probe({ signature_interface }), 'input'), undefined);
    }
    assert.equal(fact(id, 'oid').values.prehash_function, hash.toUpperCase());
    assert.equal(fact(id, 'pkix').values.pkix_signature_profile, member.startsWith('slh-'));
    assert.equal(query(root + (17 + index), {}, 'asn1.oid').id, member);
  }
});

// IANA HPKE KEM IDs, selected rows only. Sizes in bytes in Nenc, Npk, Nsk, Nsecret order.
const kems = [
  ['0x0010', 'DHKEM(P-256, HKDF-SHA256)', 65, 65, 32, 32, true, '2021-11-16'],
  ['0x0012', 'DHKEM(P-521, HKDF-SHA512)', 133, 133, 66, 64, true, '2021-11-16'],
  ['0x0020', 'DHKEM(X25519, HKDF-SHA256)', 32, 32, 32, 32, true, '2021-11-16'],
  ['0x0040', 'ML-KEM-512', 768, 800, 64, 32, false, '2024-11-21'],
  ['0x0041', 'ML-KEM-768', 1088, 1184, 64, 32, false, '2024-11-21'],
  ['0x0042', 'ML-KEM-1024', 1568, 1568, 64, 32, false, '2024-11-21'],
  ['0x0050', 'MLKEM768-P256', 1153, 1249, 32, 32, false, '2026-04-16'],
  ['0x0051', 'MLKEM1024-P384', 1665, 1665, 32, 32, false, '2026-04-16'],
  ['0x647A', 'X-Wing', 1120, 1216, 32, 32, false, '2024-10-22', '2026-04-16'],
];

test('HPKE keys, authentication modes, PSKs and application uses are separate observations', () => {
  for (const [code, name, enc, pk, sk, secret, auth] of kems) {
    const id = 'hpke-kem-' + code.slice(2).toLowerCase();
    const probe = when => query(code, { protocol: 'HPKE', when }, 'iana.hpke.kem');
    const bare = probe({});
    checkIdentity(bare, id);
    assert.equal(fact(id, 'registration').values.hpke_kem, name);
    const sizes = fact(id, 'encoding').values;
    assert.deepEqual([sizes.hpke_nenc, sizes.hpke_npk, sizes.hpke_nsk, sizes.hpke_nsecret],
      [enc, pk, sk, secret].map(bytes));
    assert.equal(fact(id, 'auth-flag').values.rfc9180_auth_interface, auth);
    for (const hpke_mode of ['Base', 'PSK', 'Auth', 'AuthPSK']) {
      const record = probe({ hpke_mode });
      const isAuth = hpke_mode.startsWith('Auth');
      const suffix = isAuth ? 'authenticated-modes' : 'base-psk-modes';
      assert.equal(applies(record, suffix), 'matched');
      assert.equal(applies(bare, suffix), 'conditional');
      assert.equal(applies(record, isAuth ? 'base-psk-modes' : 'authenticated-modes'), undefined);
      assert.equal(fact(id, suffix).values.rfc9180_mode_interface_compatible, !isAuth || auth);
    }
  }
  assert.equal(fact('hpke-kem-0041', 'encoding').values.hpke_private_key_encoding, 'seed-pair');
  assert.deepEqual(fact('ml-kem-768', 'encoded-sizes').values.decapsulation_key_size, bytes(2400));
  assert.deepEqual(fact('ml-kem-1024', 'encoded-sizes').values.ciphertext_size, bytes(1568));
  const ech = catalog.items.secp521r1.curveApplications.filter(a => a.subject === 'hpke');
  assert.deepEqual(ech.map(a => a.selected.hpke_kem), ['DHKEM(P-521, HKDF-SHA512)']);
});

test('HPKE monitoring preserves row dates, leading zeros and the exact dependency set', () => {
  assert.equal(jobs.find(j => j.key === 'iana:hpke').refs.length, kems.length);
  function xml(changed) {
    const rows = kems.map(([id, , , , , , auth, date, revised]) => {
      const update = revised ? ' updated="' + revised + '"' : '';
      const value = (changed === id ? !auth : auth) ? 'yes' : 'no';
      return '<record date="' + date + '"' + update + '><value>' + id + '</value><auth>' + value + '</auth></record>';
    });
    return Buffer.from('<registry xmlns="http://www.iana.org/assignments" id="hpke">' +
      '<registry id="hpke-kem-ids">' + rows.join('') + '</registry></registry>');
  }
  const same = compareRegistries(atlas, xml(), xml(), catalog);
  assert.equal(same.status, 'unchanged');
  assert.equal(same.watched.length, 9);
  assert.deepEqual(same.issues, []);
  const delta = compareRegistries(atlas, xml(), xml('0x0041'), catalog);
  assert.deepEqual(delta.changes.map(c => c.code), ['0x0041']);
  const { review } = delta.changes[0];
  assert.deepEqual(review.map(r => r.evidence), ['iana-hpke-kem-0041']);
  assert.deepEqual(review[0].impact.subjects, ['hpke-kem-0041']);
  assert.deepEqual(review[0].impact.decisions, []);
  const pending = { id: 'kem', source: 'iana:hpke', date: '2026-12-31', affected: review,
    changes: delta.changes.map(({ review, ...change }) => change) };
  const select = overrides => reviewSet(inputs, {
    report: { date: pending.date, pending: [{ ...pending, ...overrides }] }, documents: {},
  }, { files: [] })[0].selected;
  const selected = select({});
  assert.deepEqual(selected.evidence, ['iana-hpke-kem-0041']);
  assert.ok(selected.parameters.includes('fact/hpke-kem-0041-encoding/hpke_nsk'));
  assert.ok(!selected.parameters.some(id => id.includes('hpke-kem-0042')));
  assert.throws(() => select({ affected: [] }), /Mismatched IANA row/);
  assert.equal(select({ affected: [{ ...review[0], ambiguous: ['unknown'] }] }).evidence.length, 9);
  assert.equal(select({ changes: [{ type: 'table', table: 'hpke-kem-ids', code: null }] }).evidence.length, 9);
});

test('an additional IKE method needs its own slot, stage, selection, completion and order', () => {
  for (const code of [14, 19, 20, 21, 31, 32, 35, 36, 37]) {
    const use = code >= 35 ? 'key-establishment' : 'key-agreement';
    const probe = when => query('ikev2-ke-' + code, { protocol: 'IKEv2', use, when });
    for (const [exchange, suffix] of [
      ['IKE_INTERMEDIATE', 'additional-initial'], ['IKE_FOLLOWUP_KE', 'additional-followup'],
    ]) {
      const observation = { key_exchange: String(code), exchange, additional_slot: 'ADDKE7',
        method_selected: true, exchange_completed: true, additional_order_verified: true };
      const record = probe(observation);
      assert.equal(applies(record, suffix), 'matched');
      assert.equal(record.definitions.filter(d => d.fact.includes('-additional-')).length, 1);
      assert.deepEqual(record.decisions, []);
      assert.equal(record.excluded_decisions.length, 1);
      for (const key of Object.keys(observation)) {
        const partial = { ...observation };
        delete partial[key];
        assert.equal(applies(probe(partial), suffix), 'conditional', key);
      }
      for (const conflict of [{ exchange: 'IKE_SA_INIT' }, { additional_slot: 'ADDKE8' },
        { method_selected: false }, { exchange_completed: false }, { additional_order_verified: false }]) {
        assert.equal(applies(probe({ ...observation, ...conflict }), suffix), undefined);
      }
    }
  }
});

test('proposing or selecting a hybrid exchange alone cannot demonstrate completion', () => {
  const exchanges = [
    'tls-curvesm2mlkem768', 'tls-secp256r1mlkem768', 'tls-secp384r1mlkem1024', 'tls-x25519mlkem768',
    'ssh-mlkem1024nistp384-sha384', 'ssh-mlkem768nistp256-sha256', 'ssh-mlkem768x25519-sha256', 'ssh-sntrup761x25519-sha512',
  ];
  for (const id of exchanges) {
    const protocol = id.startsWith('ssh-') ? 'SSH' : 'TLS 1.3';
    const probe = when => query(id, { protocol, use: 'key-agreement', when });
    const offered = probe({ method_offered: true });
    assert.equal(applies(offered, 'exchange-offered'), 'matched');
    assert.equal(applies(offered, 'exchange-selected'), 'conditional');
    assert.equal(applies(offered, 'exchange-completed'), 'conditional');
    const selected = probe({ method_selected: true });
    assert.equal(applies(selected, 'exchange-selected'), 'matched');
    assert.equal(applies(selected, 'exchange-completed'), 'conditional');
    assert.equal(applies(probe({ method_selected: true, exchange_completed: false }), 'exchange-completed'), undefined);
    const done = probe({ method_selected: true, exchange_completed: true });
    assert.equal(applies(done, 'exchange-completed'), 'matched');
    assert.ok(done.decisions.every(d => d.scope.use === 'key-agreement'));
  }
});

test('composition and key separation explain twenty open cases without deciding them', () => {
  const profiles = atlas.entities.filter(e => e.id.startsWith('x509-mldsa') ||
    ['ssh-mldsa44-ed25519', 'ssh-mldsa87-p384'].includes(e.id));
  assert.equal(profiles.length, 20);
  for (const { id, specification_status: status } of profiles) {
    const x509 = id.startsWith('x509-');
    const row = query(id);
    assert.equal(status, x509 ? 'final' : 'draft');
    assert.deepEqual(row.decisions.map(d => d.status), ['to-confirm']);
    assert.equal(row.operational_assumptions.length, 2);
    const separation = fact(id, 'key-separation').values;
    assert.equal(separation.component_key_reuse_permitted, false);
    assert.equal(separation.fresh_component_keys_required, x509 ? true : undefined);
    assert.deepEqual(fact(id, 'all-components').values.required_component_verifications, count(2));
    for (const key of ['key-separation', 'all-components']) {
      assert.ok(row.operational_assumptions.some(r => r.facts.includes(id + '-' + key)));
    }
    if (!x509) {
      const refs = fact(id, 'certificate-revision').evidence;
      for (const rev of ['00', '04']) assert.ok(refs.includes('draft-ssh-composite-operations-' + rev));
    }
  }
});

test('the 20 LMS lengths require a complete type pair and do not describe HSS', () => {
  const id = 'lms-hss-sp800208';
  const probe = when => query(id, { use: 'digital-signature', when }).definitions
    .filter(d => d.applicability === 'matched' && d.fact.endsWith('-signature-length'));
  for (const [width, otsLength] of [[1, 8516], [2, 4292], [4, 2180], [8, 1124]]) {
    for (const height of [5, 10, 15, 20, 25]) {
      const params = { signature_format: 'LMS', hash_variant: 'SHA-256', digest_size: bytes(32),
        tree_height: count(height), winternitz_width: count(width) };
      const hits = probe(params);
      assert.equal(hits.length, 1);
      const { values } = entity(id).facts.find(f => f.id === hits[0].fact);
      assert.equal(values.lms_type, 'LMS_SHA256_M32_H' + height);
      assert.equal(values.lmots_type, 'LMOTS_SHA256_N32_W' + width);
      assert.deepEqual(values.signature_size, bytes(4 + otsLength + 4 + 32 * height));
      assert.deepEqual(probe({ ...params, signature_format: 'HSS' }), []);
      for (const field of Object.keys(params)) {
        const partial = { ...params };
        delete partial[field];
        assert.deepEqual(probe(partial), []);
      }
    }
  }
  for (const family of ['lms-hss', 'xmss-xmssmt']) {
    const row = query(family + '-sp800208');
    const check = row.operational_assumptions.find(a => a.facts.includes(family + '-state-continuity'));
    assert.match(check.statement, /same signer/);
    assert.match(check.violation_effect, /Suspend signing/);
  }
});

test('a selection date or family name cannot supply a particular submission encoding', () => {
  const probe = when => query('hqc', { when }).definitions
    .filter(d => d.applicability === 'matched' && d.fact.endsWith('-encodings'));
  assert.equal(fact('hqc', 'selection-date').values.selection_date, '2025-03-11');
  for (const [level, pk, ct] of [[1, 2241, 4433], [3, 4514, 8978], [5, 7237, 14421]]) {
    const parameter_set = 'HQC-' + level;
    assert.deepEqual(probe({ parameter_set }), []);
    assert.deepEqual(probe({ parameter_set, submission_version: '5.0' }), []);
    const record = probe({ parameter_set, submission_version: '5.1' });
    assert.equal(record.length, 1);
    const { values } = entity('hqc').facts.find(f => f.id === record[0].fact);
    assert.deepEqual(values.encapsulation_key_size, bytes(pk));
    assert.deepEqual(values.ciphertext_size, bytes(ct));
  }
  for (const id of ['slh-dsa', 'ml-dsa']) {
    assert.equal(catalog.items[id].specificationStatus, 'final');
    assert.equal(query(id).id, id);
  }
  for (const id of ['frodokem', 'classic-mceliece', 'ntru', 'bike', 'bbs-signatures']) assert.equal(entity(id), undefined);
});
