import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { reviewPacket, verifyCoverage } from '../../scripts/authority-daily.mjs';
import { archiveInputs } from '../../scripts/authority-impact.mjs';
import { sourceCoverage } from '../../scripts/authority/coverage.mjs';
import { discoveryJobs, discover } from '../../scripts/authority/discovery.mjs';
import { collector, digest } from '../../scripts/authority/fetch.mjs';
import { periodicJobs, periodicUrl, observePeriodic } from '../../scripts/authority/periodic.mjs';
import { reviewSet } from '../../scripts/authority/review-set.mjs';
import { scan, watchPlan } from '../../scripts/authority/scan.mjs';
import { reviewedRows } from '../../scripts/authority/targets.mjs';

const inputs = prepare();
const { atlas, catalog, jobs, periodic, edition } = inputs;
const day = '2026-12-31';

test('only a complete historical plan can recover the former HEAD-only bibliography offline', async () => {
  const legacy = periodic.map(job => job.category === 'bibliography' ? { ...job, method: 'HEAD' } : job);
  const plan = watchPlan(jobs, legacy);
  const historical = archiveInputs(inputs, plan);
  assert.deepEqual(historical.periodic, legacy);
  assert.equal(archiveInputs(inputs, watchPlan(jobs, periodic)), inputs);
  assert.throws(() => archiveInputs(inputs, watchPlan(jobs, legacy.slice(1))), /Unknown historical/);
  assert.throws(() => archiveInputs(inputs, { ...plan, sha256: 'corrupt' }), /Unknown historical/);
  await assert.rejects(scan({ ...inputs, now: Date.now(), previous: { plan }, get: assert.fail }), /policy differs/);
});

test('an isolated notice for every citation reaches its cases, component roles and catalogue pages', () => {
  const pending = [...jobs, ...periodic].flatMap(group => group.refs.map(({ id }) => ({
    id, source: group.key, date: day, changes: [], affected: [{ evidence: id }],
  })));
  const records = reviewedRows(atlas, catalog);
  const items = reviewSet(inputs, { report: { pending, date: day }, documents: {} }, { files: [] });
  assert.equal(items.length, records.evidence.size);
  for (const { id, selected } of items) {
    const usage = atlas.evidence_usage[id] ?? { facts: [], decisions: [], projections: [] };
    for (const kind of ['facts', 'decisions', 'projections']) {
      for (const key of usage[kind]) assert.ok(selected[kind].includes(key), id + '/' + key);
    }
    for (const [kind, keys] of Object.entries(selected)) {
      if (records[kind]) for (const key of keys) assert.ok(records[kind].has(key), kind + '/' + key);
    }
    const pages = new Set([...selected.parents, ...selected.entries, ...selected.references]);
    const cases = new Set([...usage.decisions, ...usage.projections]);
    const facts = new Set(usage.facts);
    for (const page of records.entries.values()) {
      const cited = [page, page.registration, page.paymentGuide, ...page.identifiers, ...page.components];
      if (cited.some(row => row?.sourceIds?.includes(id) || row?.factIds?.some(f => facts.has(f))) ||
          page.assessments.some(row => cases.has(row.id) || row.citations.some(c => c.source === id)) ||
          [...page.relatedAssessments ?? [], ...page.curveApplications ?? []].some(row => cases.has(row.assessmentId))) {
        assert.ok(pages.has(page.id), id + '/' + page.id);
      }
    }
    for (const [key, row] of records.mappings) {
      if (row.sourceIds.includes(id)) assert.ok(selected.mappings.includes(key), id + '/' + key);
    }
  }
});

test('every citation has one explicit policy and the dependency counts are independently exhaustive', () => {
  assert.equal(periodic.length, 220);
  assert.ok(periodic.every(j => j.category !== 'unclassified'));
  assert.equal(periodic.filter(j => j.priority === 'decision').length, 104);
  assert.equal(periodic.filter(j => j.priority === 'projection').length, 3);
  assert.equal(periodic.filter(j => j.method === 'HEAD').length, 22);
  assert.equal(periodic.filter(j => j.category === 'bibliography').length, 26);
  const report = { edition, date: day, lastComplete: {}, coverage: jobs.map(j => ({ key: j.key, status: 'compared' })) };
  const { rows, summary } = sourceCoverage(inputs, report);
  assert.deepEqual(summary, {
    references: 647, daily: 382, periodic: 265, periodicDirect: 116, observedToday: 382,
    outside: 265, incomplete: 0, notDue: 0, manualDue: 0,
    pairs: { facts: 3821, decisions: 1348, projections: 201 },
  });
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal(rows.filter(row => row.observation === 'outside this observation' && row.decisions.length).length, 116);
  const usage = { ...atlas.evidence_usage };
  const id = rows.find(r => r.decisions.length).id;
  usage[id] = { ...usage[id], decisions: [] };
  assert.throws(() => sourceCoverage({ ...inputs, atlas: { ...atlas, evidence_usage: usage } }, report), /usage differs/);
  assert.throws(() => sourceCoverage({ ...inputs, periodic: periodic.slice(1) }, report), /exhaustive/);
});

test('shared URLs retain both locators and use the higher priority. Unknown hosts are never fetched', async () => {
  const url = 'https://docs.openssl.org/3.5/page/';
  const sources = [{ id: 'a', url }, { id: 'b', url: url + '#other' }, { id: 'c', url: 'https://other.example/' }];
  const grouped = periodicJobs({ evidence: sources, evidence_usage: {
    a: { decisions: [], projections: [] }, b: { decisions: ['use'], projections: [] },
  } }, { sources: {} }, []);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].interval, 7);
  assert.deepEqual(grouped[0].refs, sources.slice(0, 2));
  await assert.rejects(observePeriodic(grouped[1], () => assert.fail('unexpected fetch')), /monitoring policy/);
  for (const bad of ['http://docs.openssl.org/', 'https://user@docs.openssl.org/', 'https://docs.openssl.org:8443/',
    'https://docs.openssl.org.example/', 'https://127.0.0.1/', 'https://www.iso.org/']) {
    assert.throws(() => periodicUrl(bad, url), /Unsupported/);
  }
});

test('HEAD checks never consume bodies or follow cross-origin redirects. Missing validators fail closed', async () => {
  const job = periodic.find(j => j.method === 'HEAD');
  const get = response => collector({ resolveUrl: periodicUrl, request: async (url, options) => {
    assert.equal(url, job.url);
    assert.equal(options.method, 'HEAD');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    return response;
  } });
  const sample = await observePeriodic(job, get(new Response(null, { headers: { etag: '"edition-one"' } })));
  assert.equal(sample.observation.metadata.kind, 'metadata');
  assert.ok(!JSON.stringify(sample).includes('edition-one'));
  await assert.rejects(observePeriodic(job, get(new Response(null))), /validator/);
  await assert.rejects(observePeriodic(job, get(new Response(null, { status: 302, headers: {
    location: 'http://localhost/redirect',
  } }))), /Unsupported/);
  await assert.rejects(get(null)(job.url, 'POST'), /Unsupported/);
  const pdf = periodic.find(j => j.method === 'GET' && j.url.endsWith('.pdf'));
  await assert.rejects(observePeriodic(pdf, async url => ({
    url, bytes: Buffer.from('<html>'), sha256: digest('<html>'),
  })), /PDF/);
});

test('the periodic pass carries last success, retries incomplete groups and preserves two directions of change', async () => {
  const job = periodic.find(j => j.interval === 7);
  const plan = { jobs: [], periodic: [job], atlas, catalog, edition };
  let calls = 0;
  const run = (date, body, previous) => scan({
    ...plan, previous, now: Date.parse(date + 'T06:07:00+08:00'),
    get: async url => {
      calls++;
      if (body === null) throw Error('Missing metadata');
      const bytes = Buffer.from('%PDF-' + body);
      return { url, bytes, sha256: digest(bytes) };
    },
  });
  const initial = await run('2026-12-25', 'A');
  const carry = await run('2026-12-26', 'B', initial);
  const packet = reviewPacket(plan, carry, null);
  assert.equal(calls, 1);
  assert.equal(packet.report.sources.periodic.notDue, 1);
  assert.equal(packet.report.sources.periodic.complete, 0);
  assert.equal(carry.coverage[0].next, '2027-01-01');
  const failed = await run('2027-01-01', null, carry);
  assert.equal(failed.errors[0].lastComplete, '2026-12-25');
  assert.equal(failed.coverage[0].status, 'incomplete');
  assert.deepEqual(failed.records[job.key], initial.records[job.key]);
  const changed = await run('2027-01-02', 'B', failed);
  assert.equal(changed.pending.length, 1);
  assert.equal(changed.pending[0].documents.before.files[0].sha256, digest('%PDF-A'));
  assert.equal(changed.pending[0].documents.after.files[0].sha256, digest('%PDF-B'));
  assert.ok(changed.pending[0].affected.length);
  const reverse = await run('2027-01-09', 'A', changed);
  assert.equal(reverse.pending.length, 2);
  assert.equal(reverse.pending[1].documents.after.files[0].sha256, digest('%PDF-A'));
  assert.equal(calls, 4);
  verifyCoverage(plan, reverse);
  assert.throws(() => verifyCoverage(plan, { ...reverse, plan: { ...reverse.plan, sha256: 'stale' } }), /inventory/);
  assert.throws(() => verifyCoverage(plan, { ...reverse, coverage: [] }), /inventory/);
});

test('discovery separates previously unknown publications, new editions, removals and inaccessible indexes', () => {
  const [rfc, draft, nist] = discoveryJobs(jobs);
  const id = 'draft-example-mlkem-extension';
  const primary = [{ id: '123', type: 'rfc' }, { type: 'draft', id: 'draft-known-tls' }];
  const fake = {
    errors: {}, current: new Map([[id, '01'], ['draft-known-tls', '02'], ['draft-outside', '00']]),
    series: new Map([[id, { status: 'Active', revision: '01', date: day }]]),
    index: { entries: new Map([['123', { title: 'TLS' }], ['124', { title: 'General', updates: ['RFC0123'] }],
      ['125', { title: 'Other' }]]) },
  };
  const read = (job, prior) => discover(job, fake, primary, {}, day, prior);
  const initial = read(draft);
  assert.deepEqual(initial.changes, []);
  assert.deepEqual(Object.keys(initial.observation.candidates), [id]);
  fake.current.set(id, '02');
  assert.throws(() => read(draft, initial.observation), /Conflicting/);
  fake.series.get(id).revision = '02';
  assert.equal(read(draft, initial.observation).changes[0].after.revision, '02');
  fake.current.delete(id);
  assert.equal(read(draft, initial.observation).changes[0].after, null);
  const first = read(rfc);
  assert.deepEqual(Object.keys(first.observation.candidates), ['rfc124']);
  fake.index.entries.set('126', { title: 'Signatures in a new protocol' });
  assert.equal(read(rfc, first.observation).changes[0].path[2], 'rfc126');
  fake.errors.index = 'unavailable';
  assert.throws(() => read(rfc, first.observation), /RFC index/);
  const nistJobs = [{ type: 'nist', key: 'nist:a', id: 'https://csrc.nist.gov/pubs/sp/800/1/final' }];
  const records = { 'nist:a': { checked: day, observed: { files: { page: {
    type: 'html', publications: ['/pubs/sp/800/1/final', '/pubs/sp/800/2/ipd'],
  } } } } };
  const index = discover(nist, fake, nistJobs, records, day);
  assert.deepEqual(Object.keys(index.observation.candidates), ['/pubs/sp/800/2/ipd']);
  records['nist:a'].observed.files.page.projectLinks = [
    '/Projects/crypto-transitions', '/projects/crypto-transitions', '/News/2026/algorithm-update',
  ];
  const next = discover(nist, fake, nistJobs, records, day, index.observation);
  assert.deepEqual(Object.keys(next.observation.candidates).sort(), [
    '/news/2026/algorithm-update', '/projects/crypto-transitions', '/pubs/sp/800/2/ipd',
  ]);
  assert.equal(next.observation.candidates['/news/2026/algorithm-update'].url,
    'https://csrc.nist.gov/News/2026/algorithm-update');
  assert.throws(() => discover(nist, fake, nistJobs, records, '2027-01-01'), /current publication/);
});

test('all 220 supplementary targets are exercised offline, including priority, partial results and carried dates', async () => {
  const calls = [];
  const plan = { atlas, catalog, jobs: [], periodic, edition };
  const run = (date, previous) => scan({
    ...plan, previous, now: Date.parse(date + 'T06:37:00+08:00'),
    get: async (url, method) => {
      calls.push([url, method]);
      if (!previous && url === periodic[0].url) throw Error('Offline outage fixture');
      const bytes = Buffer.from('%PDF-synthetic');
      return { url, bytes, sha256: digest(bytes) };
    },
  });
  const first = await run(day);
  const packet = reviewPacket(plan, first, null);
  assert.equal(packet.exitCode, 1);
  assert.equal(packet.first, 219);
  assert.deepEqual(new Map(calls), new Map(periodic.map(group => [group.url, group.method])));
  assert.equal(calls.length, 220);
  assert.ok(calls.slice(0, 104).every(([url]) => periodic.find(job => job.url === url).priority === 'decision'));
  assert.equal(first.errors[0].source, periodic[0].key);
  assert.ok(first.errors[0].affected.some(row => row.impact?.decisions.length));
  const resumed = await run('2027-01-01', first);
  assert.equal(calls.length, 221);
  const result = reviewPacket(plan, resumed, null);
  assert.equal(result.exitCode, 0);
  assert.equal(result.first, 1);
  assert.equal(result.report.sources.periodic.notDue, 219);
  verifyCoverage(plan, result.report);
  const bad = structuredClone(result.report);
  bad.coverage.find(row => row.status === 'not due').next = '2026-01-01';
  assert.throws(() => verifyCoverage(plan, bad), /due date/);
  await assert.rejects(run('2027-01-02', { ...resumed, plan: { version: 2 } }), /policy differs/);
});
