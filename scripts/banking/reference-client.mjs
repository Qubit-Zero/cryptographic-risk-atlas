import { referenceView } from './reference-adapter.mjs';

const maxAge = 7 * 86_400_000;
const storageKey = 'cryptographic-risk-atlas/reference/v1';
const base = 'https://qubit-zero.github.io/cryptographic-risk-atlas/';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

async function digest(bytes) {
  const value = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(value), n => n.toString(16).padStart(2, '0')).join('');
}

function requireMatch(ok) {
  if (!ok) throw new Error('Inconsistent reference edition');
}

// The publisher is trusted via HTTPS. Hashes detect mismatched releases or
// corrupted records, not an attacker controlling both files.
export async function verifyReference(catalogText, planText) {
  const plan = JSON.parse(planText);
  const { edition } = plan;
  requireMatch(plan.version === 1 && /^[a-f0-9]{64}$/.test(edition.snapshot) &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(edition.commit));
  requireMatch(await digest(encoder.encode(catalogText)) === edition.catalog);
  const catalog = JSON.parse(catalogText);
  requireMatch(catalog.formatVersion === '1.0.0' && catalog.snapshot.sha256 === edition.snapshot);
  const view = referenceView(catalog, plan);
  requireMatch(await digest(encoder.encode(JSON.stringify(view))) === plan.viewSha256);
  for (const { url } of Object.values(view.sources)) {
    const parsed = new URL(url);
    requireMatch(parsed.protocol === 'https:' && !parsed.username && !parsed.password);
  }
  return view;
}

async function download(request, name, limit, signal, cache) {
  const response = await request(base + name, {
    cache, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !/^application\/json\b/i.test(response.headers.get('content-type') || '')) {
    throw new Error('Reference file unavailable');
  }
  if (Number(response.headers.get('content-length')) > limit) throw new Error('Reference file too large');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > limit) throw new Error('Reference file too large');
  return decoder.decode(bytes);
}

async function currentPair(request, signal, validate) {
  // Revalidate normally. Retry a mixed CDN pair once without the HTTP cache.
  for (const cache of ['no-cache', 'reload']) {
    const [catalog, plan] = await Promise.all([
      download(request, 'banking-catalog.json', 8 * 1024 * 1024, signal, cache),
      download(request, 'reference-plan.json', 1024 * 1024, signal, cache),
    ]);
    try {
      const view = await verifyReference(catalog, plan);
      validate?.(view);
      return { view, catalog, plan };
    } catch (error) {
      if (cache === 'reload' || signal.aborted) throw error;
    }
  }
}

function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function save(storage, pair, checkedAt) {
  try {
    const { catalog, plan } = pair;
    storage?.setItem(storageKey, JSON.stringify({ checkedAt, catalog, plan }));
  } catch {
    // Storage can be disabled or full. The verified network result is still usable.
  }
}

async function recover(storage, validate, error) {
  try {
    const { checkedAt, catalog, plan } = JSON.parse(storage?.getItem(storageKey));
    const age = Date.now() - checkedAt;
    requireMatch(Number.isSafeInteger(checkedAt) && age >= 0 && age < maxAge);
    const view = await verifyReference(catalog, plan);
    validate?.(view);
    return { view, checkedAt, saved: true };
  } catch {
    // Preserve the network failure when the optional saved pair is unusable.
    throw error;
  }
}

// Callers can reject records incompatible with their UI before they replace
// the last good pair. A saved result always retains its original check time.
export async function loadReference({ validate, signal, request = globalThis.fetch, storage = browserStorage() } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 8000);
  try {
    const pair = await currentPair(request, controller.signal, validate);
    controller.signal.throwIfAborted();
    const checkedAt = Date.now();
    save(storage, pair, checkedAt);
    return { view: pair.view, checkedAt, saved: false };
  } catch (error) {
    signal?.throwIfAborted();
    const result = await recover(storage, validate, error);
    signal?.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}
