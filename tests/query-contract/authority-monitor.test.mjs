import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { reviewPacket } from '../../scripts/authority-daily.mjs';
import { collector, digest } from '../../scripts/authority/fetch.mjs';
import { impacts, officialUrl } from '../../scripts/authority/inventory.mjs';
import { readStore, runOnce } from '../../scripts/authority/store.mjs';

const prepared = prepare();
const { atlas, catalog, jobs, edition } = prepared;
const registry = jobs.find(t => t.id === 'jose');
const fixture = readFileSync(new URL('../data-validation/fixtures/jose-row-dates.xml', import.meta.url));
const altered = Buffer.from(fixture.toString().replace('AES GCM using 128-bit key', 'Example field replacement'));

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'authority test '));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = name => join(directory, name);
  const report = () => JSON.parse(readFileSync(path('alerts.json')));
  const state = () => readStore(path('observations.json.gz'), edition);
  const run = (day, bytes = fixture, opts = {}) => runOnce({
    atlas, catalog, jobs: [registry], directory, edition,
    get: async () => ({ bytes }), now: Date.parse(day + 'T06:00:00+08:00'), ...opts,
  });
  return { run, path, report, state };
}

test('each watched source has an impact path, including catalogue-only citations and NIST DOIs', () => {
  const records = jobs.flatMap(t => t.refs);
  const actual = impacts(atlas, catalog, records);
  assert.equal(new Set(records.map(t => t.id)).size, records.length);
  assert.ok(actual.every(t => t.catalogueEntries.length || t.impact?.subjects.length));
  assert.ok(actual.find(t => t.evidence === 'aes-standard').catalogueEntries.includes('aes-128'));
  assert.ok(jobs.some(t => t.url.endsWith('/sp/800/108/r1/upd1/final') && t.refs.some(r => r.url.includes('10.6028'))));
  const parameters = actual.find(t => t.evidence === 'nist-sp800-57pt1r5-table2-asymmetric-strengths').impact;
  const name = 'dsa-1024-160-signature-specialization';
  assert.ok(parameters.bindings.includes(name));
  assert.deepEqual(parameters.parameterFacts.filter(p => p.binding === name).map(p => p.name).sort(), ['L', 'N']);
  assert.ok(parameters.uses.every(r => r.scope.entity && r.facts.length > 0));
  assert.ok(jobs.some(t => t.type === 'draft' && t.refs.length > 1));
  assert.ok(jobs.every(t => t.url === officialUrl(t.url)));
  assert.throws(() => prepare({ catalogPath: 'banking-catalog.json' }), /Supply both/);
});

test('06:00 in Shanghai is inclusive and a repeat call makes no request even after a partial run', async t => {
  const { run, report } = setup(t);
  let calls = 0;
  const get = async () => { calls++; return { bytes: fixture }; };
  const start = Date.parse('2026-12-30T22:00:00Z');
  const early = await run('', null, { now: start - 1, get });
  assert.equal(early.action, 'not due');
  assert.equal(calls, 0);
  const first = await run('', null, { now: start, get });
  assert.equal(first.date, '2026-12-31');
  assert.equal(first.exitCode, 0);
  assert.equal(report().coverage[0].status, 'first observation');
  assert.equal((await run('', null, { now: start + 60_000, get })).action, 'already checked');
  assert.equal(calls, 1);
  const next = await run('2027-01-01', Buffer.from('<html/>'));
  assert.equal(next.exitCode, 1);
  assert.equal(report().errors[0].lastComplete, '2026-12-31');
  assert.equal((await run('2027-01-01', null, { get })).exitCode, 1);
  assert.equal(calls, 1);
});

test('06:37 collects after a missed primary and reuses a completed 06:07 slot', async t => {
  const { run, state } = setup(t);
  let calls = 0;
  const slot = stamp => run('', null, {
    now: Date.parse(stamp + ':00+08:00'), get: async () => { calls++; return { bytes: fixture }; },
  });
  assert.equal((await slot('2026-12-01T06:07')).action, 'checked');
  const primary = state();
  assert.equal((await slot('2026-12-01T06:37')).action, 'already checked');
  assert.deepEqual(state(), primary);
  assert.equal(calls, 1);
  assert.equal((await slot('2026-12-02T06:37')).action, 'checked');
  assert.equal(calls, 2);
  assert.equal(state().coverage[0].status, 'compared');
});

test('the first manual expansion keeps gaps, notices and prior observations and cannot repeat', async t => {
  const { run, state } = setup(t);
  await run('2026-12-01');
  await run('2026-12-03', altered);
  const prior = state();
  assert.equal(prior.pending.length, 1);
  assert.equal(prior.missedDays, 1);
  const extendFrom = { run: 10, name: 'authority-observation-1' };
  const periodic = [prepared.periodic.find(row => !row.url.endsWith('.pdf'))];
  let calls = 0;
  const options = { periodic, getPeriodic: async url => {
    calls++;
    return { url, bytes: fixture, sha256: digest(fixture) };
  } };
  assert.equal((await run('2026-12-03', altered, options)).action, 'already checked');
  assert.equal(calls, 0);
  const expand = day => run(day, altered, { ...options, extendFrom });
  await assert.rejects(expand('2026-12-04'), /same-day/);
  assert.equal((await expand('2026-12-03')).action, 'expanded');
  const expanded = state();
  assert.deepEqual(expanded.pending, prior.pending);
  assert.deepEqual(expanded.expandedFrom, { ...extendFrom, started: prior.started, pending: [prior.pending[0].id] });
  assert.equal(expanded.missedDays, 1);
  assert.equal(expanded.coverage.length, 2);
  assert.equal(expanded.records[periodic[0].key].checked, '2026-12-03');
  assert.equal(reviewPacket({ edition, jobs: [registry], periodic }, expanded, null).first, 1);
  await assert.rejects(expand('2026-12-03'), /same-day/);
  assert.equal((await run('2026-12-03', altered, options)).action, 'already checked');
  assert.deepEqual(state(), expanded);
  assert.equal(calls, 1);
});

test('registry XML receipts follow each change and reversal separately from current coverage', async t => {
  const { run, state } = setup(t);
  const packet = () => reviewPacket({ edition, jobs: [registry] }, state(), null);
  await run('2026-12-01');
  assert.equal(packet().documents[registry.key].files[0].sha256, digest(fixture));
  const changed = Buffer.from(altered.toString().replace('2026-11-16', '2026-12-02'));
  await run('2026-12-02', changed);
  const doc = packet().documents[registry.key];
  assert.deepEqual(doc.metadata, { date: '2026-12-02', updated: '2026-12-02', status: 'review' });
  assert.deepEqual(doc.files, [{ url: registry.url, resolved: registry.url, sha256: digest(changed), type: 'xml' }]);
  await run('2026-12-03');
  const [forward, reverse] = packet().report.pending;
  assert.deepEqual(forward.registry.before, { date: '2026-12-01', updated: '2026-11-16', sha256: digest(fixture) });
  assert.equal(forward.registry.after.sha256, digest(changed));
  assert.equal(reverse.registry.before.sha256, digest(changed));
  assert.equal(reverse.registry.after.sha256, digest(fixture));
  assert.equal(reverse.registry.after.date, '2026-12-03');
  assert.equal(packet().documents[registry.key].files[0].sha256, digest(fixture));
  await run('2026-12-04', Buffer.from('invalid'));
  assert.equal(packet().exitCode, 1);
  assert.equal(packet().documents[registry.key], undefined);
  assert.deepEqual(packet().report.pending, [forward, reverse]);
});

test('field-only changes, repeated warnings and reversals preserve manual review and the immutable dataset', async t => {
  const { run, report, path, state } = setup(t);
  const hash = digest(JSON.stringify(atlas));
  await run('2026-12-01');
  const day2 = await run('2026-12-02', altered);
  assert.equal(day2.exitCode, 2);
  const first = report().pending[0];
  assert.equal(first.changes[0].code, 'A128GCM');
  assert.deepEqual(first.affected[0].impact.subjects, ['jose-a128gcm']);
  assert.ok(readFileSync(path('report.md'), 'utf8').includes('jose-a128gcm'));
  assert.equal((await run('2026-12-03', altered)).open, 1);
  assert.equal((await run('2026-12-04')).open, 2);
  const second = report().pending[1];
  assert.notEqual(second.id, first.id);
  const review = { id: first.id, reviewer: 'Test reviewer', note: 'Compared the observation.' };
  const noNetwork = () => { throw Error('No collection during acknowledgement'); };
  const ack = await run('2026-12-04', null, { review, get: noNetwork });
  assert.equal(ack.open, 1);
  assert.equal(state().reviews[0].alert.id, first.id);
  assert.equal(report().ratingsModified, false);
  await assert.rejects(run('2026-12-04', null, { review }), /Unknown/);
  await assert.rejects(run('2026-12-04', null, { review: { id: second.id } }), /reviewer/);
  assert.equal((await run('2026-12-04', null, { review: { ...review, id: second.id } })).exitCode, 0);
  assert.equal(digest(JSON.stringify(atlas)), hash);
});

test('incomplete XML and failed retrieval preserve the previous good sample and escalate stale sources', async t => {
  const { run, report, state } = setup(t);
  await run('2026-12-01');
  const prior = state().records[registry.key].observed;
  await run('2026-12-02', Buffer.from('wrong data'));
  const outage = async () => { throw Error('Network failure'); };
  await run('2026-12-03', null, { get: outage });
  assert.equal(report().stale, true);
  await run('2026-12-05', null, { get: outage });
  assert.equal(report().promotionBlocked, true);
  assert.deepEqual(state().records[registry.key].observed, prior);
  const recovered = await run('2026-12-06', altered);
  assert.equal(recovered.exitCode, 2);
  assert.equal(report().errors.length, 0);
  assert.equal(report().pending[0].changes[0].code, 'A128GCM');
});

test('a removed cited key is reported even if it cannot form a new baseline', async t => {
  const { run, report, state } = setup(t);
  await run('2026-12-01');
  const removed = Buffer.from(fixture.toString().replace('<value>A128GCM</value>', '<value>removed</value>'));
  const day2 = await run('2026-12-02', removed);
  assert.equal(day2.exitCode, 1);
  const doc = reviewPacket({ edition, jobs: [registry] }, state(), null).documents[registry.key];
  assert.equal(doc.metadata.status, 'incomplete');
  assert.equal(doc.files[0].sha256, digest(removed));
  assert.equal(state().records[registry.key].observed.sha256, digest(fixture));
  assert.equal(report().pending[0].changes.find(x => x.type === 'removed').code, 'A128GCM');
  const review = { id: report().pending[0].id, reviewer: 'Test', note: 'Not actionable yet' };
  await assert.rejects(run('2026-12-02', null, { review }), /Incomplete/);
  assert.equal((await run('2026-12-03', removed)).open, 1);
});

test('locks, corrupt observations, wrong editions and time regression fail closed', async t => {
  const { run, path } = setup(t);
  await run('2026-12-02');
  await assert.rejects(run('2026-12-01'), /Clock/);
  await assert.rejects(run('2026-12-03', fixture, { edition: { ...edition, adapter: 11 } }), /different edition/);
  writeFileSync(path('observations.json.gz'), 'not gzip');
  await assert.rejects(run('2026-12-03'));
  writeFileSync(path('check.lock'), 'active');
  await assert.rejects(run('2026-12-03'), /EEXIST/);
  assert.equal(readFileSync(path('check.lock'), 'utf8'), 'active');
});

test('collector limits redirect destinations, input length, malformed URLs and long backoffs', async () => {
  const use = (request, more) => collector({ request, interval: 0, ...more })(registry.url);
  for (const url of ['http://www.iana.org', 'https://wrong.test/', 'https://user@www.iana.org',
    'https://www.iana.org:9000', 'https://www.nist.gov']) {
    assert.throws(() => officialUrl(url, registry.url));
  }
  await assert.rejects(use(async () => Response.redirect('https://wrong.test/')), /Unsupported/);
  await assert.rejects(use(async () => new Response('test'), { maxBytes: 3 }), /too large/);
  await assert.rejects(use(async () => new Response('')), /Empty/);
  await assert.rejects(use(async () => new Response('', { status: 429, headers: { 'retry-after': '180' } })), /429/);
  assert.equal((await use(async () => new Response('value'))).sha256, digest('value'));
});
