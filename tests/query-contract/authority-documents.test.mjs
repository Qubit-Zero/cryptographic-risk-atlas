import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeDocument, trackerStatus } from '../../scripts/authority/documents.mjs';
import { digest } from '../../scripts/authority/fetch.mjs';
import { currentDrafts, errataIndex, rfcIndex, textUnits } from '../../scripts/authority/ietf.mjs';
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
  const get = async url => reply(url.split('/').at(-1).slice(0, -4) + '\n\n1. First\n\ndemo body', url);
  const first = await observeDocument(job, inputs, get);
  assert.deepEqual(first.changes.map(t => t.before), ['00', '01']);
  assert.ok(first.changes.every(t => t.after === '02' && t.differences.length === 1));
  inputs.current.set(draft, '03');
  const second = await observeDocument(job, inputs, get, first.observation);
  assert.ok(second.changes.some(t => t.path.join('.') === 'metadata.current' && t.after === '03'));
  assert.ok(second.changes.some(t => t.path[0] === 'draft'));
  assert.equal((await observeDocument(job, inputs, get, second.observation)).changes.length, 0);
});

test('absence from active drafts does not establish expiry or publication', async () => {
  const job = { type: 'draft', id: draft, url: 'https://www.ietf.org/archive/id/' + draft, refs: [{ revision: '00' }] };
  const inputs = fixtures();
  inputs.current.clear();
  const get = async url => {
    if (url.endsWith('-00.txt')) return reply(draft + '-00\n\nSection 1\n\nBody', url);
    if (url.endsWith('-01.txt')) throw Object.assign(Error('absent'), { status: 404 });
    throw Error('tracker unreachable');
  };
  const published = await observeDocument(job, inputs, get);
  assert.equal(published.observation.metadata.status, 'published');
  inputs.index.drafts.clear();
  const missing = await observeDocument(job, inputs, get);
  assert.equal(missing.observation.metadata.status, 'not listed');
  assert.equal(missing.warnings.length, 1);
  const tracker = status => trackerStatus(bytes('<title>' + draft + '-00</title><p>' + status + '</p>'), draft);
  assert.equal(tracker('Expired Internet-Draft').status, 'expired');
  assert.equal(tracker('Replaced by <a>draft-other-name</a>').replacement, 'draft-other-name');
  assert.throws(() => tracker('Not found'), /Unresolved/);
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
