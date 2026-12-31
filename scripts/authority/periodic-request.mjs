import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import { promisify } from 'node:util';

const paper = 'https://cr.yp.to/chacha/chacha-20080128.pdf';
const keys = ['content-type', 'last-modified', 'etag', 'retry-after', 'cf-mitigated', 'x-vercel-mitigated'];
const format = ['%{http_code}', ...keys.map(key => '%header{' + key + '}')].join('\\n');

// This one server has sent both Content-Length and Transfer-Encoding on HEAD.
// Keep Node's strict parser. Only that framing error on the pinned PDF may
// trigger a separate HEAD with no configuration file, body or redirect.
export async function periodicRequest(url, options, request = fetch, execute = promisify(execFile)) {
  try {
    return await request(url, options);
  } catch (error) {
    if (url !== paper || options.method !== 'HEAD' ||
        !error.cause?.message?.includes("Content-Length can't be present with Transfer-Encoding")) throw error;
  }
  const { stdout } = await execute('curl', [
    '--disable', '--silent', '--show-error', '--head', '--proto', '=https', '--max-redirs', '0',
    '--max-time', '12', '--output', devNull, '--write-out', format,
    '--user-agent', options.headers['user-agent'], '--', paper,
  ], { signal: options.signal, timeout: 13_000, maxBuffer: 8192, encoding: 'utf8' });
  const [code, ...values] = stdout.split('\n');
  if (!/^[2-5]\d\d$/.test(code) || values.length !== keys.length) throw Error('Invalid publisher HEAD response');
  const headers = new Headers(keys.map((key, i) => [key, values[i]]).filter(([, value]) => value));
  if (code === '200' && !/^application\/pdf(?:\s*;|$)/i.test(headers.get('content-type') ?? '')) {
    throw Error('Expected PDF metadata');
  }
  return new Response(null, { status: Number(code), headers });
}
