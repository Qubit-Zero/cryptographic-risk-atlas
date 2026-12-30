import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { prepare } from './authority-check.mjs';
import { downloadObservation } from './authority/actions.mjs';
import { collector } from './authority/fetch.mjs';
import { markdown, summarize } from './authority/report.mjs';
import { fingerprint, localDate } from './authority/scan.mjs';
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

function start() {
  const initialize = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.INITIALIZE === 'true';
  const prior = downloadObservation({
    restore: true, runId: Number(process.env.GITHUB_RUN_ID),
    attempt: Number(process.env.GITHUB_RUN_ATTEMPT), initialize,
  });
  const now = Date.now();
  const mode = initializeWorkspace(directory, prepare(), prior, initialize, now);
  const reuse = mode === 'resume' && prior.state.date === localDate(now).date;
  writeFileSync(process.env.GITHUB_OUTPUT, 'reuse=' + reuse + '\n', { flag: 'a' });
  console.log(JSON.stringify({ mode, previous: prior?.origin?.run }));
}

function verifyCoverage(inputs, state) {
  if (!state || fingerprint(inputs.edition) !== fingerprint(state.edition) ||
      fingerprint(inputs.jobs.map(t => t.key).sort()) !== fingerprint(state.coverage.map(t => t.key).sort()) ||
      !/^\d{4}-\d\d-\d\d$/.test(state.date) || localDate(Date.parse(state.started)).date !== state.date) {
    throw Error('Check the source edition, date and inventory');
  }
  for (const notice of state.pending) {
    if (notice.key !== fingerprint([notice.source, notice.changes]) ||
        notice.id !== fingerprint([notice.key, notice.date]).slice(0, 20)) throw Error('Invalid alert identity');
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
    documents[source] = {
      metadata: record.metadata, errata: record.errata,
      files: Object.entries(record.files).map(([url, file]) => ({
        url, resolved: file.url, sha256: file.sha256, type: file.type,
      })),
    };
  }
  const incomplete = report.exitCode === 1 || (origin && origin.conclusion !== 'success');
  return {
    report, documents, origin: origin ?? { replay: true },
    exitCode: incomplete ? 1 : report.exitCode,
    first: state.coverage.filter(t => t.status === 'first observation').length,
  };
}

function savePacket(packet) {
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
  console.log(JSON.stringify({
    inbox, origin, date: report.date, snapshot: report.edition.snapshot, first,
    open: report.pending.length, incomplete: report.errors.length, missedDays: report.missedDays, exitCode,
  }));
  return exitCode;
}

async function collect() {
  const inputs = prepare();
  const result = await runOnce({ ...inputs, directory, get: collector() });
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
      process.exitCode = savePacket(reviewPacket(inputs, state, origin));
    } else if (action === 'restore') start();
    else if (action === 'collect') await collect();
    else throw Error('Expected restore, collect or review');
  } catch (error) {
    console.error(JSON.stringify({ exitCode: 1, message: error.message }));
    process.exitCode = 1;
  }
}
