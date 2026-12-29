import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadReference, verifyReference } from '../../scripts/banking/reference-client.mjs';
import { buildReferenceView, referenceFiles, referenceView } from '../../scripts/banking/reference-view.mjs';
import { jsonBytes } from '../../scripts/cli-files.mjs';
import { buildDataset } from '../../scripts/export-data.mjs';
import { publicDataset } from '../../scripts/export-public.mjs';

const publicBytes = jsonBytes(publicDataset(buildDataset()));
const catalog = JSON.parse(readFileSync(new URL('../../banking-catalog.json', import.meta.url)));
const files = referenceFiles(catalog, publicBytes);
const raw = files['banking-catalog.json'].toString();
const plan = files['reference-plan.json'].toString();
const expected = buildReferenceView(catalog, publicBytes);
const digest = data => createHash('sha256').update(data).digest('hex');
const json = text => new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const offline = () => { throw new Error('offline'); };

function fixture() {
  const calls = [];
  const store = {
    getItem(key) { return this[key]; },
    setItem(key, text) { this[key] = text; this.key = key; },
  };
  const request = (url, config) => {
    assert.ok(url.startsWith('https://qubit-zero.github.io/cryptographic-risk-atlas/'));
    assert.equal(config.credentials, 'omit');
    assert.equal(config.redirect, 'error');
    const file = new URL(url).pathname.split('/').pop();
    calls.push([file, config.cache]);
    return json(files[file]);
  };
  return { request, storage: store, calls };
}

test('one Pages pair reproduces the approved display including every scoped case', async () => {
  assert.ok(plan.length < raw.length / 5);
  assert.doesNotMatch(plan, /R16-[A-Z]|M-Q[SV]-\d+|binding_basis|base_decision/);
  const options = fixture();
  const result = await loadReference(options);
  assert.equal(result.saved, false);
  assert.deepEqual(result.view, expected);
  assert.deepEqual(options.calls, [['banking-catalog.json', 'no-cache'], ['reference-plan.json', 'no-cache']]);
});

test('mixed CDN responses retry together and a compatible later edition needs no client change', async () => {
  const data = structuredClone(catalog);
  data.snapshot.sha256 = 'a'.repeat(64);
  const next = JSON.parse(plan);
  const text = jsonBytes(data).toString();
  next.edition = { catalog: digest(text), snapshot: data.snapshot.sha256, commit: 'b'.repeat(64) };
  next.viewSha256 = digest(JSON.stringify(referenceView(data, next)));
  const calls = [];
  const result = await loadReference({
    storage: null,
    request(url, { cache }) {
      calls.push(cache);
      if (url.endsWith('reference-plan.json')) return json(JSON.stringify(next));
      return json(cache === 'reload' ? text : raw);
    },
  });
  assert.deepEqual(calls, ['no-cache', 'no-cache', 'reload', 'reload']);
  assert.deepEqual(result.view.edition, next.edition);
  assert.equal(result.saved, false);
});

test('unsupported plans, damaged bytes and edited disclosure cannot be silently published', async () => {
  const altered = JSON.parse(plan);
  altered.rows['aes-kw:1'].boundary = 'changed';
  await assert.rejects(verifyReference(raw, JSON.stringify(altered)), /Inconsistent/);
  await assert.rejects(verifyReference(raw + ' ', plan), /Inconsistent/);
  await assert.rejects(verifyReference(raw, JSON.stringify({ ...altered, version: 2 })), /Inconsistent/);
  await assert.rejects(verifyReference(raw, '{}'), /Inconsistent/);
  for (const request of [offline, () => new Response('missing', { status: 404 }),
    () => new Response('<html>'), () => json('{}')]) {
    await assert.rejects(loadReference({ storage: null, request }));
  }
});

test('a saved pair is rechecked, expires, and keeps the time of the original verification', async () => {
  const options = fixture();
  const fresh = await loadReference(options);
  const { storage } = options;
  const cached = storage[storage.key];
  const fallback = await loadReference({ request: offline, storage });
  assert.deepEqual(fallback, { ...fresh, saved: true });
  for (const patch of [{ checkedAt: 0 }, { checkedAt: Date.now() + 60000 }, { plan: '{}' }, { catalog: raw + ' ' }]) {
    storage[storage.key] = JSON.stringify({ ...JSON.parse(cached), ...patch });
    await assert.rejects(loadReference({ request: offline, storage }), /offline/);
  }
});

test('an incompatible UI, disabled storage and cancelled requests never poison the cache', async () => {
  const options = fixture();
  const validate = () => { throw new Error('unsupported UI'); };
  await assert.rejects(loadReference({ ...options, validate }), /unsupported UI/);
  assert.equal(options.storage.key, undefined);
  const storage = { setItem() { throw new Error('quota exceeded'); } };
  assert.equal((await loadReference({ ...options, storage })).saved, false);
  await loadReference(options);
  const ctrl = new AbortController();
  const task = loadReference({ ...options, signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(task, { name: 'AbortError' });
  await assert.rejects(loadReference({ ...options, signal: ctrl.signal }), { name: 'AbortError' });
});

test('a partial deployment cannot replace a saved pair or bypass display validation', async () => {
  const options = fixture();
  const original = await loadReference(options);
  const { storage } = options;
  const previous = storage[storage.key];
  const request = url => json(url.endsWith('reference-plan.json') ? plan : raw + '\n');
  const fallback = await loadReference({ request, storage });
  assert.deepEqual(fallback, { ...original, saved: true });
  assert.equal(storage[storage.key], previous);
  const validate = () => { throw new Error('bad shape'); };
  await assert.rejects(loadReference({ ...options, validate }), /bad shape/);
  assert.equal(storage[storage.key], previous);
});

test('an unsafe citation URL cannot be restored even with matching file digests', async () => {
  const data = structuredClone(catalog);
  Object.values(data.sources)[0].url = 'http://example.invalid/';
  const altered = JSON.parse(plan);
  const text = jsonBytes(data).toString();
  altered.edition.catalog = digest(text);
  altered.viewSha256 = digest(JSON.stringify(referenceView(data, altered)));
  await assert.rejects(verifyReference(text, JSON.stringify(altered)), /Inconsistent/);
});
