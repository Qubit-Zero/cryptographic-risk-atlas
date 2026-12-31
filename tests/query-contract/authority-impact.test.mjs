import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { reviewPacket } from '../../scripts/authority-daily.mjs';
import { reviewImpact } from '../../scripts/authority-impact.mjs';
import { checkRelease, reconcile } from '../../scripts/authority/acceptance.mjs';
import { digest } from '../../scripts/authority/fetch.mjs';
import { matchPrior } from '../../scripts/authority/history.mjs';
import { buildLedger, pendingForm, saveLedger } from '../../scripts/authority/ledger.mjs';
import { extraTerms, searchResidue } from '../../scripts/authority/residue.mjs';
import { reviewSet } from '../../scripts/authority/review-set.mjs';
import { fingerprint } from '../../scripts/authority/scan.mjs';
import { reviewedRows } from '../../scripts/authority/targets.mjs';
import { referenceFiles } from '../../scripts/banking/reference-view.mjs';
import { checksumText } from '../../scripts/candidate/verify.mjs';
import { jsonBytes } from '../../scripts/cli-files.mjs';
import { distributionFiles } from '../../scripts/distribution/build.mjs';

const inputs = prepare();
const { atlas, jobs, edition } = inputs;
const job = jobs.find(j => j.refs.some(ref => ref.id === 'draft-sshm-mlkem-04'));
const revision = 'draft-harrison-sshm-mlkem-04';
const date = '2026-12-31';
const now = Date.parse(date + 'T06:07:00+08:00');
const lookupMethods = [['mlkem512-sha256', 128], ['mlkem768-sha256', 192], ['mlkem1024-sha384', 256]];
const original = { url: job.url + '-04.txt', sha256: digest('old') };
const replacement = { url: 'https://www.ietf.org/archive/id/draft-example-04.txt', sha256: digest('new') };
const changes = [{ path: ['series', 'status'], before: 'current', after: 'replaced', replacement: 'draft-example' }];
const key = fingerprint([job.key, changes]);
const alert = { date, id: fingerprint([key, date]).slice(0, 20), key, source: job.key, url: job.url, changes,
  affected: [{ evidence: job.refs[0].id }], documents: { before: { files: [original] }, after: { files: [replacement] } } };
const state = {
  edition, date, started: new Date(now).toISOString(), errors: [], feedErrors: {}, pending: [alert], missedDays: 0,
  coverage: jobs.map(group => ({ key: group.key, status: 'compared', references: group.refs.length,
    rows: 0, files: 1, units: 1, errata: 0, scanned: [] })),
  records: {}, reviews: [],
};
const packet = reviewPacket(inputs, state, { run: 1, conclusion: 'success' }, now);
const files = [
  ['guides/other.md', 'Unlinked text\nThe method cites draft-harrison-\nsshm-mlkem-04.'],
  ['releases/example.json', '{"method":"mlkem512_sha256"}'],
  ['notes.md', 'This additional phrase is only in this file.'],
];
const { ledger, coverage } = buildLedger(inputs, packet, {}, { files, terms: { [alert.id]: ['additional phrase'] } });
const candidate = { ...edition, distribution: 'test' };

test('the review set covers raw citations, conditions, alias hits, navigation and supplementary text', () => {
  const [item] = ledger.items;
  assert.equal(item.link, '../alerts.json#/pending/0');
  assert.equal(item.selected.facts.length, 12);
  assert.equal(item.selected.bindings.length, 6);
  assert.equal(item.selected.decisions.length, 3);
  assert.equal(item.selected.identifiers.length, 3);
  assert.deepEqual(item.selected.parents, ['ssh']);
  assert.equal(item.selected.entries.length, 3);
  assert.ok(item.selected.conditions.includes('ssh-mlkem512-sha256-kem-secret-decision/draft_profile_confirmed'));
  assert.ok(item.selected.conditions.includes('ssh-mlkem512-sha256-kem-secret-decision/draft_profile_revision'));
  assert.ok(item.coCitations.includes('iana-ssh-mlkem-methods'));
  assert.deepEqual(item.selected.files, files.map(([path]) => path));
  assert.deepEqual(item.residue[0].hits[0].lines, [2]);
  assert.equal(item.residue[1].area, 'historical');
  assert.ok(!item.current);
  assert.equal(item.original.after.files[0].sha256, replacement.sha256);
  assert.throws(() => reviewSet(inputs, packet, { files, terms: { unknown: ['extra words'] } }), /unknown alert/);
});

test('a historical notice cannot acquire the current document as its original. Removing supplied edges cannot narrow the scope', () => {
  const prior = structuredClone(packet);
  const [row] = prior.report.pending;
  row.date = '2026-12-29';
  row.affected = [];
  delete row.documents;
  prior.documents[job.key] = { files: [replacement] };
  const [item] = reviewSet(inputs, prior, { files: [] });
  assert.equal(item.original, null);
  assert.deepEqual(item.current.files, [replacement]);
  assert.equal(item.selected.decisions.length, 3);
  row.affected.push({ evidence: 'other' });
  assert.throws(() => reviewSet(inputs, prior, { files: [] }), /Unknown affected/);
});

test('a prior finding is reusable only for identical documents, version, scope and alert occurrence', () => {
  const documents = { [job.key]: { metadata: { status: 'current' }, files: [original] } };
  const current = { ...packet, report: { ...packet.report, date: '2027-01-01' }, documents };
  const prior = { report: packet.report, context: { origin: packet.origin, documents, exitCode: 2 },
    review: { origin: packet.origin, edition, date, items: [{ ...alert, documents: documents[job.key] }] } };
  assert.ok(matchPrior(current, alert, prior).reusable);
  assert.equal(matchPrior(current, { ...alert, id: 'different-occurrence' }, prior), undefined);
  assert.equal(matchPrior(current, { ...alert, affected: [] }, prior), undefined);
  const partial = { ...current, exitCode: 1 };
  assert.equal(matchPrior(partial, alert, prior).reusable, false);
  const changed = { ...current, documents: { [job.key]: { files: [replacement] } } };
  const result = matchPrior(changed, alert, prior);
  assert.equal(result.reusable, false);
  assert.deepEqual(result.original.after.files, [original]);
});

test('same-day expansion binds its exact parent and never substitutes newer files for carried alerts', () => {
  const historic = { ...alert };
  delete historic.documents;
  const priorFiles = { files: [original] }, liveFiles = { files: [replacement] };
  const origin = { run: 10, name: 'authority-observation-1' };
  const prior = {
    report: { ...packet.report, pending: [historic] },
    context: { origin, documents: { [job.key]: priorFiles }, exitCode: 2 },
    review: { origin, edition, date, items: [{ ...historic, documents: priorFiles }] },
  };
  const expandedFrom = { ...origin, started: prior.report.started, pending: [historic.id] };
  const current = { ...packet, report: { ...prior.report, expandedFrom }, documents: { [job.key]: liveFiles } };
  const [item] = reviewSet(inputs, current, { files: [] });
  assert.equal(item.original, null);
  assert.deepEqual(item.current, liveFiles);
  const matched = matchPrior(current, historic, prior);
  assert.equal(matched.reusable, false);
  assert.deepEqual(matched.original.after, priorFiles);
  for (const changed of [{ run: 11 }, { name: 'authority-observation-2' }, { pending: [] }, { started: 'wrong' }]) {
    const report = { ...current.report, expandedFrom: { ...expandedFrom, ...changed } };
    assert.equal(matchPrior({ ...current, report }, historic, prior), undefined);
  }
});

test('live and serialized packets agree when a publisher has no errata section', () => {
  const observed = {
    metadata: { status: 'current' },
    files: { [original.url]: { ...original, type: 'draft', units: {} } },
  };
  const live = reviewPacket(inputs, { ...state, records: { [job.key]: { checked: date, observed } } },
    packet.origin, now);
  const stored = JSON.parse(JSON.stringify(live));
  assert.deepEqual(live.documents, stored.documents);
  assert.ok(!Object.hasOwn(live.documents[job.key], 'errata'));
  const earlier = { report: stored.report, context: stored, review: {
    origin: stored.origin, date, edition, items: [{ ...alert, documents: stored.documents[job.key] }],
  } };
  const today = { ...live, report: { ...live.report, date: '2027-01-01' } };
  assert.equal(matchPrior(today, alert, earlier).reusable, true);
});

test('residue checks treat terms as literal data and preserve every location', () => {
  const hits = searchResidue([['x', ['ML-KEM_768', 'literal.*text']]],
    [['guide.md', 'ＭＬＫＥＭ７６８\nml kem-768\nLiteral unrelated text']]).get('x')[0];
  assert.deepEqual(hits.hits, [{ term: 'ML-KEM_768', lines: [1, 2] }]);
  const codes = searchResidue([['y', ['4590']]], [['notes.txt', 'Group 4590\nOther 14590\n4590a']]);
  assert.deepEqual(codes.get('y')[0].hits[0].lines, [1]);
  assert.throws(() => extraTerms(['abc']), /literal/);
  assert.throws(() => extraTerms(Array(33).fill('accepted')), /literal/);
});

test('private outputs are reproducible, preserve human files, and refuse mismatched content', t => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-impact-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { path } = saveLedger(root, { ledger, coverage });
  const human = join(path, 'review.json');
  writeFileSync(human, 'keep');
  const form = JSON.parse(readFileSync(join(path, 'pending.json')));
  assert.ok(form.items[0].targets.every(row => row.action === 'pending' && row.confirmedBy === null));
  assert.equal(saveLedger(root, { ledger, coverage }).path, path);
  assert.equal(readFileSync(human, 'utf8'), 'keep');
  const revised = saveLedger(root, { ledger: { ...ledger, missedDays: 1 }, coverage });
  assert.notEqual(revised.path, path);
  writeFileSync(join(path, 'impact.md'), 'human record');
  assert.throws(() => saveLedger(root, { ledger, coverage }), /differs/);
  assert.equal(readFileSync(join(path, 'impact.md'), 'utf8'), 'human record');
  assert.throws(() => reviewImpact(['--inbox', root]), /private authority inbox/);
  assert.ok(!existsSync(join(root, 'alerts.json')));
});

function queryCases(value, bits) {
  const id = 'ssh-' + value + '-kem-secret-decision';
  const when = { key_exchange: value, method_selected: true, kem_operation_compliant: true,
    exchange_completed: true, rbg_strength: { eq: bits, unit: 'bits' } };
  const base = { protocol: 'SSH', use: 'key-establishment', property: 'shared-secret-confidentiality',
    threat: 'An adversary with quantum computing capabilities.' };
  const versioned = { ...when, draft_profile_revision: revision };
  const confirmed = { ...when, draft_profile_confirmed: true };
  return [['conditional', {}], ['conditional', { ...base, when: versioned }],
    ['conditional', { ...base, when: confirmed }],
    ['excluded', { ...base, when: { ...confirmed, draft_profile_revision: 'draft-harrison-mlkem-ssh-01' } }],
    ['excluded', { ...base, when: { ...versioned, draft_profile_confirmed: false } }],
    ['matched', { ...base, when: { ...versioned, draft_profile_confirmed: true } }]]
    .map(([expected, observations]) => ({ id, value, namespace: 'iana.ssh.kex', observations,
      before: expected, after: expected, legacy: expected === 'matched' }));
}

// Synthetic records exist only in process memory. No live receipt is created.
function example() {
  const form = pendingForm(ledger);
  form.candidate = candidate;
  const [row] = form.items;
  const proof = { verified: true, locator: 'Section 1', status: 'draft' };
  row.sourceCheck = { scope: 'Synthetic scope', before: { ...proof, ...original, version: '01' },
    after: { ...proof, ...replacement, version: '04' } };
  for (const target of row.targets) {
    Object.assign(target, { action: 'retain', reason: 'Synthetic control', confirmedBy: 'Test fixture' });
    if (target.kind === 'conditions') target.compatibility = 'equivalent';
  }
  row.probes = lookupMethods.flatMap(([value, bits]) => queryCases(value, bits));
  return form;
}

test('the earlier SSH series remains historical across the Atlas and all three catalogue summaries', () => {
  const historical = atlas.evidence_usage['draft-ssh-mlkem-01'];
  const successor = atlas.evidence_usage['draft-sshm-mlkem-04'];
  const stems = lookupMethods.map(([value]) => 'ssh-' + value).sort();
  assert.deepEqual(historical, { facts: stems.map(id => id + '-definition'), decisions: [], projections: [] });
  assert.deepEqual(successor.decisions, stems.map(id => id + '-kem-secret-decision'));
  assert.equal(successor.facts.length, 12);
  assert.equal(job.refs.find(ref => ref.id === 'draft-sshm-mlkem-04').revision, '04');
  for (const id of stems) {
    const entry = inputs.catalog.items[id];
    assert.ok(entry.summary.includes(revision));
    assert.ok(!entry.summary.includes('draft-harrison-mlkem-ssh-01'));
    assert.ok(entry.sourceIds.includes('draft-sshm-mlkem-04'));
    assert.ok(entry.sourceIds.includes('draft-ssh-mlkem-01'));
    const decision = atlas.decisions.find(row => row.id === id + '-kem-secret-decision');
    assert.equal(decision.scope.when.draft_profile_revision, revision);
    assert.equal(decision.scope.when.draft_profile_confirmed, true);
    assert.equal(entry.specificationStatus, 'draft');
  }
});

test('SSH profile and revision boundaries run against each named method in the actual snapshot', () => {
  const form = example();
  const [row] = form.items;
  assert.equal(row.probes.length, 18);
  assert.equal(reconcile(ledger, form, inputs, inputs, candidate).reconciled, row.targets.length);
  row.probes[0].after = 'matched';
  assert.throws(() => reconcile(ledger, form, inputs, inputs, candidate), /Unexpected applicability/);
});

test('incomplete, forged, missing or repeated records and incompatible old booleans cannot close the review', () => {
  const failures = [
    [form => { form.ledger = 'stale'; }, /different ledger/],
    [form => { form.candidate = {}; }, /different ledger/],
    [form => form.items.pop(), /Missing alert/],
    [form => form.items.push(form.items[0]), /duplicate/],
    [(_, row) => { row.key = 'other'; }, /stale/],
    [(_, row) => { row.sourceCheck.after.sha256 = digest('wrong edition'); }, /original receipt/],
    [(_, row) => { row.sourceCheck.before.verified = false; }, /passage/],
    [(_, row) => row.targets.pop(), /Missing disposition/],
    [(_, row) => row.targets.push(row.targets[0]), /Duplicate/],
    [(_, row) => { row.targets[0].action = 'pending'; }, /Unresolved/],
    [(_, row) => { row.targets[0].action = 'revise'; }, /conflicts/],
    [(_, row) => { row.targets[0].action = 'withdraw'; }, /conflicts/],
    [(_, row) => { row.targets[0].replacement = 'another'; }, /Unexpected replacement/],
    [(_, row) => { row.targets.find(t => t.kind === 'conditions').action = 'revise'; }, /conflicts/],
    [(_, row) => { row.targets.find(t => t.kind === 'mappings').action = 'withdraw'; }, /conflicts/],
    [(_, row) => { row.targets[0].confirmedBy = null; }, /Unresolved/],
    [(_, row) => { row.targets.find(t => t.kind === 'conditions').compatibility = null; }, /historical condition/],
    [(_, row) => { row.probes = row.probes.filter(p => p.before !== 'excluded'); }, /boundaries/],
    [(_, row) => { row.probes = row.probes.filter(p => p.before !== 'conditional' || !p.observations.when); }, /isolated/],
    [(_, row) => { row.probes = row.probes.filter(p => p.observations.when?.draft_profile_revision !==
      'draft-harrison-mlkem-ssh-01'); }, /isolated.*draft_profile_revision/],
    [(_, row) => {
      row.targets.find(t => t.id.endsWith('/draft_profile_confirmed')).compatibility = 'incompatible';
    }, /Legacy/],
  ];
  for (const [mutate, expected] of failures) {
    const form = example();
    mutate(form, form.items[0]);
    assert.throws(() => reconcile(ledger, form, inputs, inputs, candidate), expected);
  }
  assert.throws(() => reconcile({ ...ledger, exitCode: 1 }, example(), inputs, inputs, candidate), /Incomplete/);
});

test('each component role and each parameter owner gets an independent disposition', () => {
  const rows = reviewedRows(atlas, inputs.catalog);
  assert.equal(rows.mappings.size, 831);
  assert.equal(atlas.parameters.length, 524);
  assert.equal(rows.parameters.size, 524 + 79); // Fact values plus independently reviewed binding values.
  const source = id => {
    const group = [...jobs, ...inputs.periodic].find(g => g.refs.some(ref => ref.id === id));
    const item = { ...alert, source: group.key, affected: [{ evidence: id }] };
    return reviewSet(inputs, { ...packet, report: { ...packet.report, pending: [item] } }, { files: [] })[0].selected;
  };
  const selected = source('rfc8998-tls13-sm2-signature');
  const roles = selected.mappings.filter(id => id.startsWith('sm2/curve-sm2/')).map(id => rows.mappings.get(id).role);
  assert.deepEqual(roles.sort(), ['Encryption curve', 'Key exchange curve', 'Signature curve']);
  const fact = rows.facts.get('hmac-sha256-variant');
  const ids = source(fact.evidence[0]).parameters;
  for (const kind of ['binding', 'fact']) assert.ok(ids.includes(kind + '/hmac-sha256-variant/hash_algorithm'));
  const component = inputs.catalog.items.sm2.components[0];
  const duplicate = { ...inputs.catalog, items: { sm2: { id: 'sm2', components: [component, component] } } };
  assert.throws(() => reviewedRows(atlas, duplicate), /Ambiguous review target/);
});

test('a discovery keeps new IDs distinct and follows an update relationship back to its cited RFC', () => {
  const rfc = jobs.find(group => group.key === 'rfc:9846');
  const item = {
    ...alert, source: 'discovery:rfc', affected: [],
    changes: ['rfc10001', 'rfc10002'].map(id => ({
      discovery: true, path: ['discovery', 'rfc', id], before: null, after: { related: ['9846'] },
    })),
  };
  const [result] = reviewSet(inputs, { ...packet, report: { ...packet.report, pending: [item] } }, { files: [] });
  assert.deepEqual(result.selected.candidates, ['rfc10001', 'rfc10002']);
  assert.ok(rfc.refs.every(ref => result.selected.evidence.includes(ref.id)));
  assert.ok(result.selected.decisions.length);
});

test('the website and every download file must match the approved edition, even after rehashing a modified bundle', t => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-delivery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, 'site'), bundle = join(root, 'bundle');
  mkdirSync(site);
  const bytes = jsonBytes(atlas);
  const expected = referenceFiles(JSON.parse(readFileSync('banking-catalog.json')), bytes);
  for (const [name, value] of Object.entries({ ...expected, 'public.json': bytes })) writeFileSync(join(site, name), value);
  const payload = distributionFiles('2000.1.1', bytes, '0'.repeat(64));
  for (const [name, value] of payload) {
    const file = join(bundle, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  }
  const sums = join(bundle, 'SHA256SUMS');
  writeFileSync(sums, checksumText(payload));
  const check = () => checkRelease(inputs, inputs, { site, bundle });
  assert.equal(check().snapshot, edition.snapshot);
  const changed = { ...inputs, edition: { ...edition, snapshot: digest('earlier') } };
  assert.throws(() => checkRelease(changed, inputs, { site, bundle }), /receipt/);
  const plan = join(site, 'reference-plan.json');
  writeFileSync(plan, 'different plan');
  assert.throws(check, /Website differs/);
  writeFileSync(plan, expected['reference-plan.json']);
  const name = 'scripts/query.mjs';
  payload.set(name, Buffer.from('different query'));
  writeFileSync(join(bundle, name), payload.get(name));
  assert.throws(check, /SHA-256 mismatch/);
  writeFileSync(sums, checksumText(payload));
  assert.throws(check, /Distribution and reviewed files differ/);
});
