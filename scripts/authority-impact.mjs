import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { prepare } from './authority-check.mjs';
import { verifyCoverage } from './authority-daily.mjs';
import { checkRelease, reconcile } from './authority/acceptance.mjs';
import { digest } from './authority/fetch.mjs';
import { buildLedger, saveLedger } from './authority/ledger.mjs';
import { markdown } from './authority/report.mjs';
import { fingerprint } from './authority/scan.mjs';
import { isMain } from './cli-files.mjs';

const json = file => JSON.parse(readFileSync(file));

function loadPacket(inbox, inputs) {
  const root = resolve('dist/authority-inbox');
  if (dirname(dirname(inbox)) !== root ||
      ![resolve('dist'), root, dirname(inbox), inbox].every(p => lstatSync(p).isDirectory())) {
    throw Error('Choose an existing private authority inbox');
  }
  const materials = {};
  function read(name) {
    const path = join(inbox, name);
    if (!lstatSync(path).isFile()) throw Error('Expected a regular packet file: ' + name);
    const bytes = readFileSync(path);
    materials[name] = digest(bytes);
    return bytes;
  }
  const report = JSON.parse(read('alerts.json'));
  const { origin, first, documents, exitCode } = JSON.parse(read('context.json'));
  verifyCoverage(inputs, report);
  const expected = origin.replay ? 'replay-' + fingerprint(report).slice(0, 16) : 'run-' + origin.run + '-' + origin.name;
  if (basename(inbox) !== expected || basename(dirname(inbox)) !== report.date ||
      !read('report.md').equals(Buffer.from(markdown(report))) ||
      first !== report.coverage.filter(row => row.status === 'first observation').length ||
      exitCode !== (!origin.replay && origin.conclusion !== 'success' ? 1 : report.exitCode)) {
    throw Error('Observation files, date or run do not agree');
  }
  return { packet: { report, origin, first, documents, exitCode }, materials };
}

export function reviewImpact(args) {
  const flags = ['inbox', 'snapshot', 'catalog', 'terms', 'site', 'bundle', 'receipt', 'check'];
  const options = Object.fromEntries(flags.map(name => [name, { type: 'string' }]));
  const { values } = parseArgs({ args, options });
  if (!values.inbox) throw Error('Provide --inbox for a verified local observation');
  const inbox = resolve(values.inbox);
  const inputs = prepare({ snapshot: values.snapshot, catalogPath: values.catalog });
  const { packet, materials } = loadPacket(inbox, inputs);
  const terms = values.terms ? json(values.terms) : {};
  const work = buildLedger(inputs, packet, materials, { terms });
  const result = saveLedger(inbox, work);
  if (values.check || values.site || values.bundle || values.receipt) {
    if (packet.origin.replay) throw Error('Historical replays cannot close a live review');
    const after = values.snapshot ? prepare() : inputs;
    result.candidate = checkRelease(inputs, after, values);
    if (values.check) {
      result.reconciliation = reconcile(work.ledger, json(values.check), inputs, after, result.candidate);
    }
  }
  return { ...result, observationExit: packet.exitCode, exitCode: result.reconciliation ? 0 : packet.exitCode };
}

if (isMain(import.meta)) {
  try {
    const result = reviewImpact(process.argv.slice(2));
    console.log(JSON.stringify(result));
    process.exitCode = result.exitCode;
  } catch (error) {
    console.error(JSON.stringify({ exitCode: 1, message: error.message }));
    process.exitCode = 1;
  }
}
