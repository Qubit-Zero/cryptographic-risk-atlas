// Assemble a private recommendation from a verified impact directory. No writes or network calls.
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { digest } from '../../../../scripts/authority/fetch.mjs';
import { localDate } from '../../../../scripts/authority/scan.mjs';
import { isMain, jsonBytes } from '../../../../scripts/cli-files.mjs';

function read(path, expected) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('Invalid review input');
  const bytes = readFileSync(path);
  if (expected !== undefined && digest(bytes) !== expected) throw Error('Review material digest mismatch');
  return bytes;
}

function text(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing review text');
  return value;
}

function findings(expected, supplied, describe) {
  if (!Array.isArray(supplied)) throw Error('Expected a findings array');
  const byId = new Map(supplied.map(row => [row.id, row]));
  if (byId.size !== supplied.length || byId.size !== expected.length) throw Error('Missing, extra or duplicate finding');
  return expected.map(row => {
    const entry = byId.get(row.id);
    if (!entry || !['retain', 'revise', 'monitor', 'defer'].includes(entry.recommendation)) {
      throw Error('Check finding ID and recommendation');
    }
    return { id: row.id, ...describe(row), recommendation: entry.recommendation,
      basis: text(entry.basis), scope: text(entry.scope), next: text(entry.next) };
  });
}

export function reviewRecord(directory, draft, now = Date.now()) {
  const impact = resolve(directory);
  const inbox = dirname(impact);
  const root = resolve('dist/authority-inbox');
  if (dirname(dirname(inbox)) !== root ||
      ![resolve('dist'), root, dirname(inbox), inbox, impact].every(dir => lstatSync(dir).isDirectory())) {
    throw Error('Use the returned private impact directory');
  }
  const bytes = read(join(impact, 'impact.json'));
  const ledger = digest(bytes);
  if (draft.ledger !== ledger || basename(impact) !== 'impact-' + ledger.slice(0, 16)) {
    throw Error('Findings belong to a different impact ledger');
  }
  const { version, date, origin, edition, materials, items, exitCode, first, missedDays,
    incomplete, feedErrors, historyGaps, coverageSha256, coverage: summary } = JSON.parse(bytes);
  const packet = name => read(join(inbox, name), text(materials[name]));
  const context = JSON.parse(packet('context.json'));
  const alerts = JSON.parse(packet('alerts.json'));
  packet('report.md');
  const coverage = JSON.parse(read(join(impact, 'coverage.json'), text(coverageSha256)));
  if (version !== 1 || !same(summary, coverage.summary) || !same(origin, context.origin) ||
      exitCode !== context.exitCode || !same(edition, alerts.edition) ||
      !same(edition, coverage.edition) || date !== alerts.date || date !== coverage.date ||
      date !== basename(dirname(inbox))) throw Error('Packet identity mismatch');

  const replay = draft.mode === 'replay';
  if (!replay && (draft.mode !== 'live' || origin.replay || date !== localDate(now).date ||
      basename(inbox) !== 'run-' + origin.run + '-' + origin.name)) {
    throw Error('Live review requires the matching hosted packet for today');
  }
  const identity = ({ id, key, source, date, url }) => ({ id, key, source, date, url });
  if (!same(items.map(identity), alerts.pending.map(identity))) throw Error('Notice inventory mismatch');
  const due = coverage.rows.filter(row => row.manualReviewDue);
  return {
    date, origin: replay ? { replay: true } : origin, ...(replay && { sourceOrigin: origin }),
    edition, ledger, materials, reviewer: text(draft.reviewer), reviewedAt: new Date(now).toISOString(),
    exitCode, first, missedDays, stale: alerts.stale, promotionBlocked: alerts.promotionBlocked,
    coverage: coverage.summary, incomplete, feedErrors, historyGaps,
    summary: text(draft.summary), limits: text(draft.limits),
    items: findings(items, draft.items, row => ({
      key: row.key, source: row.source, date: row.date, url: row.url,
      documents: context.documents[row.source] ?? null,
    })),
    manual: findings(due, draft.manual, row => ({ url: row.url, locator: row.locator })),
    ratingsModified: false, evidenceModified: false, acknowledged: false, humanApproval: false,
  };
}

if (isMain(import.meta)) {
  try {
    if (process.argv.length !== 4) throw Error('Expected an impact directory and a private findings file');
    const draft = JSON.parse(read(process.argv[3]));
    process.stdout.write(jsonBytes(reviewRecord(process.argv[2], draft)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
