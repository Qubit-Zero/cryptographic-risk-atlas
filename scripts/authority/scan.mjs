import { registryBaseline } from './baseline.mjs';
import { compareRegistries } from './impact.mjs';
import { impacts } from './inventory.mjs';
import { loadIndexes } from './ietf.mjs';
import { observeDocument } from './documents.mjs';
import { digest } from './fetch.mjs';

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
  const rows = impacts(atlas, catalog, job.refs);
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

async function registry(job, atlas, catalog, get, previous) {
  const { bytes } = await get(job.url);
  const run = compareRegistries(atlas, previous ? Buffer.from(JSON.stringify(previous)) : bytes, bytes, catalog);
  const changes = [...run.changes, ...run.issues, ...run.discovery.map(x => ({ ...x, discovery: true }))];
  // A deletion is actionable even though an incomplete registry cannot become
  // the next comparison baseline. Keep the old fingerprints in this case.
  try {
    return { observation: registryBaseline(atlas, bytes), warnings: [], changes, rows: run.rows };
  } catch (error) {
    if (!changes.length) throw error;
    return { changes, rows: run.rows, warnings: [{ url: job.url, message: error.message }] };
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

function event(job, result, affected, date) {
  const changes = result.changes.map(({ review, ...change }) => change);
  const key = fingerprint([job.key, changes]);
  return {
    id: fingerprint([key, date]).slice(0, 20), key, date, source: job.key,
    url: job.type === 'draft' ? 'https://datatracker.ietf.org/doc/' + job.id + '/' : job.url,
    changes, affected,
  };
}

function record(state, job, result, atlas, catalog) {
  const key = job.key;
  const warnings = result.warnings ?? [];
  const current = state.records[key];
  if (result.changes.length) {
    const affected = trace(job, result.changes, atlas, catalog);
    const notice = event(job, result, affected, state.date);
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
    rows: result.rows ?? 0, changes: result.changes.length,
    status: warnings.length ? 'incomplete' : result.changes.length ? 'review' : current?.observed ? 'compared' : 'first observation',
  };
}

export async function scan({ atlas, catalog, jobs, edition, get, now, previous, seeds = {} }) {
  const date = localDate(now).date;
  const state = {
    edition, date, started: new Date(now).toISOString(), records: { ...previous?.records },
    pending: [...previous?.pending ?? []], reviews: [...previous?.reviews ?? []], errors: [],
  };
  const indexes = await loadIndexes(get, now, jobs);
  state.feeds = indexes.feeds;
  state.feedErrors = indexes.errors;
  const results = [];
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      const prior = state.records[job.key];
      const existing = prior?.partial ?? prior?.observed ?? seeds[job.id];
      let result;
      try {
        result = job.type === 'iana'
          ? await registry(job, atlas, catalog, get, existing)
          : await observeDocument(job, indexes, get, existing);
      } catch (error) {
        result = { changes: [], warnings: [{ url: job.url, message: error.message }] };
      }
      results.push(record(state, job, result, atlas, catalog));
    }
  }
  await Promise.all([worker(), worker()]);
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
