import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { officialUrl } from './inventory.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');

function retryTime(value, now) {
  if (!value) return;
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  if (time > now) return Math.min(time, 8.64e15);
}

function publisherChallenge(headers) {
  return ['cf-mitigated', 'x-vercel-mitigated'].some(key => headers.get(key)?.toLowerCase() === 'challenge');
}

function responseError(response, now, challenge) {
  const { status, headers } = response;
  const suffix = challenge ? ' (publisher challenge)' : status === 403 ? ' (access denied)' : '';
  return Object.assign(Error('HTTP ' + status + suffix), {
    status, transient: !challenge && [408, 429, 500, 502, 503, 504].includes(status),
    retryAt: retryTime(headers.get('retry-after'), now),
  });
}

async function readResponse(response, method, maxBytes, htmlDigestOnly) {
  if (method === 'HEAD') {
    await response.body?.cancel();
    const etag = response.headers.get('etag');
    const modified = response.headers.get('last-modified');
    if (!etag?.trim() && !Number.isFinite(Date.parse(modified))) {
      throw Error('Publisher supplied no metadata validator');
    }
    return { sha256: digest(JSON.stringify({ etag, modified })) };
  }
  if (htmlDigestOnly && !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw Error('Expected a bibliographic HTML page');
  }
  const chunks = [];
  const hash = createHash('sha256');
  let length = 0;
  for await (const part of response.body ?? []) {
    length += part.length;
    if (length > maxBytes) throw Error('Publisher input too large');
    hash.update(part);
    if (!htmlDigestOnly) chunks.push(part);
  }
  if (!length) throw Error('Empty publisher response');
  return { sha256: hash.digest('hex'), ...(!htmlDigestOnly && { bytes: Buffer.concat(chunks) }) };
}

async function download(input, method, { request, maxBytes, timeoutMs, resolveUrl, now, htmlDigestOnly }) {
  let url = resolveUrl(input);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let i = 0; i < 5; i++) {
    const response = await request(url, {
      method, redirect: 'manual', signal, credentials: 'omit',
      headers: { 'user-agent': 'Cryptographic-Risk-Atlas/1.0 (public evidence review)' },
    });
    const challenge = publisherChallenge(response.headers);
    if (response.status !== 200 || challenge) {
      await response.body?.cancel();
      const error = responseError(response, now(), challenge);
      if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.has('location') &&
          !challenge && !htmlDigestOnly && !error.retryAt) {
        url = resolveUrl(response.headers.get('location'), url);
        continue;
      }
      throw error;
    }
    const record = await readResponse(response, method, maxBytes, htmlDigestOnly);
    return { ...record, url, checked: new Date(now()).toISOString() };
  }
  throw Error('Too many publisher redirects');
}

function failure(input, error, retryAt, now) {
  const message = error.cause?.code || error.message;
  const later = retryAt > now ? new Date(retryAt).toISOString() : undefined;
  return Object.assign(Error(input + ' — ' + message + (later ? ' (retry after ' + later + ')' : '')),
    { status: error.status, ...(later && { retryAt: later }) });
}

// Serialize each publisher through the complete request and retry cycle.
// Requests already queued must see a rate limit returned by the first request.
export function collector({ request = fetch, interval = 400, maxBytes = 32 * 1024 * 1024, retries = 2,
  timeoutMs = 60_000, resolveUrl = officialUrl, now = Date.now, sleep = pause, maxWaitMs = 30_000 } = {}) {
  const next = new Map(), active = new Map();
  async function read(host, input, method, { htmlDigestOnly, deadline = Infinity, retryAfter }) {
    if (retryAfter > (next.get(host) ?? 0)) next.set(host, retryAfter);
    for (let attempt = 0; ; attempt++) {
      const start = Math.max(now(), next.get(host) ?? 0);
      if (start - now() > maxWaitMs || start >= deadline) {
        const reason = start >= deadline ? 'Periodic observation budget exhausted' : 'Publisher requested a later retry';
        throw failure(input, Error(reason), start, now());
      }
      if (start > now()) await sleep(start - now());
      if (now() >= deadline) throw failure(input, Error('Periodic observation budget exhausted'));
      next.set(host, now() + interval);
      try {
        return await download(input, method, { request, maxBytes, timeoutMs, resolveUrl, now, htmlDigestOnly });
      } catch (error) {
        const transient = error.transient || error.name === 'TimeoutError' || error.cause?.code;
        const backoff = error.status === 429 ? 15_000 * 2 ** attempt : 1000 * 2 ** attempt;
        const waitUntil = Math.max(error.retryAt ?? 0, transient ? now() + backoff : 0);
        next.set(host, Math.max(next.get(host), waitUntil));
        if (!transient || attempt >= retries || waitUntil - now() > maxWaitMs || waitUntil >= deadline) {
          throw failure(input, error, waitUntil, now());
        }
      }
    }
  }
  return async function obtain(input, method = 'GET', options = {}) {
    if (!['GET', 'HEAD'].includes(method)) throw Error('Unsupported observation method');
    const host = new URL(resolveUrl(input)).host;
    const prior = active.get(host);
    const task = () => read(host, input, method, options);
    const pending = prior ? prior.then(task, task) : task();
    active.set(host, pending);
    try {
      return await pending;
    } finally {
      if (active.get(host) === pending) active.delete(host);
    }
  };
}
