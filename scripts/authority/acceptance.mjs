import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { referenceFiles } from '../banking/reference-view.mjs';
import { verifyChecksums } from '../candidate/verify.mjs';
import { jsonBytes } from '../cli-files.mjs';
import { distributionFiles } from '../distribution/build.mjs';
import { lookup } from '../query.mjs';
import { assertReceipt } from '../review-release.mjs';
import { digest } from './fetch.mjs';
import { ledgerId } from './ledger.mjs';
import { reviewCondition, reviewedRows, versionSensitive } from './targets.mjs';

const filled = value => typeof value === 'string' && !!value.trim();
const targetKey = (kind, id) => JSON.stringify([kind, id]);

// Only inspect local release outputs. No script from a bundle or receipt runs.
export function checkRelease(before, after, { site, bundle, receipt }) {
  if (!site || !bundle) throw Error('Provide the built website and extracted distribution together');
  const bytes = jsonBytes(after.atlas);
  const catalog = readFileSync('banking-catalog.json');
  if (digest(bytes) !== after.edition.snapshot || digest(catalog) !== after.edition.catalog) {
    throw Error('Candidate edition differs from the workspace');
  }
  const siteFiles = { 'public.json': bytes, ...referenceFiles(JSON.parse(catalog), bytes) };
  for (const [name, expected] of Object.entries(siteFiles)) {
    if (!readFileSync(join(site, name)).equals(expected)) throw Error('Website differs: ' + name);
  }
  const { files, checksums } = verifyChecksums(bundle);
  const version = JSON.parse(files.get('version.json'));
  if (!/^[a-f0-9]{64}$/.test(version.git_commit) ||
      !isDeepStrictEqual(files, distributionFiles(version.distribution_version, bytes, version.git_commit))) {
    throw Error('Distribution and reviewed files differ');
  }
  if (before.edition.snapshot !== after.edition.snapshot) {
    if (!receipt) throw Error('The changed snapshot requires a release review receipt');
    assertReceipt(before.atlas, after.atlas, JSON.parse(readFileSync(receipt)));
  }
  return { ...after.edition, website: digest(siteFiles['reference-plan.json']),
    distribution: checksums.sha256, version: version.distribution_version, commit: version.git_commit };
}

function passage(check, pinned) {
  if (!check || check.verified !== true || ![check.url, check.status, check.version, check.locator].every(filled) ||
      !URL.canParse(check.url) || new URL(check.url).protocol !== 'https:' || !/^[a-f0-9]{64}$/.test(check.sha256)) {
    throw Error('Missing verified passage, version, status or digest');
  }
  const rows = [pinned, ...pinned?.files ?? []].filter(row => row?.sha256);
  if (rows.some(file => file.type === 'metadata' && file.sha256 === check.sha256)) {
    throw Error('A metadata validator cannot verify a passage');
  }
  const urls = rows.filter(file => file.type !== 'metadata');
  if (urls.length && !urls.some(file => file.sha256 === check.sha256 &&
    (!file.url || file.url === check.url || file.resolved === check.url))) throw Error('Passage differs from original receipt');
}

function probeResult(atlas, id, probe) {
  if (id === null) return 'absent';
  const found = lookup(atlas, probe.value, probe.namespace, 'full', probe.observations);
  if (found.entities.length !== 1) throw Error('Expected one identified subject for ' + id);
  const entity = found.entities[0];
  return [...entity.decisions, ...entity.excluded_decisions].find(row => row.id === id)?.applicability ?? 'absent';
}

function checkCondition(id, field, expected, probes, incompatible, side) {
  const positives = probes.filter(p => p[side] === 'matched' &&
    p.observations?.when?.[field] === expected && (!incompatible || p.legacy === true));
  for (const positive of positives) {
    const omitted = structuredClone(positive.observations);
    delete omitted.when[field];
    const sameCaller = probes.filter(p => p.value === positive.value && p.namespace === positive.namespace);
    if (!sameCaller.some(p => p[side] === 'conditional' && isDeepStrictEqual(p.observations, omitted))) continue;
    for (const other of sameCaller) {
      const value = other.observations?.when?.[field];
      if (other[side] !== 'excluded' || value === expected || typeof value !== typeof expected) continue;
      if (typeof value === 'string' && !filled(value)) continue;
      const contrary = structuredClone(positive.observations);
      contrary.when[field] = value;
      if (isDeepStrictEqual(other.observations, contrary)) return;
    }
  }
  throw Error('Missing isolated condition boundaries: ' + id + '/' + field + ' (' + side + ')');
}

function checkProbes(previous, proposedCase, probes, before, after, sensitive) {
  const id = previous.id;
  const replacement = proposedCase?.id ?? null;
  const incompatible = sensitive.some(t => t.compatibility === 'incompatible');
  const seen = new Set(), proposed = new Set();
  for (const probe of probes) {
    const old = probeResult(before, id, probe);
    const next = probeResult(after, replacement, probe);
    if (old !== probe.before || next !== probe.after) throw Error('Unexpected applicability for ' + id);
    seen.add(old);
    proposed.add(next);
    if (incompatible && old === 'matched' && next === 'matched' && probe.legacy === true) {
      throw Error('Legacy input still matches a changed premise: ' + id);
    }
  }
  const outcomes = ['matched', 'conditional', 'excluded'];
  if (!outcomes.every(v => seen.has(v)) ||
      (replacement && !outcomes.every(v => proposed.has(v)))) throw Error('Missing query boundaries for ' + id);
  if (incompatible && !probes.some(p => p.legacy === true && p.before === 'matched' && p.after !== 'matched')) {
    throw Error('Missing historical caller probe for ' + id);
  }
  for (const condition of sensitive) {
    const key = condition.id.slice(id.length + 1);
    checkCondition(id, key, previous.scope.when[key], probes, condition.compatibility === 'incompatible', 'before');
  }
  for (const [key, value] of Object.entries(proposedCase?.scope.when ?? {})) {
    if (versionSensitive(key) && reviewCondition(key, value)) {
      checkCondition(id, key, value, probes, false, 'after');
    }
  }
}

function checkCases(item, targets, probes, before, after) {
  const previous = new Map([...before.decisions, ...before.projections].map(row => [row.id, row]));
  const current = new Map([...after.decisions, ...after.projections].map(row => [row.id, row]));
  const affected = [...item.selected.decisions, ...item.selected.projections];
  if (!Array.isArray(probes) || probes.some(p => !affected.includes(p.id))) throw Error('Unexpected query case');
  for (const id of affected) {
    const row = targets.get(targetKey(item.selected.decisions.includes(id) ? 'decisions' : 'projections', id));
    const old = previous.get(id);
    const nextId = row.action === 'withdraw' ? null : row.replacement ?? id;
    const next = current.get(nextId);
    if (!old || (!next && nextId !== null) || (!nextId && current.has(id)) ||
        (nextId !== id && row.action === 'retain')) throw Error('Invalid case disposition: ' + id);
    const changed = !isDeepStrictEqual(old, next);
    if (changed && row.action === 'retain') throw Error('Changed case marked retained: ' + id);
    if (!changed && row.action === 'revise') throw Error('Missing case revision: ' + id);
    const conditions = item.selected.conditions.filter(k => k.startsWith(id + '/'))
      .map(k => targets.get(targetKey('conditions', k)));
    const sensitive = conditions.filter(t => t.compatibility === 'incompatible' ||
      versionSensitive(t.id.split('/').at(-1)));
    const required = changed || row.action !== 'retain' || sensitive.length > 0;
    const cases = probes.filter(p => p.id === id);
    if (required || cases.length) checkProbes(old, next, cases, before, after, sensitive);
  }
}

function checkDelta({ kind, id, action, replacement }, old, next) {
  if (replacement != null && (action !== 'revise' || !filled(replacement))) {
    throw Error('Unexpected replacement: ' + kind + '/' + id);
  }
  if (!old[kind] || !next[kind]) return;
  const nextId = replacement ?? id;
  const exists = next[kind].has(nextId);
  const unchanged = nextId === id && isDeepStrictEqual(old[kind].get(id), next[kind].get(nextId));
  if (!old[kind].has(id) || (action === 'withdraw' && exists) ||
      (action === 'revise' && (!exists || unchanged)) || (action === 'retain' && !unchanged)) {
    throw Error('Disposition conflicts with the two editions: ' + kind + '/' + id);
  }
}

// This validates a supplied human record for completeness. It cannot
// authenticate the reviewer and never grants release authority.
export function reconcile(ledger, form, before, after, candidate) {
  if (ledger.exitCode === 1 || ledger.incomplete.length || Object.keys(ledger.feedErrors ?? {}).length) {
    throw Error('Incomplete collection cannot close a review');
  }
  if (!candidate || form.ledger !== ledgerId(ledger) || !isDeepStrictEqual(form.candidate, candidate)) {
    throw Error('Review belongs to a different ledger or candidate');
  }
  const remaining = new Map(ledger.items.map(item => [item.id, item]));
  const old = reviewedRows(before.atlas, before.catalog), next = reviewedRows(after.atlas, after.catalog);
  let count = 0;
  for (const row of form.items) {
    const item = remaining.get(row.id);
    if (!item || item.key !== row.key) throw Error('Unknown, duplicate or stale alert: ' + row.id);
    remaining.delete(row.id);
    if (!filled(row.sourceCheck?.scope)) throw Error('Missing source scope: ' + row.id);
    passage(row.sourceCheck.before, item.original?.before);
    passage(row.sourceCheck.after, item.original?.after);
    const expected = new Set(Object.entries(item.selected).flatMap(([kind, ids]) => ids.map(id => targetKey(kind, id))));
    const targets = new Map();
    for (const target of row.targets) {
      const key = targetKey(target.kind, target.id);
      if (!expected.delete(key)) throw Error('Duplicate or unexpected target: ' + key);
      if (!['retain', 'revise', 'withdraw'].includes(target.action) ||
          !filled(target.reason) || !filled(target.confirmedBy)) throw Error('Unresolved disposition: ' + key);
      if (target.kind === 'conditions' && !['equivalent', 'incompatible'].includes(target.compatibility)) {
        throw Error('Unreviewed historical condition: ' + target.id);
      }
      checkDelta(target, old, next);
      targets.set(key, target);
      count++;
    }
    if (expected.size) throw Error('Missing disposition: ' + expected.values().next().value);
    checkCases(item, targets, row.probes, before.atlas, after.atlas);
  }
  if (remaining.size) throw Error('Missing alert disposition: ' + remaining.keys().next().value);
  return { reconciled: count, alerts: ledger.items.length, acknowledged: false, published: false };
}
