// Assemble a private recommendation from a verified impact directory. No writes or network calls.
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { collectionIssues, reviewChanges } from './review-changes.mjs';
import { priorReview } from './review-history.mjs';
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

function checkpoint(entry, { replay, documents, issues }) {
  if (entry.topic === undefined && entry.state === undefined && entry.watch === undefined &&
      (replay || entry.recommendation === 'retain')) return {};
  for (const value of [entry.topic, entry.state]) {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._:/+-]{0,199}$/.test(value)) {
      throw Error('Expected a stable topic and state for the finding');
    }
  }
  const { topic, state, watch } = entry;
  if (watch === undefined) return { topic, state };
  if (!Array.isArray(watch) || watch.length < 2 || watch.length > 12 ||
      watch.some(key => typeof key !== 'string' || !key.trim())) throw Error('Invalid status path');
  let value = documents;
  for (const key of watch) {
    value = value && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined;
  }
  if (value == null || Object.hasOwn(issues, watch[0])) {
    issues['watch/' + topic] = 1;
  } else if (typeof value !== 'string' || value.trim().toLowerCase().replace(/\s+/g, '-') !== state) {
    throw Error('Recheck the observed status and state for ' + topic);
  }
  return { topic, state, watch };
}

function findings(expected, supplied, describe, inputs) {
  if (!Array.isArray(supplied)) throw Error('Expected a findings array');
  const byId = new Map(supplied.map(row => [row.id, row]));
  if (byId.size !== supplied.length || byId.size !== expected.length) throw Error('Missing, extra or duplicate finding');
  return expected.map(row => {
    const entry = byId.get(row.id);
    if (!entry || !['retain', 'revise', 'monitor', 'defer'].includes(entry.recommendation)) {
      throw Error('Check finding ID and recommendation');
    }
    return { id: row.id, ...describe(row), recommendation: entry.recommendation,
      ...checkpoint(entry, inputs), basis: text(entry.basis), scope: text(entry.scope), next: text(entry.next) };
  });
}

function assemble(directory, draft, now) {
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
  const issues = collectionIssues(alerts, coverage, exitCode);
  const inputs = { replay, documents: context.documents, issues };
  const other = draft.other ?? [];
  if (!Array.isArray(other) || other.some(row => row.id !== row.topic || !row.topic)) {
    throw Error('Other findings need a stable topic as ID');
  }
  return {
    date, origin: replay ? { replay: true } : origin, ...(replay && { sourceOrigin: origin }),
    edition, ledger, materials, reviewer: text(draft.reviewer), reviewedAt: new Date(now).toISOString(),
    exitCode, first, missedDays, stale: alerts.stale, promotionBlocked: alerts.promotionBlocked,
    coverage: coverage.summary, incomplete, feedErrors, historyGaps,
    summary: text(draft.summary), limits: text(draft.limits),
    items: findings(items, draft.items, row => ({
      key: row.key, source: row.source, date: row.date, url: row.url,
      documents: context.documents[row.source] ?? null,
    }), inputs),
    manual: findings(due, draft.manual, row => ({
      url: row.url, locator: row.locator, reviewBy: row.reviewBy ?? null,
    }), inputs),
    other: findings(other, other, () => ({}), inputs),
    collectionIssues: issues,
    ratingsModified: false, evidenceModified: false, acknowledged: false, humanApproval: false,
  };
}

export function reviewRecord(directory, draft, now = Date.now()) {
  const record = assemble(directory, draft, now);
  if (!record.origin.replay) {
    const prior = priorReview(resolve('dist/authority-inbox'), record, assemble);
    record.changes = { ...reviewChanges(record, prior), reviewSha256: digest(jsonBytes(record)) };
  }
  return record;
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
