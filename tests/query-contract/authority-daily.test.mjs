import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { initializeWorkspace, reviewPacket, restore } from '../../scripts/authority-daily.mjs';
import { readStore } from '../../scripts/authority/store.mjs';
import { selectArtifact } from '../../scripts/authority/actions.mjs';
import { fingerprint } from '../../scripts/authority/scan.mjs';

const now = Date.parse('2026-01-01T22:00:00Z');
const edition = { snapshot: 'sample', catalog: 'paired', adapter: 2 };
const inputs = { edition, jobs: [{ key: 'draft:test' }] };
const state = {
  date: '2026-01-02', started: new Date(now).toISOString(), edition,
  coverage: [{ key: 'draft:test', status: 'first observation', scanned: [] }],
  pending: [], errors: [], records: {}, reviews: [], missedDays: 0,
};
const run = {
  id: 10, head_repository: { full_name: 'Qubit-Zero/cryptographic-risk-atlas' },
  path: '.github/workflows/authority.yml', head_branch: 'master', head_sha: 'abc',
  event: 'schedule', run_number: 10, run_attempt: 1, status: 'completed', conclusion: 'success',
};
const artifact = {
  id: 1, name: 'authority-observation-1', workflow_run: { id: 10, head_sha: 'abc' },
  size_in_bytes: 2048, expired: false,
};
const api = (runs, artifacts) => path => path.startsWith('workflows/')
  ? { workflow_runs: runs } : { artifacts: artifacts[path.split('/')[1]] ?? [] };

test('only the trusted collection workflow on master can supply a review', () => {
  const list = [
    { ...run, id: 20, head_branch: 'topic' }, { ...run, id: 21, head_repository: null },
    { ...run, id: 22, event: 'pull_request' }, { ...run, id: 23, path: 'other' },
    { ...run, id: 24, head_repository: { full_name: 'tower1229/cryptographic-risk-atlas' } }, run,
  ];
  const result = selectArtifact({}, api(list, { 10: [artifact] }));
  assert.deepEqual(result, { run: 10, sha: 'abc', name: artifact.name, conclusion: 'success' });
  for (const change of [{ expired: true }, { workflow_run: { id: 12 } },
    { workflow_run: { id: 10, head_sha: 'old' } }, { size_in_bytes: 70 * 1024 * 1024 }]) {
    assert.throws(() => selectArtifact({}, api(list, { 10: [{ ...artifact, ...change }] })), /Expired/);
  }
});

test('missing or delayed runs are not presented as successful reviews', () => {
  const later = { ...run, id: 11, run_number: 11 };
  for (const change of [{ status: 'queued' }, { conclusion: 'failure' }, {}]) {
    const request = api([run, { ...later, ...change }], { 10: [artifact] });
    assert.throws(() => selectArtifact({}, request), /Missing|running/);
  }
  assert.throws(() => selectArtifact({ restore: true }, api([], {})), /initialization/);
  assert.equal(selectArtifact({ restore: true, initialize: true }, api([], {})), null);
});

test('a delayed primary can restore while the fallback waits, but review still waits for completion', () => {
  const primary = { ...run, id: 11, run_number: 11, status: 'in_progress' };
  const fallback = { ...run, id: 12, run_number: 12, status: 'pending' };
  const request = api([fallback, primary, run], { 10: [artifact] });
  assert.equal(selectArtifact({ restore: true, runId: 11, attempt: 1 }, request).run, 10);
  assert.throws(() => selectArtifact({}, request), /still running: 12/);
});

test('a retry resumes existing same-run state, and a failed upload can use the last saved state', () => {
  const retry = { ...run, status: 'in_progress', run_attempt: 2 };
  const request = api([retry], { 10: [artifact] });
  assert.equal(selectArtifact({ restore: true, attempt: 2, runId: 10 }, request).run, 10);
  assert.throws(() => selectArtifact({}, api([{ ...run, run_attempt: 2 }], { 10: [artifact] })), /superseded/);
  const later = { ...run, id: 11, run_number: 11, conclusion: 'failure' };
  assert.equal(selectArtifact({ restore: true }, api([run, later], { 10: [artifact] })).run, 10);
});

test('initialization cannot overwrite a matching baseline or skip the Shanghai time boundary', () => {
  assert.throws(() => restore(inputs, null, true, now - 1), /Before/);
  assert.throws(() => restore(inputs, null, false, now), /Missing/);
  assert.equal(restore(inputs, null, true, now), 'initial');
  assert.equal(restore(inputs, state, true, now), 'resume');
  assert.throws(() => restore(inputs, { ...state, edition: {} }, false, now), /edition/);
  assert.equal(restore(inputs, { ...state, edition: {} }, true, now), 'edition change');
  assert.throws(() => restore(inputs, { ...state, date: '2026-01-03' }, true, now), /Future/);
});

test('a clean runner can start and restore, and a pre-existing cloud directory is rejected', t => {
  const root = mkdtempSync(join(tmpdir(), 'authority-workspace-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = join(root, 'dist', 'authority-cloud');
  assert.equal(initializeWorkspace(first, inputs, null, true, now), 'initial');
  assert.deepEqual(readdirSync(first), []);
  assert.throws(() => initializeWorkspace(first, inputs, null, true, now), { code: 'EEXIST' });
  const next = join(root, 'next', 'dist', 'authority-cloud');
  assert.equal(initializeWorkspace(next, inputs, { state }, false, now), 'resume');
  assert.deepEqual(readStore(join(next, 'observations.json.gz'), edition), state);
});

test('handoff distinguishes historical replay, complete, stale, incomplete and pending', () => {
  assert.equal(reviewPacket(inputs, state, run, now).exitCode, 0);
  assert.throws(() => reviewPacket(inputs, state, run, now + 86_400_000), /today/);
  assert.equal(reviewPacket(inputs, state, null, now + 86_400_000).origin.replay, true);
  assert.throws(() => reviewPacket(inputs, { ...state, coverage: [] }, run, now), /inventory/);
  assert.throws(() => reviewPacket(inputs, { ...state, edition: {} }, run, now), /edition/);
  const source = 'draft:test', changes = [{ path: ['status'] }];
  const key = fingerprint([source, changes]), id = fingerprint([key, state.date]).slice(0, 20);
  const pending = [{ source, changes, key, id, date: state.date, affected: [] }];
  const packet = reviewPacket(inputs, { ...state, pending }, run, now);
  assert.equal(packet.exitCode, 2);
  assert.equal(packet.report.ratingsModified, false);
  const prior = { checked: '2026-01-01', observed: { files: { old: { sha256: 'old' } } } };
  const incomplete = reviewPacket(inputs, { ...state, pending, records: { [source]: prior },
    errors: [{ source, days: 1 }] }, run, now);
  assert.equal(incomplete.exitCode, 1);
  assert.deepEqual(incomplete.documents, {});
  assert.deepEqual(incomplete.report.pending, pending);
  assert.equal(reviewPacket(inputs, state, { ...run, conclusion: 'failure' }, now).exitCode, 1);
  assert.throws(() => reviewPacket(inputs, { ...state, pending: [{ ...pending[0], changes: [] }] }, run, now), /identity/);
});

test('daily workflow is read-only and only uploads the fresh public observation file', () => {
  const flow = parse(readFileSync('.github/workflows/authority.yml', 'utf8'));
  assert.deepEqual(flow.on.schedule, [{ cron: '7 22 * * *' }, { cron: '37 22 * * *' }]);
  assert.deepEqual(flow.concurrency, { group: 'authority-observations-master', 'cancel-in-progress': false });
  assert.deepEqual(flow.permissions, { actions: 'read', contents: 'read' });
  const steps = flow.jobs.collect.steps;
  assert.equal(steps.filter(x => x.env?.GH_TOKEN).length, 1);
  assert.equal(steps.find(x => x.env?.GH_TOKEN).run, 'node scripts/authority-daily.mjs restore');
  assert.equal(steps.find(x => x.env?.GH_TOKEN).id, 'restore');
  assert.equal(steps.find(x => x.run?.includes('pip install')).if, "steps.restore.outputs.reuse != 'true'");
  assert.equal(steps.find(x => x.id === 'observation').if, undefined);
  for (const step of steps.filter(x => x.uses)) assert.match(step.uses, /@[a-f0-9]{40}$/);
  assert.deepEqual(steps.filter(x => x.uses?.includes('upload-artifact')).map(x => x.with.path),
    ['dist/authority-cloud/observations.json.gz']);
});
