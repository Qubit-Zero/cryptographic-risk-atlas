import assert from 'node:assert/strict';
import test from 'node:test';
import { prepare } from '../../scripts/authority-check.mjs';
import { collector, digest } from '../../scripts/authority/fetch.mjs';
import { observePeriodic, periodicUrl } from '../../scripts/authority/periodic.mjs';
import { periodicRequest } from '../../scripts/authority/periodic-request.mjs';
import { scan } from '../../scripts/authority/scan.mjs';

const { atlas, catalog, edition, periodic } = prepare();
const host = periodic.filter(job => new URL(job.url).hostname === 'solana.com');
const start = Date.parse('2026-12-31T06:07:00+08:00');

function clocked(request, options = {}) {
  let time = options.start ?? start;
  const calls = [];
  const get = collector({
    now: () => time, sleep: async ms => { time += ms; }, maxWaitMs: 60_000,
    interval: 750, resolveUrl: periodicUrl, ...options,
    request: async (url, init) => {
      assert.equal(init.redirect, 'manual');
      assert.equal(init.credentials, 'omit');
      calls.push([url, time - start]);
      return request(calls.length, url, init);
    },
  });
  return { get, calls };
}

test('same-host work waits for the complete retry cycle, while other hosts remain available', async () => {
  const [one, two] = host;
  const other = periodic.find(j => j.url.startsWith('https://pkg.go.dev/'));
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const { get, calls } = clocked(n => {
    if (n === 1) return first;
    if (n === 3) return new Response(null, { status: 429 });
    return new Response('content');
  });
  const batch = Promise.all([get(one.url), get(two.url)]);
  await get(other.url);
  assert.deepEqual(calls, [[one.url, 0], [other.url, 0]]);
  release(new Response(null, { status: 429, headers: { 'retry-after': '25' } }));
  await batch;
  assert.deepEqual(calls.slice(2), [[one.url, 25_000], [one.url, 55_000], [two.url, 55_750]]);
});

test('a long HTTP-date applies to the whole publisher across slots until its deadline', async t => {
  let slot = start;
  t.mock.method(Date, 'now', () => slot);
  const [one, two] = host;
  const plan = { atlas, catalog, edition, jobs: [], periodic: [one, two] };
  const until = start + 2 * 86_400_000;
  const limited = clocked(() => new Response(null, {
    status: 429, headers: { 'retry-after': new Date(until).toUTCString() },
  }));
  const initial = await scan({ ...plan, now: start, get: limited.get });
  assert.equal(limited.calls.length, 1);
  assert.equal(initial.errors.length, 2);
  assert.ok(initial.errors.every(e => e.warnings[0].retryAt === new Date(until).toISOString()));
  const tomorrow = start + 86_400_000;
  slot = tomorrow;
  const next = clocked(() => assert.fail('early retry'), { start: tomorrow });
  const deferred = await scan({ ...plan, now: tomorrow, get: next.get, previous: initial });
  assert.equal(next.calls.length, 0);
  assert.ok(deferred.errors.every(e => e.days === 2 && e.lastComplete === null));
  const final = clocked(() => new Response('ok'), { start: until });
  slot = until;
  const resumed = await scan({ ...plan, now: until, get: final.get, previous: deferred });
  assert.equal(final.calls.length, 2);
  assert.deepEqual(resumed.errors, []);
  assert.equal(resumed.records[one.key].checked, resumed.date);
});

test('HTTP 429 and 503 have bounded retries. A deadline prevents a late start', async () => {
  const url = host[0].url;
  for (const [status, times] of [[429, [0, 15_000, 45_000]], [503, [0, 1000, 3000]]]) {
    const { get, calls } = clocked(() => new Response(null, { status }));
    await assert.rejects(get(url), error => error.status === status);
    assert.deepEqual(calls.map(([, time]) => time), times);
  }
  const { get, calls } = clocked(() => new Response(null, { status: 429 }));
  await assert.rejects(get(url, 'GET', { deadline: start + 5000 }), /429/);
  assert.equal(calls.length, 1);
});

test('reject challenges and off-origin redirects without retrying or following them', async () => {
  for (const [status, headers, reason] of [[403, {}, /access denied/],
    [200, { 'cf-mitigated': 'challenge' }, /challenge/], [503, { 'cf-mitigated': 'challenge' }, /challenge/],
    [429, { 'x-vercel-mitigated': 'challenge' }, /challenge/],
    [302, { 'x-vercel-mitigated': 'challenge', location: '/test' }, /challenge/],
    [302, { location: 'https://www.iso.org/standard/1234.html' }, /outside/],
    [301, { location: 'http://solana.com/other' }, /outside/]]) {
    const { get, calls } = clocked(() => new Response('unavailable', { status, headers }));
    await assert.rejects(observePeriodic(host[0], get), reason);
    assert.deepEqual(calls, [[host[0].url, 0]]);
  }
});

test('only four exact bibliography pages permit a bounded original HTML digest', async () => {
  const pages = periodic.filter(j => j.category === 'bibliography' && j.method === 'GET');
  assert.deepEqual(pages.flatMap(j => j.refs.map(r => r.id)).sort(), [
    'cwi-flame-collision', 'fortuna-authors-overview', 'schneier-1994-blowfish-specification', 'stevens-sha1-collision',
  ]);
  const content = 'private test marker';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  for (const job of pages) {
    const { get } = clocked(() => new Response(content, { headers: html }));
    const observation = await observePeriodic(job, async (...args) => {
      const response = await get(...args);
      assert.ok(!('bytes' in response));
      return response;
    });
    assert.equal(observation.observation.metadata.kind, 'bytes');
    assert.equal(observation.observation.metadata.sha256, digest(content));
    assert.ok(!JSON.stringify(observation).includes(content));
    const changed = clocked(() => new Response('changed', { headers: html }));
    assert.equal((await observePeriodic(job, changed.get, observation.observation)).changes.length, 1);
  }
  const page = pages[0];
  await assert.rejects(observePeriodic({ ...page, url: page.url + '?copy' }, assert.fail), /Unsupported/);
  for (const [response, reason] of [[new Response(content), /HTML/],
    [new Response('', { headers: html }), /Empty/], [new Response(content, { headers: html }), /too large/],
    [Response.redirect(page.url + 'elsewhere'), /HTTP 302/]]) {
    const { get, calls } = clocked(() => response, { maxBytes: 5 });
    await assert.rejects(observePeriodic(page, get), reason);
    assert.equal(calls.length, 1);
  }
});

test('the HEAD compatibility request is limited to one PDF and one framing error', async () => {
  const url = periodic.find(j => j.refs.some(r => r.id === 'bernstein-chacha-definition')).url;
  const init = { method: 'HEAD', headers: { 'user-agent': 'test' } };
  const conflict = () => { throw Error('parse failure', { cause: Error("Content-Length can't be present with Transfer-Encoding") }); };
  const execute = async (file, args, options) => {
    assert.equal(file, 'curl');
    assert.equal(args[0], '--disable');
    assert.ok(args.includes('--head') && !args.includes('--location'));
    assert.equal(args[args.indexOf('--proto') + 1], '=https');
    assert.equal(args.at(-1), url);
    assert.equal(options.shell, undefined);
    return { stdout: '200\napplication/pdf\nMon, 28 Jan 2008 15:48:17 GMT\n\n\n\n' };
  };
  const response = await periodicRequest(url, init, conflict, execute);
  assert.equal(response.headers.get('last-modified'), 'Mon, 28 Jan 2008 15:48:17 GMT');
  assert.equal(response.body, null);
  await assert.rejects(periodicRequest(url + '?other', init, conflict, assert.fail), /parse failure/);
  await assert.rejects(periodicRequest(url, { method: 'GET' }, conflict, assert.fail), /parse failure/);
  await assert.rejects(periodicRequest(url, init, () => { throw Error('TLS failure'); }, assert.fail), /TLS/);
  const deny = () => new Response(null, { status: 403 });
  assert.equal((await periodicRequest(url, init, deny, assert.fail)).status, 403);
  await assert.rejects(periodicRequest(url, init, conflict, async () => ({
    stdout: '200\ntext/html\n\n\n\n\n',
  })), /Expected PDF/);
  await assert.rejects(periodicRequest(url, init, conflict, async () => ({ stdout: '200' })), /Invalid/);
});
