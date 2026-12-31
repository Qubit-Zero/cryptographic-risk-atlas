// Only the latest local live report can inform the operator summary.
// Never search past a broken report or substitute a replay or a human receipt.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { jsonBytes } from '../../../../scripts/cli-files.mjs';
import { digest } from '../../../../scripts/authority/fetch.mjs';

function directories(root, pattern) {
  return readdirSync(root, { withFileTypes: true }).filter(entry => pattern.test(entry.name))
    .map(entry => {
      if (!entry.isDirectory()) throw Error('Invalid private history directory');
      return entry.name;
    });
}

function latestPair(root, current) {
  const dates = directories(root, /^\d{4}-\d\d-\d\d$/).filter(date => date <= current.date).sort().reverse();
  for (const date of dates) {
    const day = join(root, date);
    const runs = directories(day, /^run-\d+-authority-observation-\d+$/)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const run of runs) {
      const inbox = join(day, run);
      const dirs = directories(inbox, /^(?:review-\d{8}T\d{9}Z|manual-0700-review-\d{6})$/);
      const reports = [];
      for (const dir of ['', ...dirs]) {
        const file = join(inbox, dir, 'review.json');
        const stat = lstatSync(file, { throwIfNoEntry: false });
        if (!stat) continue;
        if (!stat.isFile() || stat.size > 64 * 1024 * 1024 || !lstatSync(join(inbox, dir, 'review.md')).isFile()) {
          throw Error('Invalid private review pair');
        }
        const bytes = readFileSync(file);
        const saved = JSON.parse(bytes);
        const time = Date.parse(saved.reviewedAt);
        if (!Number.isFinite(time) || time >= Date.parse(current.reviewedAt) || saved.origin?.replay ||
            saved.date !== date || run !== 'run-' + saved.origin?.run + '-' + saved.origin?.name) {
          throw Error('Inconsistent private review date or origin');
        }
        reports.push({ inbox, file, saved, time, sha256: digest(bytes) });
      }
      reports.sort((a, b) => b.time - a.time);
      if (!reports.length) continue;
      if (reports[0].time === reports[1]?.time) throw Error('Ambiguous prior review');
      return reports[0];
    }
  }
}

// During an upgrade, accept an unstructured report only for the identical
// packet and the exact same findings. Never infer a topic from free text.
function legacyMatch(saved, current) {
  const strip = ({ topic, state, watch, reviewBy, ...row }) => row;
  return saved.ledger === current.ledger && saved.exitCode === current.exitCode &&
    same(saved.incomplete, current.incomplete) && same(saved.coverage, current.coverage) &&
    !Object.keys(current.collectionIssues).some(key => key.startsWith('watch/')) &&
    same(saved.origin, current.origin) && saved.other === undefined &&
    same(saved.materials, current.materials) && same(saved.edition, current.edition) &&
    same(saved.items, current.items.map(strip)) && same(saved.manual, current.manual.map(strip)) &&
    saved.humanApproval === false && saved.acknowledged === false;
}

export function priorReview(root, current, assemble) {
  try {
    const pair = latestPair(root, current);
    if (!pair) return { history: { status: 'first' } };
    const { inbox, file, saved, time, sha256 } = pair;
    const history = { path: relative(root, file).split(sep).join('/'), sha256 };
    if (!saved.changes && legacyMatch(saved, current)) {
      return { history: { ...history, status: 'identical-legacy' }, record: { ...current, other: [] } };
    }
    if (typeof saved.ledger !== 'string' || !/^[a-f0-9]{64}$/.test(saved.ledger)) throw Error('Missing prior impact digest');
    const impact = join(inbox, 'impact-' + saved.ledger.slice(0, 16));
    const record = assemble(impact, { ...saved, mode: 'live' }, time);
    const { changes, ...original } = saved;
    const rebuilt = jsonBytes(record);
    if (changes?.reviewSha256 !== digest(rebuilt) || !same(original, JSON.parse(rebuilt))) {
      throw Error('Prior review does not match its packet');
    }
    return { history: { ...history, status: 'verified' }, record };
  } catch (error) {
    return { history: { status: 'unavailable', reason: error.message } };
  }
}
