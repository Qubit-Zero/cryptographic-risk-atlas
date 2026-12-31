import { digest } from './fetch.mjs';
import { feeds } from './ietf.mjs';

// Reuse the validated daily indexes. A match is a candidate for review only.
const topics = /(?:^|[^a-z0-9])(?:crypto[a-z]*|post[- ]?quantum|pqc|hybrid|ml[- ]?kem|ml[- ]?dsa|slh[- ]?dsa|hqc|fn[- ]?dsa|signature[s]?|key[- ]?(?:exchange|agreement|encapsulation)|ciphers?|kem|hpke|jose|cose|sshm?|tls|dtls|ipsec|ikev2|pkix|lamps|cfrg)(?:$|[^a-z0-9])/i;
const locations = { rfc: feeds.index, draft: feeds.series, nist: 'https://csrc.nist.gov/publications' };
export function discoveryJobs(jobs) {
  return Object.entries(locations).filter(([id]) => jobs.some(job => job.type === id))
    .map(([id, url]) => ({ type: 'discovery', key: 'discovery:' + id, id, url, refs: [] }));
}

function candidates(type, indexes, jobs, records, date) {
  const known = new Set(jobs.filter(j => j.type === type).map(j => j.id));
  const rows = new Map();
  if (type === 'draft') {
    if (indexes.errors.current || indexes.errors.series) throw Error('Discovery requires both IETF indexes');
    for (const [id, revision] of indexes.current) {
      if (known.has(id) || !topics.test(id)) continue;
      const row = indexes.series.get(id);
      if (row?.status !== 'Active' || row.revision !== revision) throw Error('Conflicting discovery indexes: ' + id);
      rows.set(id, { revision, date: row.date, stage: row.stage || null,
        url: 'https://www.ietf.org/archive/id/' + id + '-' + revision + '.txt' });
    }
  } else if (type === 'rfc') {
    if (indexes.errors.index) throw Error('Discovery requires the RFC index');
    for (const [id, row] of indexes.index.entries) {
      if (known.has(id)) continue;
      const related = [...row.updates ?? [], ...row.obsoletes ?? []]
        .map(value => value.replace(/^RFC0*/, '')).filter(n => known.has(n)).sort();
      if (!related.length && !topics.test(row.title) && !topics.test(row.draft)) continue;
      rows.set('rfc' + id, { status: row['current-status'] ?? null, related,
        fingerprint: digest(JSON.stringify(row)), url: 'https://www.rfc-editor.org/info/rfc' + id });
    }
  } else {
    const watched = new Set(jobs.filter(job => job.type === 'nist')
      .flatMap(job => [job.url ?? job.id, ...job.assets ?? []]).map(url => url.toLowerCase()));
    for (const job of jobs.filter(j => j.type === 'nist')) {
      const entry = records[job.key];
      if (entry?.checked !== date) throw Error('NIST discovery needs all current publication pages');
      for (const file of Object.values(entry.observed.files)) {
        if (file.type !== 'html') continue;
        if (!Array.isArray(file.publications)) throw Error('Missing publication link inventory');
        for (const path of [...file.publications, ...file.projectLinks ?? []]) {
          const url = 'https://csrc.nist.gov' + path;
          if (watched.has(url.toLowerCase())) continue;
          const key = path.toLowerCase();
          if (!rows.has(key)) rows.set(key, { url, linkedFrom: [] });
          const links = rows.get(key).linkedFrom;
          if (!links.includes(job.key)) links.push(job.key);
        }
      }
    }
  }
  return Object.fromEntries([...rows].sort(([a], [b]) => a.localeCompare(b, 'en')));
}

export function discover(job, indexes, jobs, records, date, previous) {
  const next = candidates(job.id, indexes, jobs, records, date);
  const prior = previous?.candidates;
  const changes = [];
  if (prior) {
    for (const key of [...new Set([...Object.keys(prior), ...Object.keys(next)])].sort()) {
      const before = prior[key] ?? null, after = next[key] ?? null;
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        changes.push({ path: ['discovery', job.id, key], before, after, discovery: true });
      }
    }
  }
  return { changes, observation: { candidates: next } };
}
