import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { officialUrl } from './inventory.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');

async function download(input, method, { request, maxBytes, timeoutMs, resolveUrl }) {
  let url = resolveUrl(input);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let i = 0; i < 5; i++) {
    const response = await request(url, {
      method, redirect: 'manual', signal, credentials: 'omit',
      headers: { 'user-agent': 'Cryptographic-Risk-Atlas/1.0 (public evidence review)' },
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.has('location')) {
        url = resolveUrl(response.headers.get('location'), url);
        continue;
      }
      const retry = response.headers.get('retry-after');
      const delay = retry && (/^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now());
      throw Object.assign(Error('HTTP ' + response.status), {
        status: response.status, transient: [408, 429, 500, 502, 503, 504].includes(response.status), delay,
      });
    }
    if (method === 'HEAD') {
      await response.body?.cancel();
      const etag = response.headers.get('etag');
      const modified = response.headers.get('last-modified');
      if (!etag?.trim() && !Number.isFinite(Date.parse(modified))) {
        throw Error('Publisher supplied no metadata validator');
      }
      return { url, sha256: digest(JSON.stringify({ etag, modified })), checked: new Date().toISOString() };
    }
    const chunks = [];
    let length = 0;
    for await (const part of response.body) {
      length += part.length;
      if (length > maxBytes) throw Error('Publisher input too large');
      chunks.push(part);
    }
    if (!length) throw Error('Empty publisher response');
    const bytes = Buffer.concat(chunks);
    return { bytes, url, sha256: digest(bytes), checked: new Date().toISOString() };
  }
  throw Error('Too many publisher redirects');
}

// Bound retries, total input, redirects and per-host request cadence. A publisher
// asking for a long pause should be checked later instead of retrying early.
export function collector({ request = fetch, interval = 400, maxBytes = 32 * 1024 * 1024, retries = 2,
  timeoutMs = 60_000, resolveUrl = officialUrl } = {}) {
  const next = new Map(), paused = new Map();
  return async function obtain(input, method = 'GET') {
    if (!['GET', 'HEAD'].includes(method)) throw Error('Unsupported observation method');
    const host = new URL(resolveUrl(input)).host;
    for (let attempt = 0; ; attempt++) {
      const start = Math.max(Date.now(), next.get(host) ?? 0);
      next.set(host, start + interval);
      if (start > Date.now()) await pause(start - Date.now());
      if (paused.get(host) > Date.now()) throw Error('Publisher requested a later retry: ' + host);
      try {
        return await download(input, method, { request, maxBytes, timeoutMs, resolveUrl });
      } catch (err) {
        const transient = err.transient || err.name === 'TimeoutError' || err.cause?.code;
        if (err.delay > 0) paused.set(host, Date.now() + err.delay);
        if (!transient || attempt >= retries || err.delay > 30_000) {
          throw Object.assign(Error(input + ' — ' + (err.cause?.code || err.message)), { status: err.status });
        }
        const wait = Math.max(err.delay || 0, 1000 * (2 ** attempt) + Math.random() * 500);
        next.set(host, Math.max(next.get(host), Date.now() + wait));
      }
    }
  };
}
