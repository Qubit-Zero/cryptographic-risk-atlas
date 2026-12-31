import { registryBaseline } from './baseline.mjs';
import { compareRegistries } from './impact.mjs';
import { impacts } from './inventory.mjs';
import { loadIndexes } from './ietf.mjs';
import { observeDocument } from './documents.mjs';
import { digest } from './fetch.mjs';
import { discover, discoveryJobs } from './discovery.mjs';
import { nextReview, observePeriodic } from './periodic.mjs';
import { affectedTimelines } from './transitions.mjs';

export const fingerprint = value => digest(JSON.stringify(value));

export function localDate(time) {
  const local = new Date(time + 8 * 3600_000);
  return { date: local.toISOString().slice(0, 10), due: local.getUTCHours() >= 6 };
}

function trace(job, changes, atlas, catalog) {
  if (job.type === 'iana') {
    // Preserve the adapter's precise row-level impact for shared citations.
    return changes.flatMap(x => x.review || []).map(row => {
      const ref = job.refs.find(t => t.id === row.evidence);
      return { ...row, locator: ref.locator, url: ref.url };
    });
  }
  const rows = impacts(atlas, catalog, affectedTimelines(job, changes) ?? job.refs);
  // Prefer exact section matches, but retain document-level dependencies for
  // cross-references, shared definitions and prose spanning multiple sections.
  const sections = changes.flatMap(x => {
    const title = x.path?.at(-1)?.match(/^section ([\dA-Z.]+)\//)?.[1];
    return [x.section, title].filter(Boolean);
  });
  for (const row of rows) {
    const parts = row.locator.match(/\b(?:[A-Z]|\d+)(?:\.\d+)+\b/g) ?? [];
    row.matchingSections = [...new Set(sections.filter(s => parts.includes(s)))];
  }
  return rows;
}

async function registry(job, atlas, catalog, get, previous, checked, date) {
  const { bytes, url } = await get(job.url);
  const run = compareRegistries(atlas, previous ? Buffer.from(JSON.stringify(previous)) : bytes, bytes, catalog);
  if (run.registry !== job.id) throw Error('Wrong IANA registry: ' + run.registry);
  const receipt = {
    before: previous ? { sha256: run.before.digest, updated: run.before.registryUpdated, date: checked ?? null } : null,
    after: { url: job.url, resolved: url ?? job.url, sha256: run.after.digest, updated: run.after.registryUpdated, date },
  };
  const changes = [...run.changes, ...run.issues, ...run.discovery.map(x => ({ ...x, discovery: true }))];
  const result = { changes, rows: run.rows, receipt };
  // A deletion is actionable even though an incomplete registry cannot become
  // the next comparison baseline. Keep the old fingerprints in this case.
  try {
    return { ...result, observation: registryBaseline(atlas, bytes) };
  } catch (error) {
    if (!changes.length) throw error;
    return { ...result, warnings: [{ url: job.url, message: error.message }] };
  }
}

function describe(observation) {
  const rows = Object.values(observation?.files ?? {});
  return {
    files: rows.length, units: rows.reduce((n, file) => n + Object.keys(file.units).length, 0),
    errata: Object.keys(observation?.errata ?? {}).length,
    scanned: rows.filter(file => file.imagePages?.length).map(file => ({ url: file.url, pages: file.imagePages })),
  };
}

export function documentReceipt(observation) {
  if (!observation?.files) return null;
  return {
    ...(observation.metadata !== undefined && { metadata: observation.metadata }),
    ...(observation.errata !== undefined && { errata: observation.errata }),
    files: Object.entries(observation.files).map(([url, file]) =>
      ({ url, resolved: file.url, sha256: file.sha256, type: file.type })),
  };
}

function event(job, result, affected, date, prior) {
  const changes = result.changes.map(({ review, ...change }) => change);
  const key = fingerprint([job.key, changes]);
  return {
    id: fingerprint([key, date]).slice(0, 20), key, date, source: job.key,
    url: job.type === 'draft' ? 'https://datatracker.ietf.org/doc/' + job.id + '/' : job.url,
    changes, affected,
    ...(result.observation?.files && { documents: {
      before: documentReceipt(prior?.partial ?? prior?.observed), after: documentReceipt(result.observation),
      previousComplete: prior?.checked ?? null, partialBefore: !!prior?.partial, partialAfter: !!result.warnings?.length,
    } }),
    ...(result.receipt && { registry: result.receipt }),
    ...(job.type === 'periodic' && { category: job.category, method: job.method }),
  };
}

function record(state, job, result, atlas, catalog) {
  const key = job.key;
  const warnings = result.warnings ?? [];
  const current = state.records[key];
  if (result.changes.length) {
    const affected = trace(job, result.changes, atlas, catalog);
    const notice = event(job, result, affected, state.date, current);
    if (current?.lastEvent !== notice.key) state.pending.push(notice);
    state.records[key] = { ...current, lastEvent: notice.key };
  }
  if (warnings.length) {
    state.errors.push({ source: key, warnings, affected: impacts(atlas, catalog, job.refs) });
  }
  if (result.observation && warnings.length) {
    state.records[key] = { ...state.records[key], partial: result.observation };
  }
  if (result.observation && !warnings.length) {
    state.records[key] = {
      ...state.records[key], partial: undefined, observed: result.observation, checked: state.date,
      ...(result.changes.length ? {} : { lastEvent: null }),
    };
  }
  return {
    key, references: job.refs.length, ...describe(result.observation),
    ...(result.receipt && { registry: result.receipt.after }),
    rows: result.rows ?? 0, changes: result.changes.length,
    status: warnings.length ? 'incomplete' : result.changes.length ? 'review' : current?.observed ? 'compared' : 'first observation',
  };
}

export function watchPlan(jobs, periodic) {
  const groups = [...jobs, ...periodic, ...discoveryJobs(jobs)];
  return { version: 1, sha256: fingerprint(groups.map(job =>
    [job.key, job.refs.map(t => t.id).sort(), job.method, job.interval, job.category, job.priority])) };
}

async function inBatches(jobs, concurrency, visit) {
  let next = 0;
  async function worker() {
    while (next < jobs.length) await visit(jobs[next++]);
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

// Never count carried fingerprints as observations made today. Failures stay
// due and retry in the next slot. Keep a separate time budget for this tier.
async function periodicPass(jobs, state, get, inspect, results, priorErrors = []) {
  const deadline = Date.now() + 10 * 60_000;
  const hosts = new Map(jobs.map(job => [job.key, new URL(job.url).host]));
  const paused = new Map();
  for (const { source, warnings } of priorErrors) {
    const host = hosts.get(source);
    if (!host) continue;
    for (const warning of warnings) {
      const until = Date.parse(warning.retryAt);
      if (until > (paused.get(host) ?? 0)) paused.set(host, until);
    }
  }
  await inBatches(jobs, 4, async job => {
    const previous = state.records[job.key];
    const last = previous?.checked;
    const schedule = { category: job.category, method: job.method, priority: job.priority, interval: job.interval };
    if (last && nextReview(last, job.interval) > state.date) {
      results.push({ key: job.key, references: job.refs.length, ...describe(), rows: 0, changes: 0,
        ...schedule, status: 'not due', last, next: nextReview(last, job.interval) });
      return;
    }
    const outcome = await inspect(job, () => {
      if (Date.now() >= deadline) throw Error('Periodic observation budget exhausted');
      return observePeriodic(job, get, previous?.observed, { deadline, retryAfter: paused.get(hosts.get(job.key)) });
    });
    const checked = state.records[job.key]?.checked;
    results.push({ ...outcome, ...schedule, last: checked ?? null,
      next: nextReview(state.date, checked === state.date ? job.interval : 1) });
  });
}

export async function scan({ atlas, catalog, jobs, edition, get, now, previous, seeds = {}, periodic, getPeriodic = get }) {
  const date = localDate(now).date;
  if (previous?.plan && (!periodic || fingerprint(previous.plan) !== fingerprint(watchPlan(jobs, periodic)))) {
    throw Error('Monitoring policy differs from the saved plan. Review the transition first.');
  }
  const state = {
    edition, date, started: new Date(now).toISOString(), records: { ...previous?.records },
    pending: [...previous?.pending ?? []], reviews: [...previous?.reviews ?? []], errors: [],
  };
  const indexes = await loadIndexes(get, now, jobs);
  state.feeds = indexes.feeds;
  state.feedErrors = indexes.errors;
  const results = [];
  async function inspect(job, read) {
    let result;
    try {
      result = await read();
    } catch (error) {
      const warning = { url: job.url, message: error.message };
      if (error.retryAt) warning.retryAt = error.retryAt;
      result = { changes: [], warnings: [warning] };
    }
    return record(state, job, result, atlas, catalog);
  }
  await inBatches(jobs, 2, async job => {
    const prior = state.records[job.key];
    const existing = prior?.partial ?? prior?.observed ?? seeds[job.id];
    results.push(await inspect(job, () => job.type === 'iana'
      ? registry(job, atlas, catalog, get, existing, prior?.checked, date)
      : observeDocument(job, indexes, get, existing, date)));
  });
  if (periodic) {
    state.plan = watchPlan(jobs, periodic);
    state.discovery = {};
    for (const job of discoveryJobs(jobs)) {
      const prior = state.records[job.key]?.observed;
      const result = await inspect(job, () => discover(job, indexes, jobs, state.records, date, prior));
      const current = state.records[job.key];
      const candidates = current?.checked === date ? current.observed.candidates : null;
      state.discovery[job.id] = candidates;
      results.push({ ...result, candidates: candidates && Object.keys(candidates).length });
    }
    await periodicPass(periodic, state, getPeriodic, inspect, results, previous?.errors);
  }
  state.coverage = results.sort((a, b) => a.key.localeCompare(b.key));
  state.pending.sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source));
  state.errors.sort((a, b) => a.source.localeCompare(b.source));
  state.missedDays = previous ? Math.max(0, Math.round((Date.parse(date) - Date.parse(previous.date)) / 86400000) - 1) : 0;
  for (const error of state.errors) {
    const old = previous?.errors.find(e => e.source === error.source);
    error.lastComplete = state.records[error.source]?.checked ?? null;
    error.days = (old?.days ?? 0) + 1 + state.missedDays;
  }
  state.finished = new Date().toISOString();
  return state;
}
