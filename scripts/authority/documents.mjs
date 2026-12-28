import { changedFields } from './impact.mjs';
import { textUnits } from './ietf.mjs';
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

export function trackerStatus(bytes, series) {
  const html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1].trim();
  if (!title?.includes(series + '-')) throw Error('Wrong Datatracker record');
  const flat = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const replacement = flat.match(/Replaced by\s+(draft-[a-z0-9-]+)/i)?.[1];
  if (replacement) return { status: 'replaced', replacement };
  if (/Expired Internet-Draft|Expired &(?:amp;)? archived/i.test(flat)) return { status: 'expired' };
  throw Error('Unresolved Datatracker status');
}

async function draft(job, indexes, get, warnings) {
  if (indexes.errors.current || indexes.errors.index) throw Error('Draft or RFC index unavailable');
  const seen = indexes.current.get(job.id), published = indexes.index.drafts.get(job.id) ?? [];
  const files = {}, known = new Set(job.refs.map(t => t.revision));
  const metadata = { current: seen ?? null, published, status: seen ? 'current' : 'not listed' };
  if (published.length) metadata.status = 'published';
  async function read(revision) {
    const url = job.url + '-' + revision + '.txt';
    const record = await get(url);
    const units = textUnits(record.bytes, job.id + '-' + revision);
    const expires = record.bytes.toString('utf8', 0, 3800).match(/Expires:\s*(\d{1,2} [a-z]+ \d{4}|[a-z]+ \d{1,2}, \d{4})/i)?.[1];
    files[url] = { url: record.url, sha256: record.sha256, type: 'draft', units };
    return { revision, expires: expires ?? null };
  }
  if (seen) known.add(seen);
  let latest;
  for (const version of [...known].sort((a, b) => Number(a) - Number(b))) latest = await read(version);
  if (!seen && !published.length) {
    // The current IETF list leaves out expired and superseded series. Probe
    // contiguous archived revisions and keep an unknown status if unavailable.
    for (let i = 0; ; i++) {
      if (i >= 24) throw Error('Unresolved archive head');
      try {
        latest = await read(String(Number(latest.revision) + 1).padStart(2, '0'));
      } catch (error) {
        if (error.status !== 404) throw error;
        break;
      }
    }
    const url = 'https://datatracker.ietf.org/doc/' + job.id + '/';
    try {
      Object.assign(metadata, trackerStatus((await get(url)).bytes, job.id));
    } catch (error) {
      warnings.push({ url, message: error.message, missing: 'Datatracker status and successor' });
    }
  }
  return { files, metadata: { ...metadata, latest } };
}

function initialSignals(job, observation) {
  const changes = [];
  if (job.type === 'draft') {
    const { latest, status, published, replacement } = observation.metadata;
    if (status !== 'current') {
      changes.push({ path: ['series', 'status'], before: null, after: status, latest, published, replacement });
    }
    for (const revision of new Set(job.refs.map(ref => ref.revision))) {
      if (revision === latest.revision) continue;
      const file = version => observation.files[job.url + '-' + version + '.txt'];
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

export async function observeDocument(job, indexes, get, previous) {
  const warnings = [];
  const result = job.type === 'rfc' ? await rfc(job, indexes, get, previous) :
    job.type === 'draft' ? await draft(job, indexes, get, warnings) :
      await publication(job, get, previous);
  // A failed status lookup must never look like removal of a successor.
  // Text and expiry from the archive are still usable as partial observations.
  if (warnings.length && previous?.metadata && job.type === 'draft') {
    for (const field of ['status', 'replacement']) {
      if (previous.metadata[field] !== undefined) result.metadata[field] = previous.metadata[field];
    }
  }
  const changes = previous ? documentChanges(previous, result) : initialSignals(job, result);
  if (previous && job.type === 'draft' &&
      previous.metadata.latest.revision !== result.metadata.latest.revision) {
    const old = previous.metadata.latest.revision, current = result.metadata.latest.revision;
    const path = rev => job.url + '-' + rev + '.txt';
    changes.push(...fields(previous.files[path(old)].units, result.files[path(current)].units, ['draft', old, current]));
  }
  return { observation: result, changes, warnings };
}
