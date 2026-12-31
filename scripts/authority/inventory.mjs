import { sourceImpact } from './impact.mjs';
import { exportsByType, news, project, timetable } from './transitions.mjs';

const csrc = 'https://csrc.nist.gov';
const hosts = new Set(['www.iana.org', 'www.rfc-editor.org', 'www.ietf.org',
  'datatracker.ietf.org', 'nvlpubs.nist.gov', 'csrc.nist.gov', 'www.nist.gov']);

export function officialUrl(input, parent) {
  const url = new URL(input, parent);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !hosts.has(url.hostname) || (parent && url.hostname.split('.').slice(-2).join('.') !==
        new URL(parent).hostname.split('.').slice(-2).join('.'))) {
    throw Error('Unsupported publisher or redirect');
  }
  url.hash = '';
  return url.href;
}

// NIST DOIs and legacy file names can identify the same edition. Keep the
// original locator on each reference even when their publication page is shared.
function nistTarget(url) {
  if (Object.values(exportsByType).includes(url.href)) return { key: timetable, asset: url.href };
  if (url.href === news) return { key: project, asset: news };
  const path = url.pathname.toLowerCase();
  const landing = path.match(/^\/(?:files\/)?(pubs\/.+?\/final)(?:\/|$)/);
  if (landing) {
    const key = csrc + '/' + landing[1];
    return { key, asset: path.startsWith('/files/') ? url.href : null };
  }
  const file = path.split('/').at(-1).replace(/\.pdf$/, '');
  const fips = file.match(/^(?:nist\.fips\.|fipspub)(\d+(-\d+)?)$/);
  const ir = file.match(/^nist\.ir\.(\d+)$/);
  const sp = file.match(/^(?:nist\.sp\.|nistspecialpublication)(800)-(\d+)([a-z]?)(pt\d+)?(r\d+)?(?:-(upd\d+))?$/);
  const id = fips ? 'fips/' + fips[1] : ir ? 'ir/' + ir[1] : sp ? 'sp/' + sp.slice(1).filter(Boolean).join('/') : null;
  if (url.hostname === 'doi.org' && !id) throw Error('Unresolved NIST DOI: ' + url.href);
  if (!id) return { key: url.href };
  return { key: csrc + '/pubs/' + id + '/final', asset: url.hostname === 'doi.org' ? null : url.href };
}

function target(source) {
  const url = new URL(source.url);
  url.hash = '';
  const host = url.hostname;
  const doi = host === 'doi.org' && /^\/10\.6028\/NIST\./i.test(url.pathname);
  if (!hosts.has(host) && !doi) return;
  if (!doi) officialUrl(url);
  if (host === 'www.iana.org') {
    const id = url.pathname.match(/^\/assignments\/([a-z0-9-]+)\//)?.[1];
    if (id) return { type: 'iana', id, url: url.origin + '/assignments/' + id + '/' + id + '.xml' };
  } else if (host === 'www.rfc-editor.org') {
    const id = url.pathname.match(/^\/(?:info|rfc)\/rfc(\d+)(?:\.(?:html|txt|xml))?\/?$/)?.[1];
    if (id) return { type: 'rfc', id, url: url.origin + '/rfc/rfc' + id + '.txt' };
  } else if (host.endsWith('.ietf.org')) {
    const draft = url.pathname.match(/\/(draft-[a-z0-9-]+)-(\d{2,})(?:\.(?:txt|html))?\/?$/);
    if (draft) return { type: 'draft', id: draft[1], revision: draft[2],
      url: 'https://www.ietf.org/archive/id/' + draft[1] };
  } else {
    const { key, asset } = nistTarget(url);
    return { type: 'nist', id: key, url: officialUrl(key), asset };
  }
  throw Error('Unresolved source locator: ' + source.id);
}

export function sourceRecords(atlas, catalog) {
  const records = new Map(atlas.evidence.map(s => [s.id, s]));
  for (const [id, row] of Object.entries(catalog.sources)) {
    const existing = records.get(id);
    if (existing && (row.url !== existing.url || row.locator !== existing.locator)) {
      throw Error('Catalogue locator differs from Atlas: ' + id);
    }
    if (!existing) {
      const { reviewedAt, ...source } = row;
      records.set(id, { ...source, id, catalogOnly: true, ...(reviewedAt && { reviewed_at: reviewedAt }) });
    }
  }
  return records;
}

export function inventory(atlas, catalog) {
  const groups = new Map();
  for (const ref of sourceRecords(atlas, catalog).values()) {
    const found = target(ref);
    if (!found) continue;
    const { type, id, url, revision, asset } = found;
    const key = type + ':' + id;
    if (!groups.has(key)) groups.set(key, { key, type, id, url, refs: [], assets: new Set() });
    const job = groups.get(key);
    if (url === project) job.assets.add(news);
    if (url === timetable) for (const path of Object.values(exportsByType)) job.assets.add(path);
    job.refs.push({ ...ref, ...(revision && { revision }) });
    if (asset) job.assets.add(officialUrl(asset));
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function impacts(atlas, catalog, refs) {
  return refs.map(ref => {
    const entries = Object.values(catalog.items).filter(item => [
      item, ...item.identifiers, ...item.components,
    ].some(t => t.sourceIds?.includes(ref.id))).map(item => item.id).sort();
    return {
      evidence: ref.id, locator: ref.locator, url: ref.url,
      ...(ref.catalogOnly ? { catalogOnly: true } : { impact: sourceImpact(atlas, ref.id, { catalog }) }),
      catalogueEntries: entries,
    };
  });
}
