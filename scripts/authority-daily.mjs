import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { collectors, prepare } from './authority-check.mjs';
import { downloadObservation } from './authority/actions.mjs';
import { discoveryJobs } from './authority/discovery.mjs';
import { digest } from './authority/fetch.mjs';
import { buildLedger, saveLedger } from './authority/ledger.mjs';
import { nextReview } from './authority/periodic.mjs';
import { markdown, summarize } from './authority/report.mjs';
import { documentReceipt, fingerprint, localDate, watchPlan } from './authority/scan.mjs';
import { encodeObservation, readStore, runOnce } from './authority/store.mjs';
import { isMain, jsonBytes } from './cli-files.mjs';

const directory = 'dist/authority-cloud';
const archive = join(directory, 'observations.json.gz');

// Never copy the local monitor or its receipts into the runner.
export function restore(inputs, previous, initialize, now = Date.now()) {
  if (!localDate(now).due) throw Error('Before the Shanghai collection slot');
  if (!previous) {
    if (!initialize) throw Error('Missing previous observation');
    return 'initial';
  }
  if (previous.date > localDate(now).date) throw Error('Future observation');
  if (fingerprint(previous.edition) !== fingerprint(inputs.edition)) {
    if (!initialize) throw Error('Review the previous edition before initializing the new baseline');
    return 'edition change';
  }
  return 'resume';
}

// The checkout has no dist directory. Create its parents but require a fresh
// leaf so unrelated runner state can never seed a public observation.
export function initializeWorkspace(path, inputs, prior, initialize, now = Date.now()) {
  const mode = restore(inputs, prior?.state, initialize, now);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  mkdirSync(path, { mode: 0o700 });
  if (mode === 'resume') {
    writeFileSync(join(path, 'observations.json.gz'), encodeObservation(prior.state), { flag: 'wx' });
  }
  return mode;
}

// Only an explicit dispatch can extend a slot already occupied by a primary-only run.
// Preserve the full previous observation, including its queue, for the comparison.
export function expansionOrigin(inputs, prior, now, env) {
  if (env.EXTEND_COVERAGE !== 'true') return;
  const state = prior?.state;
  const { date, due } = localDate(now);
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.INITIALIZE === 'true' ||
      prior?.origin?.conclusion !== 'success' || !state || state.date !== date || !due ||
      state.plan || !inputs.periodic.length || summarize(state).exitCode === 1) {
    throw Error('Expansion requires a complete primary-only run today and a separate manual dispatch');
  }
  verifyCoverage(inputs, state);
  return { run: prior.origin.run, name: prior.origin.name };
}

function start() {
  const initialize = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.INITIALIZE === 'true';
  const prior = downloadObservation({
    restore: true, runId: Number(process.env.GITHUB_RUN_ID),
    attempt: Number(process.env.GITHUB_RUN_ATTEMPT), initialize,
  });
  const now = Date.now();
  const inputs = prepare();
  const extend = expansionOrigin(inputs, prior, now, process.env);
  const mode = initializeWorkspace(directory, inputs, prior, initialize, now);
  const reuse = !extend && mode === 'resume' && prior.state.date === localDate(now).date;
  const output = 'reuse=' + reuse + '\n' + (extend ? 'extend_from=' + JSON.stringify(extend) + '\n' : '');
  writeFileSync(process.env.GITHUB_OUTPUT, output, { flag: 'a' });
  console.log(JSON.stringify({ mode, previous: prior?.origin?.run }));
}

function checkPlanRow(state, row, job) {
  const incomplete = state.errors.some(error => error.source === row.key);
  const checked = state.records ? state.records[row.key]?.checked : state.lastComplete[row.key];
  if (!['incomplete', 'review', 'compared', 'first observation', 'not due'].includes(row.status) ||
      (row.status === 'incomplete') !== incomplete ||
      (!incomplete && row.status !== 'not due' && checked !== state.date) ||
      (row.status === 'not due' && (job.type !== 'periodic' || !checked || checked >= state.date ||
        row.next !== nextReview(checked, job.interval) || row.next <= state.date)) ||
      (job.type === 'periodic' && (row.interval !== job.interval || row.category !== job.category ||
        row.method !== job.method || row.priority !== job.priority || row.last !== (checked ?? null)))) {
    throw Error('Inconsistent observation or due date: ' + row.key);
  }
}

export function verifyCoverage(inputs, state) {
  const jobs = state?.plan ? [...inputs.jobs, ...inputs.periodic, ...discoveryJobs(inputs.jobs)] : inputs.jobs;
  if (!state || fingerprint(inputs.edition) !== fingerprint(state.edition) ||
      (state.plan && fingerprint(state.plan) !== fingerprint(watchPlan(inputs.jobs, inputs.periodic))) ||
      fingerprint(jobs.map(t => t.key).sort()) !== fingerprint(state.coverage.map(t => t.key).sort()) ||
      !/^\d{4}-\d\d-\d\d$/.test(state.date) || localDate(Date.parse(state.started)).date !== state.date) {
    throw Error('Check the source edition, date and inventory');
  }
  const byKey = new Map(jobs.map(job => [job.key, job]));
  for (const row of state.coverage) {
    const job = byKey.get(row.key);
    if (job.refs && row.references !== job.refs.length) throw Error('Mismatched reference count: ' + row.key);
    if (state.plan) checkPlanRow(state, row, job);
  }
  const unique = new Set();
  for (const notice of state.pending) {
    if (!byKey.has(notice.source) || unique.has(notice.id) || !/^\d{4}-\d\d-\d\d$/.test(notice.date) ||
        notice.date > state.date || !Array.isArray(notice.changes) || !notice.changes.length ||
        notice.key !== fingerprint([notice.source, notice.changes]) ||
        notice.id !== fingerprint([notice.key, notice.date]).slice(0, 20)) throw Error('Invalid alert identity');
    unique.add(notice.id);
  }
}

// A historical replay has to be requested explicitly and uses a separate inbox.
export function reviewPacket(inputs, state, origin, now = Date.now()) {
  verifyCoverage(inputs, state);
  if (origin && state.date !== localDate(now).date) throw Error('No observation for today in run ' + origin.run);
  const report = summarize(state);
  const documents = {};
  for (const { key, registry, status } of state.coverage) {
    if (!registry) continue;
    const { url, resolved, sha256, updated, date } = registry;
    documents[key] = {
      metadata: { updated, date, status },
      files: [{ url, resolved, sha256, type: 'xml' }],
    };
  }
  for (const { source } of state.pending) {
    const current = state.records[source];
    // A failed successor fetch must not present yesterday's files as today's.
    const record = current?.checked === state.date ? current.observed : undefined;
    if (!record?.files) continue;
    documents[source] = documentReceipt(record);
  }
  const incomplete = report.exitCode === 1 || (origin && origin.conclusion !== 'success');
  return {
    report, documents, origin: origin ?? { replay: true },
    exitCode: incomplete ? 1 : report.exitCode,
    first: state.coverage.filter(t => t.status === 'first observation').length,
  };
}

function savePacket(inputs, packet) {
  const { report, origin, documents, exitCode, first } = packet;
  const folder = origin.replay ? 'replay-' + fingerprint(report).slice(0, 16) : 'run-' + origin.run + '-' + origin.name;
  const inbox = join('dist/authority-inbox', report.date, folder);
  mkdirSync(inbox, { recursive: true, mode: 0o700 });
  const files = {
    'alerts.json': jsonBytes(report), 'report.md': Buffer.from(markdown(report)),
    'context.json': jsonBytes({ origin, first, documents, exitCode }),
  };
  for (const [name, contents] of Object.entries(files)) {
    const path = join(inbox, name);
    if (existsSync(path)) {
      if (!readFileSync(path).equals(contents)) throw Error('Existing packet differs: ' + name);
    } else writeFileSync(path, contents, { flag: 'wx', mode: 0o600 });
  }
  const materials = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, digest(bytes)]));
  const impact = saveLedger(inbox, buildLedger(inputs, packet, materials));
  console.log(JSON.stringify({
    inbox, origin, date: report.date, snapshot: report.edition.snapshot, first,
    open: report.pending.length, incomplete: report.errors.length, missedDays: report.missedDays, exitCode, impact,
  }));
  return exitCode;
}

async function collect() {
  const inputs = prepare();
  const extendFrom = process.env.EXTEND_FROM ? JSON.parse(process.env.EXTEND_FROM) : undefined;
  const result = await runOnce({ ...inputs, directory, ...collectors(), extendFrom });
  if (result.action === 'not due') throw Error('No collection scheduled before 06:00');
  const state = readStore(archive, inputs.edition);
  verifyCoverage(inputs, state);
  if (state.reviews.length) throw Error('Local receipts cannot be uploaded');
  console.log(JSON.stringify(result));
  // A review queue is expected. Upload partial observations before failing a job.
  writeFileSync(process.env.GITHUB_OUTPUT, 'incomplete=' + (result.exitCode === 1) + '\n', { flag: 'a' });
}

if (isMain(import.meta)) {
  try {
    const [action, ...args] = process.argv.slice(2);
    if (action === 'review') {
      const { values } = parseArgs({ args, options: { replay: { type: 'string' } } });
      const inputs = prepare();
      const { state, origin } = values.replay
        ? { state: readStore(values.replay, inputs.edition) } : downloadObservation({ restore: false });
      process.exitCode = savePacket(inputs, reviewPacket(inputs, state, origin));
    } else if (action === 'restore') start();
    else if (action === 'collect') await collect();
    else throw Error('Expected restore, collect or review');
  } catch (error) {
    console.error(JSON.stringify({ exitCode: 1, message: error.message }));
    process.exitCode = 1;
  }
}
