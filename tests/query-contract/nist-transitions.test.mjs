import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { digest } from '../../scripts/authority/fetch.mjs';
import { publication } from '../../scripts/authority/nist.mjs';
import { affectedTimelines, exportsByType, news, project, timetable, transitions } from '../../scripts/authority/transitions.mjs';
import { lookup } from '../../scripts/query.mjs';

const { atlas, jobs } = prepare();
const apply = 'applying-protection', processOld = 'processing-protected-information';
const bits = eq => ({ eq, unit: 'bits' });
const edition = 'December 30, 2026 (catalog 0.1.0)';
function policies(id, use, stage, when = {}, view = 'policy') {
  const observations = { ...(use && { use }), ...(stage && { stage }), when };
  const { entities: [entity] } = lookup(atlas, id, undefined, view, observations);
  assert.equal(entity.id, id);
  assert.deepEqual(entity.policy_applicability.map(t => t.facts), entity.institutional_stances.map(t => t.facts));
  return entity.institutional_stances.filter(s => s.document_version === edition);
}

test('daily jobs bind the exact seven publisher files and only narrow a known calendar change', () => {
  const job = jobs.find(j => j.url === timetable);
  assert.deepEqual([...job.assets].sort(), Object.values(exportsByType).sort());
  assert.deepEqual([...jobs.find(j => j.url === project).assets], [news]);
  const change = { path: ['metadata', 'active', 'ecdsa/Signing/Curve: P-224, P-256'] };
  assert.deepEqual(affectedTimelines(job, [change]).map(t => t.id), ['nist-transition-ecdsa']);
  assert.equal(affectedTimelines(job, [change, { path: [exportsByType.json, 'catalog'] }]), undefined);
  assert.equal(affectedTimelines(job, [{ path: ['metadata', 'active', 'new/Case'] }]), undefined);
});

test('CSRC can vary the news page metadata without changing the requested or resolved URL', async () => {
  const job = jobs.find(j => j.url === project);
  const lowercase = project + '/news';
  const read = (identity, resolved = news, overview = project) => publication(job,
    url => ({ url: url === news ? resolved : url, bytes: Buffer.from(url), sha256: digest(url) }), null,
    bytes => ({ identity: bytes.toString() === news ? identity : overview, links: [] }));
  for (const identity of [news, lowercase]) {
    const { files } = await read(identity);
    assert.deepEqual(Object.keys(files), [project, news]);
    assert.equal(files[news].url, news);
    assert.equal(files[news].identity, identity);
  }
  for (const wrong of [undefined, project, timetable, lowercase + '?other', lowercase + '/',
    lowercase.replace('csrc.nist.gov', 'example.org'), lowercase.replace('https:', 'http:')]) {
    await assert.rejects(read(wrong), /project identity/);
  }
  await assert.rejects(read(lowercase, lowercase), /project identity/);
  await assert.rejects(read(news, news, lowercase), /project identity/);
});

test('reject a redirect, a missing export or an unreviewed schema before parsing', async () => {
  const get = url => ({ url, bytes: Buffer.from('{}') });
  await assert.rejects(transitions(url => get(url + '/moved'), '2027-01-01', assert.fail), /redirected/);
  await assert.rejects(transitions(url => url === exportsByType.filtered ? { url, bytes: Buffer.alloc(0) } : get(url),
    '2027-01-01', assert.fail), /Missing/);
  await assert.rejects(transitions(get, '2027-01-01', assert.fail), /schema/);
});

test('signature schemes, modulus boundaries and legacy information are independently required', () => {
  const rsa = 'rsa-signature-fips186';
  const signature = 'digital-signature';
  const select = (n, stage, scheme = 'RSASSA-PSS') => policies(rsa, signature, stage,
    { observed_modulus_length: bits(n), signature_scheme: scheme });
  assert.equal(select(2047, apply)[0].original_status, 'Disallowed');
  assert.equal(select(2048, apply).length, 1);
  assert.match(select(2048, apply)[0].original_status, /2028 .*2029.*2032 .*Disallowed .*2033/);
  assert.match(select(2048, processOld)[0].original_status, /Legacy use .*2033/);
  assert.ok(select(2048, processOld)[0].scope.conditions.some(t => t.includes('protected when')));
  assert.equal(select(2048, apply, 'X9.31').length, 0);
  assert.equal(policies(rsa, 'key-establishment', apply).length, 0);
  assert.equal(policies(rsa, signature, apply, { signature_scheme: 'RSASSA-PSS' }).length, 2);
  const missing = lookup(atlas, rsa, undefined, 'policy').entities[0].policy_applicability;
  assert.ok(missing.some(m => m.applicability === 'conditional' &&
    m.requirements.some(r => r.parameter === 'observed_modulus_length')));
  assert.equal(lookup(atlas, rsa, undefined, 'risk').entities[0].policy_applicability, undefined);
});

test('P-256, P-384 and finite-field parameter provenance do not share one timetable', () => {
  const ec = (named_curve, stage) => policies('ecdsa-signature-fips186', 'digital-signature', stage, { named_curve }, 'full');
  assert.match(ec('P-256', apply)[0].original_status, /Disallowed .*2028/);
  assert.match(ec('P-256', processOld)[0].original_status, /Legacy use .*2028/);
  assert.match(ec('P-384', apply)[0].original_status, /Disallowed .*2033/);
  assert.equal(ec('unlisted', apply).length, 0);
  const dh = ffc_parameter_type => policies('ffc-dh-mqv-sp80056a', 'key-establishment', apply,
    { key_establishment_scheme: 'FFDH', L: bits(2048), ffc_parameter_type });
  assert.equal(dh('FIPS 186-type')[0].original_status, 'Disallowed');
  assert.match(dh('safe-prime')[0].original_status, /Deprecated .*2029/);
  assert.equal(dh('unknown').length, 0);
});

test('four SHA-1 uses, module rules, MAC key strength and defaults remain distinct', () => {
  for (const [use, stage, prefix] of [
    ['digital-signature', apply, /^Disallowed$/], ['digital-signature', processOld, /^Legacy use$/],
    ['hashing', apply, /^Deprecated .*Disallowed .*2031/], ['hashing', processOld, /^Acceptable .*Legacy use .*2031/],
  ]) {
    const matches = policies('sha-1', use, stage);
    assert.equal(matches.length, 1);
    assert.match(matches[0].original_status, prefix);
  }
  const module = enabled => lookup(atlas, 'sha-1', undefined, 'policy', { when: { fips_validated_module: enabled } })
    .entities[0].institutional_stances.some(s => s.facts.includes('sha-1-nist-transition'));
  assert.equal(module(false), false);
  assert.equal(module(true), true);
  const mac = n => policies('kmac', 'message-authentication', apply, { mac_key_strength: bits(n) })[0].original_status;
  assert.equal(mac(111), 'Disallowed');
  assert.match(mac(112), /2031/);
  assert.equal(mac(128), 'Acceptable');
  assert.match(policies('ml-dsa')[0].original_status, /ML-DSA-65 recommended/);
  assert.match(policies('ml-kem')[0].original_status, /ML-KEM-768 recommended/);
});

test('exceptions need additional facts and an identifier alone cannot select a use', () => {
  const status = (id, use, stage, when) => policies(id, use, stage, when)[0];
  const signature = 'digital-signature', establishment = 'key-establishment';
  const p224 = status('ecdsa-p224', signature, apply, { named_curve: 'P-224' });
  assert.match(p224.original_status, /Disallowed .*2028/);
  assert.match(status('ecdsa-p224', signature, processOld, { named_curve: 'P-224' }).original_status, /Legacy use .*2028/);
  assert.match(status('ecdsa-signature-fips186', signature, apply, { named_curve: 'K-409' }).original_status, /^Deprecated/);
  const fb = { L: bits(2048), N: bits(224), key_establishment_scheme: 'FFDH', ffc_parameter_type: 'FIPS 186-type' };
  assert.equal(status('ffc-dh-2048-224', 'key-agreement', apply, fb).original_status, 'Disallowed');
  const transport = 'rsa-key-establishment-sp80056b';
  assert.equal(policies(transport, establishment, apply, { key_establishment_scheme: 'RSA1_5' }).length, 0);
  const oaep = status(transport, establishment, apply,
    { key_establishment_scheme: 'KTS-OAEP', observed_modulus_length: bits(2048) });
  for (const [stance, expected] of [[p224, /dual-signature.*approved/], [oaep, /approved composite.*approved/]]) {
    const entity = atlas.entities.find(e => e.id === stance.scope.entity);
    assert.match(entity.facts.find(f => f.id === stance.facts[0]).statement, expected);
  }
  const { entities: [rsa] } = lookup(atlas, '1.2.840.113549.1.1.1', 'asn1.oid', 'policy');
  assert.equal(rsa.id, 'rsa');
  assert.ok(rsa.institutional_stances.every(s => s.document_version !== edition));
  const federal = policies('rsa-signature-fips186', signature, apply);
  assert.ok(federal.every(s => !s.original_status.includes('2031')));
  const all = lookup(atlas, 'rsa-signature-fips186', undefined, 'policy').entities[0].institutional_stances;
  assert.ok(all.some(s => s.institution.startsWith('Office of Management') && s.original_status.includes('2031')));
});
