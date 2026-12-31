// Compare completed interpretations. The collector queue and approval rules stay independent.
import { isDeepStrictEqual as same } from 'node:util';

function severity(days) {
  if (days >= 4) return 4;
  if (days >= 2) return 2;
  return 1;
}

export function collectionIssues(alerts, coverage, exitCode) {
  const days = new Map(alerts.errors?.map(row => [row.source, row.days]));
  const issues = new Map();
  for (const key of days.keys()) issues.set(key, severity(days.get(key)));
  for (const row of alerts.coverage ?? []) {
    if (row.status === 'incomplete' && !issues.has(row.key)) issues.set(row.key, 1);
  }
  for (const row of coverage.rows) {
    if (row.observation === 'outside this observation') issues.set('outside/' + row.id, 1);
  }
  for (const name of Object.keys(alerts.feedErrors ?? {})) issues.set('feed/' + name, 1);
  if (alerts.missedDays) issues.set('missed-days', severity(alerts.missedDays));
  if (exitCode === 1 && !issues.size) issues.set('unclassified-failure', 1);
  return Object.fromEntries(issues);
}

function byTopic(review) {
  const topics = new Map();
  for (const row of [...review.items, ...review.manual, ...review.other]) {
    if (!row.topic) continue;
    const value = { recommendation: row.recommendation, state: row.state, watch: row.watch };
    if (topics.has(row.topic) && !same(topics.get(row.topic), value)) {
      throw Error('Conflicting outcomes for topic ' + row.topic);
    }
    topics.set(row.topic, value);
  }
  return topics;
}

export function reviewChanges(current, prior) {
  const previous = prior.record;
  const before = previous ? byTopic(previous) : new Map();
  const after = byTopic(current);
  const attention = [];
  for (const [topic, outcome] of before) {
    if (outcome.recommendation !== 'retain' && !after.has(topic)) {
      throw Error('Recheck the missing topic in other findings: ' + topic);
    }
  }
  for (const [topic, outcome] of after) {
    const old = before.get(topic);
    if (old?.watch && old.recommendation === 'monitor' && !same(old.watch, outcome.watch)) {
      throw Error('Check the continuing watch for ' + topic);
    }
    if (current.collectionIssues['watch/' + topic] && !same(old, outcome)) {
      if (old) throw Error('A missing status cannot establish a change for ' + topic);
      continue;
    }
    if (same(old, outcome)) continue;
    // Aligned data, including a completed correction, needs no decision.
    if (outcome.recommendation === 'retain' && !['defer', 'monitor'].includes(old?.recommendation)) continue;
    attention.push({ topic, reason: old ? 'changed' : 'first-seen' });
  }
  const due = new Map(previous?.manual.map(row => [row.id, row.reviewBy]));
  const newlyDue = current.manual.filter(row => !due.has(row.id) || due.get(row.id) !== row.reviewBy)
    .map(row => row.id);
  const issues = new Map(Object.entries(previous?.collectionIssues ?? {}));
  const collection = Object.entries(current.collectionIssues)
    .filter(([key, level]) => level > (issues.get(key) ?? 0)).map(([key]) => key);
  return { history: prior.history, attention, newlyDue, collection };
}
