import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { digest } from './fetch.mjs';

function directories(root, pattern) {
  return readdirSync(root, { withFileTypes: true })
    .filter(dir => dir.isDirectory() && pattern.test(dir.name)).map(dir => dir.name).sort().reverse();
}

export function matchPrior(packet, notice, prior) {
  const { report, origin, documents, exitCode } = packet;
  const { report: old, context, review } = prior;
  const parent = report.expandedFrom;
  const sameDay = parent && parent.run === context.origin.run && parent.name === context.origin.name &&
    parent.started === old.started && parent.pending.includes(notice.id);
  if (origin.replay || !same(old.edition, report.edition) || !same(review.edition, report.edition) ||
      !same(context.origin, review.origin) || old.date !== review.date || old.date > report.date ||
      (old.date === report.date && !sameDay) ||
      old.date < notice.date || old.exitCode === 1 || context.exitCode === 1) return;
  const index = review.items.findIndex(row => row.key === notice.key && row.id === notice.id && row.source === notice.source);
  const earlier = old.pending.find(row => row.id === notice.id);
  if (index < 0 || !same(earlier, notice)) return;
  const pinned = context.documents[notice.source];
  const reusable = exitCode !== 1 && !!pinned?.files?.length && same(pinned, documents[notice.source]) &&
    same(pinned, review.items[index].documents);
  return { run: context.origin.run, date: old.date, index, reusable,
    ...(old.date === notice.date && !old.expandedFrom?.pending.includes(notice.id) &&
      pinned && { original: { before: null, after: pinned } }) };
}

// Reuse a pointer to the most recent matching analysis, never its disposition.
// Do not search past a more recent, changed document for a convenient match.
export function previousReviews(packet, root = 'dist/authority-inbox') {
  const notices = new Map(packet.report.pending.map(item => [item.id, item]));
  const matches = new Map(), gaps = [];
  if (!notices.size || packet.origin.replay || !lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    return { matches, gaps };
  }
  const earliest = [...notices.values()].map(row => row.date).sort()[0];
  for (const date of directories(root, /^\d{4}-\d\d-\d\d$/)) {
    if (date > packet.report.date) continue;
    if (date < earliest || !notices.size) break;
    for (const run of directories(join(root, date), /^run-\d+-authority-observation-\d+$/)) {
      const parent = packet.report.expandedFrom;
      if (date === packet.report.date && (!parent || run !== 'run-' + parent.run + '-' + parent.name)) continue;
      const directory = join(root, date, run);
      if (!lstatSync(join(directory, 'review.json'), { throwIfNoEntry: false })) continue;
      try {
        const read = name => {
          const path = join(directory, name);
          const stat = lstatSync(path);
          if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error('Invalid private file');
          return readFileSync(path);
        };
        const bytes = read('review.json');
        const review = JSON.parse(bytes), report = JSON.parse(read('alerts.json')), context = JSON.parse(read('context.json'));
        if (report.date !== date || run !== 'run-' + context.origin.run + '-' + context.origin.name) {
          throw Error('Inconsistent prior date or origin');
        }
        if (review.materials && ['alerts.json', 'context.json', 'report.md'].some(name =>
          digest(read(name)) !== review.materials[name])) throw Error('Prior material digest mismatch');
        for (const [id, notice] of notices) {
          const prior = matchPrior(packet, notice, { review, report, context });
          if (!prior) continue;
          const link = '../../../' + date + '/' + run + '/review.json#/items/' + prior.index;
          matches.set(id, { ...prior, link, sha256: digest(bytes), reusable: prior.reusable && !gaps.length });
          notices.delete(id);
        }
      } catch {
        gaps.push({ date, run, problem: 'Could not verify the earlier private review' });
      }
    }
  }
  return { matches, gaps };
}
