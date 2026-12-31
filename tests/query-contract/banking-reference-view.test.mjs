import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { referenceNotes } from '../../scripts/banking/reference-copy.mjs';
import { edition } from '../../scripts/banking/reference-edition.mjs';
import { referencePlan } from '../../scripts/banking/reference-policy.mjs';
import { buildReferenceView, referenceView } from '../../scripts/banking/reference-view.mjs';
import { jsonBytes } from '../../scripts/cli-files.mjs';
import { buildDataset } from '../../scripts/export-data.mjs';
import { publicDataset } from '../../scripts/export-public.mjs';

const input = readFileSync(new URL('../../banking-catalog.json', import.meta.url), 'utf8');
const catalog = JSON.parse(input);
// Exercise all current cases offline under an isolated test edition. Do not
// assume the working tree matches the published release or needs Git history.
const atlas = jsonBytes(publicDataset(buildDataset()));
const digest = value => createHash('sha256').update(value).digest('hex');
function planFor(data, bytes = atlas) {
  return referencePlan(data, bytes, {
    commit: '0'.repeat(64), snapshot: digest(bytes), catalog: digest(jsonBytes(data)),
  });
}
const plan = planFor(catalog);
const display = referenceView(catalog, plan);
const raw = Object.values(catalog.items).flatMap(item => item.assessments);
const records = Object.values(display.items).flatMap(item => item.assessments);
const get = (item, index = 0) => display.items[item].assessments[index];

test('reference data preserves every scope and citation but classifies the entire validated edition automatically', () => {
  assert.deepEqual(catalog, JSON.parse(input));
  assert.deepEqual(display.dimensions, catalog.dimensions);
  assert.deepEqual(display.sources, catalog.sources);
  assert.deepEqual(Object.keys(display.items), Object.keys(catalog.items));
  assert.equal(records.length, raw.length);
  assert.equal(new Set(records.map(a => a.id)).size, records.length);
  for (const [i, a] of raw.entries()) {
    const shown = records[i];
    for (const field of ['scope', 'question', 'resolution_needed']) {
      assert.deepEqual(shown[field], a[field], a.id + ' ' + field);
    }
    const open = a.status === 'to-confirm';
    const draft = catalog.items[a.scope.entity].specificationStatus === 'draft';
    const held = !open && (draft || !!a.adjudication);
    const scoped = a.decision || a.citations.some(t => catalog.factValuations[t.fact]);
    const tier = open ? 'open' : held ? 'context' : scoped ? 'scoped' : 'direct';
    assert.equal(shown.tier, tier, a.id);
    assert.equal(shown.mapped, a.decision ? true : undefined);
    assert.equal(shown.status, held ? (draft ? 'draft' : 'adjudicated') : a.status, a.id);
    if (held) {
      assert.ok(!Object.hasOwn(shown, 'reason'), a.id);
      assert.ok(!JSON.stringify(shown).includes(a.status));
    } else assert.ok(shown.reason.trim(), a.id);
    assert.deepEqual(shown.citations, a.citations.map(({ fact, ...citation }) => ({
      ...citation, valuation: catalog.factValuations[fact],
    })), a.id);
  }
  const inferred = records.filter(a => a.citations.some(t => t.valuation === 'project-inference'));
  assert.equal(inferred.length, 158);
  assert.equal(inferred.filter(a => a.tier === 'scoped').length, 125);
  assert.equal(records.filter(a => a.status === 'to-confirm').length, 83);
  assert.equal(records.filter(a => a.tier === 'context').length, 31);
  assert.equal(records.filter(a => a.tier === 'direct').length, 103);
  assert.equal(records.filter(a => a.tier === 'scoped').length, 167);
  assert.equal(records.filter(a => a.mapped && a.tier === 'scoped').length, 36);
  assert.equal(inferred.filter(a => a.status === 'to-confirm').length, 2);
  assert.deepEqual(new Set(get('rsa-1024-signature').citations.map(t => t.valuation)),
    new Set([null, 'source-estimate', 'project-inference']));
});

test('standalone SSH summaries keep the successor boundary without exposing a draft rating', () => {
  const revision = 'draft-harrison-sshm-mlkem-04';
  for (const method of ['mlkem512-sha256', 'mlkem768-sha256', 'mlkem1024-sha384']) {
    const page = display.items['ssh-' + method];
    const [row] = page.assessments;
    assert.ok(page.summary.includes(method) && page.summary.includes(revision));
    assert.equal(row.scope.when.draft_profile_revision, revision);
    assert.equal(row.scope.when.draft_profile_confirmed, true);
    assert.equal(row.tier, 'context');
    assert.equal(row.status, 'draft');
    assert.ok(!('reason' in row));
    assert.ok(!('rating' in row));
  }
});

test('algorithm totals count qualified ratings and keep the HKDF analysis separate', () => {
  const uses = Object.values(display.items).filter(t => t.dimension === 'algorithms').flatMap(t => t.assessments);
  const rated = uses.filter(a => a.tier === 'direct' || a.tier === 'scoped');
  assert.equal(uses.length, 144);
  assert.equal(rated.length, 112);
  assert.equal(uses.filter(a => a.tier === 'open').length, 31);
  assert.deepEqual(uses.filter(a => a.tier === 'context'), [get('hkdf', 1)]);
  assert.deepEqual(rated, uses.filter(a => ['weak', 'quantum-vulnerable', 'quantum-safe'].includes(a.status)));
});

test('public JSON omits internal rules, binding identifiers and decision links even in free text', () => {
  const text = JSON.stringify(display);
  assert.equal(display.view, 'reference');
  assert.doesNotMatch(text, /\b(?:R\d+-[A-Z]|M-Q[SV]-\d+|needs_context)\b|#assessment-/i);
  assert.doesNotMatch(text, /"(?:criteria|decision|adjudication|binding_basis|parameters|basis|fact|factId|factIds|facts|factValuations|definitionFact)":/);
  const privateValues = new Set(raw.flatMap(a => [a.id, a.decision, a.path, ...(a.criteria || [])]).filter(Boolean));
  for (const key of privateValues) assert.ok(!text.includes(key), key);
  for (const a of records) assert.ok(!Object.hasOwn(a, 'path'), a.id);
  const notes = referenceNotes(catalog);
  assert.match(notes['rsa-1024-signature:1'].reason, /< 112 bits/);
  assert.match(notes['rsa-2048-signature:1'].reason, /at the project’s classical strength threshold/);
  assert.match(get('rsa-1024-signature').reason, /project’s 112-bit classical strength threshold/);
  assert.match(get('sha-1').reason, /project’s 112-bit classical strength threshold/);
  assert.deepEqual(display.items['rsa-1024-signature'].outcomes, ['weak']);
  assert.deepEqual(display.items.hkdf.outcomes, ['to-confirm', 'adjudicated']);
  assert.equal(display.items.hkdf.assessmentState, 'context');
  assert.doesNotMatch(JSON.stringify(display.items['tls-mlkem1024']), /quantum-safe|quantum-vulnerable|\bweak\b/);
});

test('the same reviewed scope is used by navigation, curves and the assessment owner', () => {
  let ikeUses = 0;
  for (const item of Object.values(catalog.items)) {
    const shown = display.items[item.id];
    assert.deepEqual(shown.outcomes, [...new Set(shown.assessments.map(a => a.status))]);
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
  assert.equal(records.filter(a => a.boundary).length, 282);
  for (const a of records) {
    if (a.boundary) assert.ok(!a.reason?.includes(a.boundary), a.id);
  }
  const changed = structuredClone(catalog);
  changed.items['ikev2-ke-19'].assessments[0].reason += ' A later editorial note.';
  assert.throws(() => planFor(changed), /Atlas case mismatch/);
});

test('reference data fails closed on broken references, unclear provenance and unreviewed copy', () => {
  const invalid = change => {
    const altered = structuredClone(catalog);
    change(altered, altered.items);
    assert.throws(() => referenceView(altered, planFor(altered)));
  };
  const legacy = structuredClone(catalog);
  delete legacy.factValuations;
  assert.deepEqual(referenceView(legacy, planFor(legacy)).items, display.items);
  invalid(c => { c.factValuations = null; });
  invalid(c => { c.factValuations = []; });
  invalid(c => { c.factValuations.extra = null; });
  invalid(c => { c.sources[raw[0].citations[0].source].locator = 'Unrelated passage'; });
  invalid(c => { delete c.factValuations[raw[0].citations[0].fact]; });
  invalid(c => { c.factValuations[raw[0].citations[0].fact] = 'unsupported'; });
  invalid((c, items) => { items['rsa-1024-signature'].assessments[0].binding_basis = []; });
  invalid((c, items) => { items.secp256r1.curveApplications[0].subject = 'aes-128'; });
  invalid((c, items) => { items['ikev2-ke-14'].assessments = []; });
  invalid((c, items) => { items['aes-128'].assessments[0].reason += ' R16-B'; });
});

test('production refuses working copies, mismatched bytes and changes to non-assessment fields', () => {
  assert.throws(() => buildReferenceView(catalog), /edition/);
  if (catalog.snapshot.sha256 === edition.snapshot && digest(input) === edition.catalog) {
    assert.deepEqual(buildReferenceView(catalog, atlas).items, display.items);
  } else {
    assert.throws(() => buildReferenceView(catalog, atlas), /edition/);
  }
  assert.throws(() => planFor(catalog, Buffer.concat([atlas, Buffer.from(' ')])), /edition/);
  const changed = structuredClone(catalog);
  changed.items.openssl.components[0].value += '-different';
  assert.throws(() => referencePlan(changed, atlas, plan.edition), /edition/);
  changed.snapshot.sha256 = '0'.repeat(64);
  assert.throws(() => referenceView(changed, plan), /Invalid reference data/);
});

test('context is distinct from a gap, a mapping, a project inference and a published estimate', () => {
  assert.equal(get('tls-mlkem1024').status, 'draft');
  assert.equal(get('hkdf', 1).status, 'adjudicated');
  assert.match(get('hkdf', 1).boundary, /group estimates.*derived traffic secret/);
  assert.match(get('pbes1').boundary, /DES or RC2.*Password recovery/);
  assert.ok(records.filter(a => a.tier === 'scoped').every(a =>
    a.boundary || a.scope.conditions?.length || Object.keys(a.scope.when ?? {}).length));
  assert.equal(get('hkdf', 0).status, 'to-confirm');
  assert.equal(get('iso-9564').tier, 'open');
  assert.equal(get('iso-9564').mapped, true);
  assert.equal(get('aes-128').tier, 'direct');
  assert.equal(get('rsa-1024-signature').tier, 'scoped');
  assert.equal(get('rsa-1024-signature').mapped, true);
  assert.ok(get('srp-finite-field-groups').citations.some(c => c.valuation === 'source-estimate'));
  const roles = display.items['tr-34'].assessments;
  assert.match(roles.find(a => a.scope.when.key_role === 'KDH signing certificate').boundary, /exporting host/);
  assert.match(roles.find(a => a.status === 'to-confirm').boundary, /recipient key transport/);
  assert.match(get('jose-ml-dsa-44').boundary, /empty signing context.*category is 1/);
  assert.doesNotMatch(get('jose-ml-dsa-65').boundary, /category is 1/);
  for (const suite of ['rs', 'ps']) for (const bits of [256, 384, 512]) {
    const cases = display.items['jose-' + suite + bits].assessments;
    assert.equal(cases.filter(a => a.boundary.includes('below the 2048-bit minimum')).length, 1);
    for (const a of cases) {
      assert.equal(a.boundary.includes('below'), a.scope.when.observed_modulus_length.lt === 2048);
    }
  }
});

test('loss of an unindexed case, a bad projection or a misleading disclosure cannot silently pass', () => {
  const legacy = structuredClone(catalog);
  delete legacy.factValuations;
  legacy.items['rsa-1024-signature'].assessments = [];
  assert.throws(() => planFor(legacy), /Incomplete Atlas assessments/);
  const altered = JSON.parse(atlas);
  altered.projections[0].binding_basis = [];
  const bytes = jsonBytes(altered);
  const changed = structuredClone(catalog);
  changed.snapshot.sha256 = digest(bytes);
  assert.throws(() => planFor(changed, bytes), /projections differ/);
  for (const [id, patch] of [
    ['hkdf:2', { tier: 'scoped', status: 'quantum-vulnerable' }],
    ['tls-mlkem1024:1', { tier: 'scoped', status: 'quantum-safe' }],
    ['rsa-1024-signature:1', { tier: 'direct' }],
    ['aes-128:1', { status: 'weak' }],
  ]) {
    const bad = structuredClone(plan);
    Object.assign(bad.rows[id], patch);
    assert.throws(() => referenceView(catalog, bad), /Invalid reference data/);
  }
});
