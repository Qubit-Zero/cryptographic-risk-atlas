import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeDocument } from '../../scripts/authority/documents.mjs';
import { digest } from '../../scripts/authority/fetch.mjs';
import { currentDrafts, draftSeries, errataIndex, rfcIndex, textUnits } from '../../scripts/authority/ietf.mjs';
import { publication } from '../../scripts/authority/nist.mjs';

const bytes = data => Buffer.from(data);
const reply = (text, url) => ({ bytes: bytes(text), url, sha256: digest(text) });
const time = Date.parse('2026-12-28T00:00:00Z');
const draft = 'draft-example-one';
const heading = 'Current Internet-Drafts\nGenerated 2026-12-27 20:00:00 UTC.\n';
const current = heading + '<draft-example-one-01.txt>';
const entry = '<rfc-entry><doc-id>RFC8910</doc-id><current-status>PROPOSED STANDARD</current-status>' +
  '<draft>draft-example-one-02</draft><updated-by><doc-id>RFC8911</doc-id></updated-by></rfc-entry>';
const index = row => rfcIndex(bytes('<rfc-index xmlns="https://www.rfc-editor.org/rfc-index">' + row + '</rfc-index>'));
const erratum = {
  errata_id: '42', 'doc-id': 'RFC8910', section: '1.2', errata_status_code: 'Reported',
  errata_type_code: 'Technical', correct_text: 'corrected passage', submit_date: '2026-02-28',
};
const errors = row => errataIndex(bytes(JSON.stringify(row)));
const seriesHeader = '# Index of all Internet-Drafts\n# generated: 2026-12-27 16:00:00 PST\n';
const row = (id, rev, state, rfc = '', next = '') =>
  [id + '-' + rev, '-1', state, '', rfc, next, '2026-10-01', 'example', 'contact@example.test'].join('\t');
const full = (...rows) => draftSeries(bytes(seriesHeader + rows.join('\n')), time);
const fixtures = () => ({ index: index(entry), current: currentDrafts(bytes(current), time), errata: errors([erratum]), errors: {} });
const getRFC = async url => reply('Request for Comments: 8910\n\n1.2. Scope\n\nDefinition.\n\nPrior requirement.', url);

test('RFC index recognizes formal publication, supersession and a changed link', () => {
  const first = index(entry);
  assert.deepEqual(first.drafts.get(draft), ['8910']);
  assert.deepEqual(first.entries.get('8910')['updated-by'], ['RFC8911']);
  assert.throws(() => index(entry + entry), /duplicate/);
  assert.throws(() => index('<!DOCTYPE greeting>'), /Invalid/);
  assert.throws(() => errors([erratum, erratum]), /duplicate/);
  assert.throws(() => errors([]), /Empty/);
  assert.ok(!JSON.stringify(errors([erratum]).get('8910')).includes('corrected passage'));
});

test('an erratum transition and a correction field remain distinct from a change in the publication text', async () => {
  const job = { id: '8910', url: 'https://www.rfc-editor.org/rfc/rfc8910.txt', type: 'rfc', refs: [{ id: 'ref', reviewed_at: '2026-02-27' }] };
  const inputs = fixtures();
  const baseline = await observeDocument(job, inputs, getRFC);
  assert.equal(baseline.changes[0].after, 'Reported');
  assert.deepEqual(baseline.changes[0].earlier, ['ref']);
  const prior = baseline.observation;
  inputs.errata = errors([{ ...erratum, errata_status_code: 'Verified', correct_text: 'new wording' }]);
  inputs.index = index(entry.replace('updated-by', 'obsoleted-by').replace('/updated-by', '/obsoleted-by'));
  const { changes } = await observeDocument(job, inputs, getRFC, prior);
  assert.ok(changes.some(t => t.path.join('.') === 'metadata.obsoleted-by'));
  assert.ok(changes.some(t => t.path.join('.') === 'errata.42.errata_status_code' && t.after === 'Verified'));
  assert.ok(changes.some(t => t.path.join('.') === 'errata.42.correct_text' && t.section === '1.2'));
  assert.ok(changes.filter(t => t.section).every(t => t.url.endsWith('eid42')));
  inputs.errors.errata = 'network';
  await assert.rejects(observeDocument(job, inputs, getRFC, prior), /unavailable/);
});

test('a one-word qualifier in a numbered section is detected without retaining publisher prose', async () => {
  const first = (await getRFC()).bytes;
  const second = bytes(first.toString().replace('Prior requirement', 'Revised requirement'));
  const a = textUnits(first, '8910'), b = textUnits(second, '8910');
  assert.deepEqual(Object.keys(a).filter(key => a[key] !== b[key]), ['section 1.2/paragraph 3']);
  assert.ok(!JSON.stringify(b).includes('requirement'));
  assert.throws(() => textUnits(first, '8911'), /Wrong/);
  assert.throws(() => textUnits(bytes('<html>RFC 8910</html>'), '8910'), /Wrong/);
  assert.throws(() => currentDrafts(bytes(current), time + 2 * 86400000), /stale/);
  assert.throws(() => currentDrafts(bytes(current + '<draft-example-one-02.txt>'), time), /Conflicting/);
});

test('draft updates are diffed against each cited version, including a change after the first observation', async () => {
  const job = { type: 'draft', id: draft, url: 'https://www.ietf.org/archive/id/' + draft,
    refs: [{ revision: '00' }, { revision: '01' }] };
  const inputs = fixtures();
  inputs.index.drafts.clear();
  inputs.current.set(draft, '02');
  inputs.series = full(row(draft, '02', 'Active'));
  const get = async url => reply(url.split('/').at(-1).slice(0, -4) + '\n\n1. First\n\ndemo body', url);
  const first = await observeDocument(job, inputs, get);
  assert.deepEqual(first.changes.map(t => t.before), ['00', '01']);
  assert.ok(first.changes.every(t => t.after === '02' && t.differences.length === 1));
  inputs.current.set(draft, '03');
  inputs.series = full(row(draft, '03', 'Active'));
  const second = await observeDocument(job, inputs, get, first.observation);
  assert.ok(second.changes.some(t => t.path.join('.') === 'metadata.current' && t.after === '03'));
  assert.ok(second.changes.some(t => t.path[0] === 'draft'));
  assert.equal((await observeDocument(job, inputs, get, second.observation)).changes.length, 0);
});

const getDraft = async url => reply(url.split('/').at(-1).slice(0, -4) + '\n\n1. Scope\n\nDocument.', url);
const example = { type: 'draft', id: draft, url: 'https://www.ietf.org/archive/id/' + draft, refs: [{ revision: '00' }] };

test('absence from active drafts does not establish expiry or publication', async () => {
  const inputs = fixtures();
  inputs.current.clear();
  inputs.series = full(row(draft, '02', 'RFC', '8910'));
  const published = await observeDocument(example, inputs, getDraft);
  assert.equal(published.observation.metadata.status, 'published');
  assert.deepEqual(published.warnings, []);
  inputs.index.drafts.clear();
  const conflict = await observeDocument(example, inputs, getDraft);
  assert.equal(conflict.warnings.length, 1);
  assert.equal(conflict.changes.length, 0);
  inputs.series = new Map();
  const missing = await observeDocument(example, inputs, getDraft);
  assert.equal(missing.observation.metadata.status, 'not listed');
  assert.equal(missing.warnings.length, 1);
  assert.deepEqual(missing.changes, []);
});

test('full index verifies generation time and unique revisions without keeping contact fields', () => {
  const record = row(draft, '02', 'Expired');
  const input = seriesHeader + record;
  assert.equal(full(record).get(draft).revision, '02');
  assert.equal(JSON.stringify([...full(record)]).includes('@'), false);
  assert.throws(() => full(record, record), /Duplicate/);
  assert.throws(() => draftSeries(bytes(input), time + 49 * 3600_000), /stale/);
  assert.throws(() => draftSeries(bytes(input), time - 2 * 3600_000), /stale/);
  assert.throws(() => draftSeries(bytes(input.replace('PST', 'XYZ')), time), /Invalid/);
  assert.equal(draftSeries(bytes(input.replace('PST', 'PDT')), time).size, 1);
});

test('expired, withdrawn and replaced drafts follow the exact registered revision and successor', async () => {
  const inputs = fixtures();
  inputs.current.clear();
  inputs.index.drafts.clear();
  const name = 'draft-example-new';
  for (const state of ['Expired', 'Withdrawn by Submitter', 'Withdrawn by IETF']) {
    inputs.series = full(row(draft, '02', state));
    const seen = await observeDocument(example, inputs, getDraft);
    assert.deepEqual(seen.warnings, []);
    assert.equal(seen.observation.metadata.status.toLowerCase(), state.toLowerCase());
    assert.equal(seen.changes[0].latest.revision, '02');
  }
  const old = row(draft, '02', 'Replaced', '', name);
  inputs.series = full(old);
  assert.equal((await observeDocument(example, inputs, getDraft)).warnings.length, 1);
  inputs.series = full(old, row(name, '03', 'Active'));
  inputs.current.set(name, '03');
  const first = await observeDocument(example, inputs, getDraft);
  assert.deepEqual(first.warnings, []);
  assert.equal(first.changes[0].replacement, name);
  const original = example.url + '-02.txt';
  const successor = 'https://www.ietf.org/archive/id/draft-example-new-03.txt';
  assert.equal(Object.keys(first.observation.files).length, 3);
  assert.equal(first.observation.files[successor].sha256, (await getDraft(successor)).sha256);
  assert.equal(first.observation.metadata.latest.revision, '02');
  assert.ok(first.changes.some(t => t.path[0] === 'successor' && t.path[1] === original && t.path[2] === successor));
  const legacy = structuredClone(first.observation);
  delete legacy.files[successor];
  const upgraded = await observeDocument(example, inputs, getDraft, legacy);
  assert.deepEqual(upgraded.observation, first.observation);
  assert.ok(upgraded.changes.some(t => t.path[0] === 'successor'));
  assert.deepEqual((await observeDocument(example, inputs, getDraft, upgraded.observation)).changes, []);
  inputs.series = full(old, row(name, '04', 'Active'));
  const conflict = await observeDocument(example, inputs, getDraft, first.observation);
  assert.equal(conflict.warnings.length, 1);
  assert.deepEqual(conflict.changes, []);
  inputs.current.set(name, '04');
  const next = await observeDocument(example, inputs, getDraft, first.observation);
  assert.ok(next.changes.some(t => t.path.join('.') === 'metadata.successor.revision'));
  assert.ok(next.changes.some(t => t.path[0] === 'successor' && t.path[1] === successor && t.path[2].endsWith('-04.txt')));
  inputs.series.clear();
  const absent = await observeDocument(example, inputs, getDraft, first.observation);
  assert.equal(absent.warnings.length, 1);
  assert.deepEqual(absent.changes, []);
  assert.equal(absent.observation.metadata.replacement, name);
});

test('successor text is checked even at the same revision and an unavailable or wrong file fails closed', async () => {
  const inputs = fixtures(), name = 'draft-example-new';
  inputs.index.drafts.clear();
  inputs.current = new Map([[name, '03']]);
  inputs.series = full(row(draft, '02', 'Replaced', '', name), row(name, '03', 'Active'));
  const prior = (await observeDocument(example, inputs, getDraft)).observation;
  const successor = 'https://www.ietf.org/archive/id/draft-example-new-03.txt';
  const read = handler => observeDocument(example, inputs, url =>
    url === successor ? handler(url) : getDraft(url), prior);
  const changed = await read(url => reply(name + '-03\n\n1. Scope\n\nAmended paragraph.', url));
  assert.deepEqual(changed.changes.map(t => t.path), [[successor, 'section 1/paragraph 2']]);
  assert.ok(!JSON.stringify(changed).includes('Amended paragraph'));
  await assert.rejects(read(() => { throw Error('Unavailable successor'); }), /Unavailable successor/);
  await assert.rejects(read(url => reply(name + '-02\n\n1. Scope\n\nIncorrect.', url)), /Wrong document/);
  await assert.rejects(read(url => reply(name + '-030\n\n1. Scope\n\nIncorrect.', url)), /Wrong document/);
});

test('conflicting active and full indexes cannot advance an observed revision', async () => {
  const inputs = fixtures();
  inputs.index.drafts.clear();
  inputs.series = full(row(draft, '01', 'Active'));
  const seen = await observeDocument(example, inputs, getDraft);
  assert.deepEqual(seen.warnings, []);
  for (const record of [row(draft, '02', 'Active'), row(draft, '01', 'Expired'), row(draft, '01', 'Unknown')]) {
    inputs.series = full(record);
    const failure = await observeDocument(example, inputs, getDraft, seen.observation);
    assert.equal(failure.warnings.length, 1);
    assert.deepEqual(failure.changes, []);
  }
});

test('NIST attachment changes are detected under a stable landing page and a lost anchor fails closed', async () => {
  const job = { type: 'nist', url: 'https://csrc.nist.gov/pubs/example/final', assets: [] };
  let revision = 'one';
  const get = async url => reply(url.endsWith('.xlsx') ? revision : 'unchanged', url);
  const parse = (data, kind) => kind === 'html'
    ? { identity: job.url, links: ['/doc.pdf', '/errata.xlsx'], units: { 'pub-title': 'ok', 'pub-release-date': 'ok' } }
    : { units: { 'sheet1/B27': digest(data) } };
  const first = await publication(job, get, null, parse);
  revision = 'two';
  const second = await publication(job, get, first, parse);
  assert.notDeepEqual(first.files['https://csrc.nist.gov/errata.xlsx'], second.files['https://csrc.nist.gov/errata.xlsx']);
  assert.deepEqual(first.files[job.url], second.files[job.url]);
  await assert.rejects(publication(job, get, null, () => ({ units: {} })), /Missing/);
  await assert.rejects(publication(job, get, null, () => ({
    identity: job.url, units: { 'pub-title': 'valid', 'pub-release-date': 'date' }, links: ['https://other.test/file.pdf'],
  })), /Unsupported/);
});
