import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { digest } from './fetch.mjs';

export const feeds = {
  index: 'https://www.rfc-editor.org/rfc-index.xml',
  errata: 'https://www.rfc-editor.org/api/v1/errata.json',
  current: 'https://www.ietf.org/id/1id-index.txt',
  series: 'https://www.ietf.org/ietf-ftp/internet-drafts/all_id2.txt',
};

const text = buffer => new TextDecoder('utf-8', { fatal: true }).decode(buffer).replaceAll('\r', '');
const xml = new XMLParser({ parseTagValue: false, processEntities: false, ignorePiTags: true });
const list = value => [value].flat().filter(Boolean).sort();

export function rfcIndex(bytes) {
  const data = text(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(data) || !/<rfc-index\s+xmlns="https?:\/\/www\.rfc-editor\.org\/rfc-index"/.test(data) ||
      XMLValidator.validate(data) !== true) throw Error('Invalid RFC index');
  const entries = new Map(), drafts = new Map();
  for (const [fragment] of data.matchAll(/<rfc-entry>[\s\S]*?<\/rfc-entry>/g)) {
    const entry = xml.parse(fragment)['rfc-entry'];
    const number = entry['doc-id']?.match(/^RFC0*(\d+)$/)?.[1];
    if (!number || entries.has(number)) throw Error('Missing or duplicate RFC identifier');
    const row = {};
    for (const field of ['current-status', 'publication-status', 'date', 'stream', 'draft', 'title']) {
      if (entry[field]) row[field] = entry[field];
    }
    for (const field of ['updates', 'updated-by', 'obsoletes', 'obsoleted-by', 'is-also']) {
      if (entry[field]) row[field] = list(entry[field]['doc-id']);
    }
    entries.set(number, row);
    const series = row.draft?.match?.(/^(draft-[a-z0-9-]+)-\d+$/i)?.[1];
    if (series) drafts.set(series, [...drafts.get(series) ?? [], number]);
  }
  if (!entries.size || entries.size !== (data.match(/<rfc-entry\b/g) ?? []).length) {
    throw Error('Incomplete RFC index');
  }
  return { entries, drafts };
}

export function currentDrafts(bytes, now) {
  const input = text(bytes);
  const stamp = input.match(/Generated (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC/);
  const published = stamp && Date.parse(stamp[1] + 'T' + stamp[2] + 'Z');
  if (!/^\s*Current Internet-Drafts/.test(input) || !published || published > now + 3600_000 ||
      now - published > 48 * 3600_000) throw Error('Invalid or stale IETF draft index');
  const active = new Map();
  for (const [, name, version] of input.matchAll(/<(draft-[a-z0-9-]+)-(\d{2,})\.txt>/gi)) {
    if (active.has(name) && active.get(name) !== version) throw Error('Conflicting draft revisions');
    active.set(name, version);
  }
  if (!active.size) throw Error('Empty draft index');
  return active;
}

// The IETF's tab-separated full index includes series omitted from the active
// list. Retain status fields only, never the names or email addresses at the end.
export function draftSeries(bytes, now) {
  const input = text(bytes);
  const stamp = input.match(/^# generated: (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (PST|PDT|UTC)$/m);
  const offset = { PST: '-08:00', PDT: '-07:00', UTC: 'Z' };
  const time = stamp && Date.parse(stamp[1] + 'T' + stamp[2] + offset[stamp[3]]);
  if (!/^# Index of all Internet-Drafts$/m.test(input) || !time ||
      time > now + 3600_000 || now - time > 48 * 3600_000) throw Error('Invalid or stale IETF full index');
  const series = new Map();
  for (const line of input.split('\n')) {
    const [name, , status, stage, rfc, replacement, date] = line.split('\t', 7);
    const match = name.match(/^(draft-[a-z0-9-]+)-(\d{2,})$/i);
    if (!match) continue;
    const id = match[1].toLowerCase();
    if (series.has(id)) throw Error('Duplicate IETF series: ' + id);
    series.set(id, { revision: match[2], status, stage, rfc, replacement, date });
  }
  if (!series.size) throw Error('Empty IETF full index');
  return series;
}

export function errataIndex(bytes) {
  const data = JSON.parse(text(bytes));
  if (!Array.isArray(data) || !data.length) throw Error('Empty RFC errata feed');
  const entries = new Map(), ids = new Set();
  for (const entry of data) {
    const number = entry['doc-id']?.match(/^RFC0*(\d+)$/)?.[1];
    const id = String(entry.errata_id);
    if (!number || !/^\d+$/.test(id) || ids.has(id) || !entry.errata_status_code || !entry.errata_type_code) {
      throw Error('Invalid or duplicate erratum ' + id);
    }
    ids.add(id);
    const row = {};
    for (const key of ['section', 'errata_status_code', 'errata_type_code', 'submit_date', 'update_date']) {
      row[key] = entry[key] ?? null;
    }
    // Retain exact field changes without storing correction bodies or reporter data.
    for (const field of ['orig_text', 'correct_text', 'notes']) row[field] = digest(entry[field] ?? '');
    if (!entries.has(number)) entries.set(number, {});
    entries.get(number)[id] = row;
  }
  return entries;
}

// Only the structure and fingerprints of normative text are retained. A
// paragraph change can affect a cross-reference outside the matching section.
export function textUnits(bytes, name) {
  const raw = text(bytes);
  const match = name.startsWith('draft-')
    ? raw.slice(0, 4500).toLowerCase().split(/[^a-z0-9-]+/).includes(name.toLowerCase())
    : new RegExp('(?:Request for Comments:|RFC)\\s*0*' + name + '\\b', 'i').test(raw.slice(0, 4000));
  if (!match || /<(?:html|!doctype)\b/i.test(raw.slice(0, 400))) throw Error('Wrong document: ' + name);
  const units = {}, counts = new Map();
  let group = 'header';
  for (const part of raw.split(/\n[ \t]*\n+|\f/)) {
    const line = part.trim();
    if (!line || /\[Page \d+\]$/.test(line) && !line.includes('\n')) continue;
    const heading = line.match(/^(?:Appendix\s+)?(\d+(?:\.\d+)*|[A-Z](?:\.\d+)*)\.?\s{1,3}[A-Z0-9]/);
    if (heading && !line.includes('....') && /^[^\s]/.test(part.replace(/^\n+/, ''))) {
      group = 'section ' + heading[1];
    }
    const normalized = line.replace(/[ \t]+\n/g, '\n');
    const n = (counts.get(group) ?? 0) + 1;
    counts.set(group, n);
    units[group + '/paragraph ' + n] = digest(normalized);
  }
  if (Object.keys(units).length < 2) throw Error('Empty document: ' + name);
  return units;
}

export async function loadIndexes(get, now, jobs) {
  const result = { feeds: {}, errors: {} };
  const wanted = new Set(jobs.map(t => t.type));
  const needs = { index: wanted.has('rfc') || wanted.has('draft'), errata: wanted.has('rfc'),
    current: wanted.has('draft'), series: wanted.has('draft') };
  const parse = { index: rfcIndex, errata: errataIndex, current: currentDrafts, series: draftSeries };
  await Promise.all(Object.entries(feeds).map(async ([key, url]) => {
    if (!needs[key]) return;
    try {
      const { bytes, ...stamp } = await get(url);
      const data = parse[key](bytes, now);
      const size = key === 'index' ? data.entries.size : data.size;
      const minimum = { index: 9000, current: 1000, series: 30000, errata: 2000 };
      if (size < minimum[key]) throw Error('Unexpectedly small publisher feed');
      result.feeds[key] = { ...stamp, size };
      result[key] = data;
    } catch (error) {
      result.errors[key] = error.message;
    }
  }));
  return result;
}
