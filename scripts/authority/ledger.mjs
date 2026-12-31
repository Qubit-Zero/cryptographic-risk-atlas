import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsonBytes } from '../cli-files.mjs';
import { canonical } from '../release-model.mjs';
import { sourceCoverage } from './coverage.mjs';
import { digest } from './fetch.mjs';
import { previousReviews } from './history.mjs';
import { reviewSet } from './review-set.mjs';

const safe = value => String(value).replace(/[^a-z0-9/: ._()-]/gi, ' ').slice(0, 190);
export const ledgerId = ledger => digest(jsonBytes(ledger));

export function buildLedger(inputs, packet, materials, options = {}) {
  const { report, origin, exitCode, first } = packet;
  const coverage = sourceCoverage(inputs, report);
  const items = reviewSet(inputs, packet, options);
  const { matches, gaps } = previousReviews(packet, options.historyRoot);
  for (const item of items) {
    if (!matches.has(item.id)) continue;
    const { original, ...prior } = matches.get(item.id);
    item.prior = prior;
    if (!item.original && original) item.original = original;
  }
  const ledger = {
    version: 1, edition: report.edition, origin, date: report.date, started: report.started,
    exitCode, first, missedDays: report.missedDays, materials: canonical(materials),
    coverage: coverage.summary, coverageSha256: ledgerId(coverage),
    incomplete: report.errors.map(error => error.source), feedErrors: report.feedErrors, historyGaps: gaps, items,
  };
  return { ledger, coverage };
}

export function pendingForm(ledger) {
  return {
    ledger: ledgerId(ledger), candidate: null,
    items: ledger.items.map(item => ({
      id: item.id, key: item.key, sourceCheck: { before: null, after: null, scope: null },
      targets: Object.entries(item.selected).flatMap(([kind, ids]) => ids.map(id => ({
        kind, id, action: 'pending', reason: null, confirmedBy: null,
        ...(kind === 'conditions' && { compatibility: null }),
      }))),
      probes: [],
    })),
  };
}

function overview(ledger, form) {
  const { coverage, origin } = ledger;
  const lines = [
    '# Authority change review', '',
    ledger.date + ' · ' + (origin.replay ? 'Historical replay' : 'Run ' + origin.run),
    '', 'Ledger SHA-256 ' + form.ledger, '',
    'Source packet exit ' + ledger.exitCode + '. First observations ' + ledger.first +
      '. Missed days ' + ledger.missedDays + '. Incomplete groups ' + ledger.incomplete.length + '.', '',
    '## Coverage', '',
    'References ' + coverage.references + '. Field monitoring ' + coverage.daily +
      '. Periodic monitoring planned for ' + coverage.periodic + ' including ' + coverage.periodicDirect +
      ' used in direct decisions.', '',
    'Observed on this date ' + coverage.observedToday + '. Outside this observation ' + coverage.outside +
      '. Not due ' + coverage.notDue + '. Incomplete references ' + coverage.incomplete +
      '. Periodic references due for manual review or missing a review date ' + coverage.manualDue + '.', '',
    '[Source inventory](coverage.json) · [Impact records](impact.json) · [Blank dispositions](pending.json) · ' +
      '[Original alerts](../alerts.json) · [Original context](../context.json)', '',
    '## Open items', '',
    '| Alert | Group | Facts | Direct | Projected | Entries | Parents | Files | Targets | Previous review |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  ledger.items.forEach((item, index) => {
    const counts = ['facts', 'decisions', 'projections', 'entries', 'parents', 'files'].map(k => item.selected[k].length);
    const previous = item.prior ? '[' + (item.prior.reusable ? 'Same inputs' : 'Recheck') + '](' + item.prior.link + ')' : 'None';
    lines.push('| ' + ['[' + item.id + '](impact.json#/items/' + index + ')',
      safe(item.source), ...counts, form.items[index].targets.length, previous].join(' | ') + ' |');
  });
  if (ledger.historyGaps.length) lines.push('', 'Some earlier reviews could not be verified. See historyGaps in impact.json.');
  lines.push('', 'File matches are review candidates. Preserve accurate historical references. ' +
    'A missing original receipt requires separate verification of the exact older version. ' +
    'Current documents are dated to the packet and cannot fill that gap.', '',
    'No action is approved here. Keep human records separate. Reconcile changes against the complete ' +
    'release comparison and test old, missing and contrary inputs before adopting a revised condition.', '');
  return lines.join('\n');
}

// Identical replays are idempotent. A changed scope gets its own directory.
// Human receipts are external inputs and are never written by the collector.
export function saveLedger(inbox, { ledger, coverage }) {
  const form = pendingForm(ledger);
  const path = join(inbox, 'impact-' + form.ledger.slice(0, 16));
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw Error('Expected a private impact directory');
  const files = {
    'coverage.json': jsonBytes(coverage), 'impact.json': jsonBytes(ledger),
    'pending.json': jsonBytes(form), 'impact.md': Buffer.from(overview(ledger, form)),
  };
  for (const [name, bytes] of Object.entries(files)) {
    const file = join(path, name);
    if (existsSync(file)) {
      if (!lstatSync(file).isFile() || !readFileSync(file).equals(bytes)) throw Error('Existing impact file differs: ' + name);
    } else writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  return { path, ledger: form.ledger, alerts: form.items.length,
    targets: form.items.reduce((n, row) => n + row.targets.length, 0), coverage: ledger.coverage };
}
