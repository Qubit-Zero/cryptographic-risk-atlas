import { changedFields } from './impact.mjs';
import { feeds, textUnits } from './ietf.mjs';
import { publication } from './nist.mjs';

function fields(before, after, prefix) {
  return changedFields(before, after, prefix).map(change => {
    const [group, id] = change.path;
    if (group === 'errata') {
      const row = after[id] || before[id];
      change.section = row.section;
      change.url = 'https://www.rfc-editor.org/errata/eid' + id;
    }
    return change;
  });
}

function documentChanges(before, after) {
  const changes = [];
  for (const key of ['metadata', 'errata']) {
    changes.push(...fields(before[key], after[key], [key]));
  }
  const urls = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
  for (const url of urls) {
    const previous = before.files[url], current = after.files[url];
    if (!current || !previous) {
      changes.push({ path: ['attachment', url], before: previous?.sha256 ?? null, after: current?.sha256 ?? null });
      continue;
    }
    if (previous.url !== current.url) changes.push({ path: ['redirect', url], before: previous.url, after: current.url });
    if (previous.sha256 === current.sha256) continue;
    const diff = fields(previous.units, current.units, [url]);
    changes.push(...diff);
    // Graphic, formula formatting or other binary-only changes still need a
    // human comparison. Ignore byte-only navigation noise on landing pages.
    if (!diff.length && ['xlsx', 'pdf'].includes(current.type)) {
      changes.push({ path: [url, 'binary'], before: previous.sha256, after: current.sha256 });
    }
  }
  return changes;
}

async function rfc(job, indexes, get, previous) {
  if (indexes.errors.index || indexes.errors.errata) throw Error('RFC index or errata unavailable');
  const metadata = indexes.index.entries.get(job.id);
  if (!metadata?.['current-status']) throw Error('Missing RFC or status: ' + job.id);
  const record = await get(job.url);
  const prior = previous?.files[job.url];
  const units = prior?.sha256 === record.sha256 ? prior.units : textUnits(record.bytes, job.id);
  const files = { [job.url]: { url: record.url, sha256: record.sha256, units, type: 'rfc' } };
  return { files, metadata, errata: indexes.errata.get(job.id) || {} };
}

const draftStatuses = new Map([
  ['Active', 'current'], ['RFC', 'published'], ['Replaced', 'replaced'], ['Expired', 'expired'],
  ['Withdrawn by Submitter', 'withdrawn by submitter'], ['Withdrawn by IETF', 'withdrawn by IETF'],
]);

function validSeries(indexes, id, row) {
  if (!row || !draftStatuses.has(row.status) || !/^\d{4}-\d\d-\d\d$/.test(row.date)) return false;
  const published = indexes.index.drafts.get(id) ?? [];
  return (indexes.current.get(id) ?? null) === (row.status === 'Active' ? row.revision : null) &&
    (row.status === 'RFC' ? published.includes(row.rfc) : !published.length && !row.rfc);
}

function seriesStatus(indexes, job) {
  const row = indexes.series?.get(job.id);
  if (!row) throw Error(indexes.errors.series || 'Missing IETF series: ' + job.id);
  if (!validSeries(indexes, job.id, row) || job.refs.some(ref => Number(ref.revision) > Number(row.revision))) {
    throw Error('IETF index conflict or incomplete series: ' + job.id);
  }
  const status = draftStatuses.get(row.status);
  const fields = { status, revisionDate: row.date, stage: row.stage || null };
  if (status === 'replaced') {
    const next = indexes.series.get(row.replacement);
    if (row.replacement === job.id || !validSeries(indexes, row.replacement, next)) {
      throw Error('Unresolved replacement: ' + job.id);
    }
    fields.replacement = row.replacement;
    fields.successor = { revision: next.revision, status: next.status, date: next.date };
  } else if (row.replacement) throw Error('Conflicting IETF replacement: ' + job.id);
  return { fields, revision: row.revision };
}

const draftUrl = (id, revision) => 'https://www.ietf.org/archive/id/' + id + '-' + revision + '.txt';

function successorUrl(metadata) {
  if (metadata.replacement) return draftUrl(metadata.replacement, metadata.successor.revision);
}

async function draft(job, indexes, get, warnings, previous) {
  if (indexes.errors.current || indexes.errors.index) throw Error('Draft or RFC index unavailable');
  const seen = indexes.current.get(job.id), published = indexes.index.drafts.get(job.id) ?? [];
  const files = {}, known = new Set(job.refs.map(t => t.revision));
  const metadata = { current: seen ?? null, published, status: seen ? 'current' : 'not listed' };
  if (published.length) metadata.status = 'published';
  try {
    const series = seriesStatus(indexes, job);
    known.add(series.revision);
    Object.assign(metadata, series.fields);
  } catch (error) {
    warnings.push({ url: feeds.series, message: error.message, missing: 'IETF series status and successor' });
    // On a conflict recheck only known text. A missing status must not imply
    // that a revision disappeared or that a publication was superseded.
    if (previous?.metadata) {
      known.add(previous.metadata.latest.revision);
      Object.assign(metadata, previous.metadata);
    } else Object.assign(metadata, { current: null, published: [], status: 'not listed' });
  }
  async function read(id, revision) {
    const url = draftUrl(id, revision);
    const record = await get(url);
    const units = textUnits(record.bytes, id + '-' + revision);
    const expires = record.bytes.toString('utf8', 0, 3800).match(/Expires:\s*(\d{1,2} [a-z]+ \d{4}|[a-z]+ \d{1,2}, \d{4})/i)?.[1];
    files[url] = { url: record.url, sha256: record.sha256, type: 'draft', units };
    return { revision, expires: expires ?? null };
  }
  let latest;
  for (const version of [...known].sort((a, b) => Number(a) - Number(b))) latest = await read(job.id, version);
  if (metadata.replacement) await read(metadata.replacement, metadata.successor.revision);
  return { files, metadata: { ...metadata, latest } };
}

function initialSignals(job, observation) {
  const changes = [];
  if (job.type === 'draft') {
    const { latest, status, published, replacement } = observation.metadata;
    if (status !== 'current' && status !== 'not listed') {
      changes.push({ path: ['series', 'status'], before: null, after: status, latest, published, replacement });
    }
    for (const revision of new Set(job.refs.map(ref => ref.revision))) {
      if (revision === latest.revision) continue;
      const file = version => observation.files[draftUrl(job.id, version)];
      const delta = fields(file(revision).units, file(latest.revision).units, ['draft', revision, latest.revision]);
      changes.push({ path: ['series', 'revision'], before: revision, after: latest.revision, differences: delta });
    }
  }
  if (job.type === 'rfc') {
    for (const [id, row] of Object.entries(observation.errata)) {
      const date = (row.update_date || row.submit_date || '').slice(0, 10);
      const earlier = job.refs.filter(ref => ref.reviewed_at && date > ref.reviewed_at.slice(0, 10));
      if (earlier.length) changes.push({
        path: ['errata', id, 'post-review notice'], before: null, after: row.errata_status_code,
        date, section: row.section, earlier: earlier.map(ref => ref.id),
        url: 'https://www.rfc-editor.org/errata/eid' + id,
      });
    }
  }
  return changes;
}

export async function observeDocument(job, indexes, get, previous, date) {
  const warnings = [];
  const result = job.type === 'rfc' ? await rfc(job, indexes, get, previous) :
    job.type === 'draft' ? await draft(job, indexes, get, warnings, previous) :
      await publication(job, get, previous, undefined, date);
  const changes = previous ? documentChanges(previous, result) : initialSignals(job, result);
  if (previous && job.type === 'draft' &&
      previous.metadata.latest.revision !== result.metadata.latest.revision) {
    const old = previous.metadata.latest.revision, current = result.metadata.latest.revision;
    const path = rev => draftUrl(job.id, rev);
    changes.push(...fields(previous.files[path(old)].units, result.files[path(current)].units, ['draft', old, current]));
  }
  if (job.type === 'draft' && result.metadata.replacement) {
    const next = successorUrl(result.metadata);
    // Existing baselines may have successor metadata but no successor text.
    // Same-URL edits are already handled by documentChanges.
    if (!previous?.files[next]) {
      const prior = previous && successorUrl(previous.metadata);
      const from = prior && previous.files[prior] ? prior : draftUrl(job.id, result.metadata.latest.revision);
      const before = previous?.files[from] ?? result.files[from];
      changes.push(...fields(before.units, result.files[next].units, ['successor', from, next]));
    }
  }
  return { observation: result, changes, warnings };
}
