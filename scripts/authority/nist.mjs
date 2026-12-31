import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { officialUrl } from './inventory.mjs';

const helper = fileURLToPath(new URL('./nist.py', import.meta.url));
const fileType = url => new URL(url).pathname.match(/\.(pdf|xlsx)$/i)?.[1].toLowerCase() ?? 'html';

export function extractNist(bytes, type, python = process.env.ATLAS_PYTHON || 'python3') {
  return new Promise((resolve, reject) => {
    const proc = spawn(python, ['-I', '-B', helper, type], { timeout: 120_000, killSignal: 'SIGKILL' });
    const chunks = [];
    let size = 0, message = '';
    proc.on('error', reject);
    proc.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
    proc.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 24 * 1024 * 1024) proc.kill('SIGKILL');
      else chunks.push(chunk);
    });
    proc.stderr.on('data', chunk => { message = (message + chunk).slice(-320); });
    proc.on('close', code => {
      if (code !== 0) return reject(Error('NIST ' + type + ' extraction failed: ' + (message.trim() || 'resource limit')));
      try {
        resolve(JSON.parse(Buffer.concat(chunks)));
      } catch {
        reject(Error('Unreadable extraction output'));
      }
    });
    proc.stdin.end(bytes);
  });
}

export async function publication(job, get, previous, extract = extractNist) {
  const files = {};
  const targets = new Set([job.url, ...job.assets]);
  for (const url of targets) {
    if (targets.size > 20) throw Error('Too many publication attachments');
    const { bytes, sha256, url: finalUrl } = await get(url);
    const type = fileType(url);
    const prior = previous?.files[url];
    const reusable = prior?.sha256 === sha256 && prior.url === finalUrl &&
      (type !== 'html' || Array.isArray(prior.publications));
    const parsed = reusable ? prior : await extract(bytes, type);
    if (type === 'html') {
      if (url.includes('/pubs/') && (parsed.identity !== url || !parsed.units['pub-title'] || !parsed.units['pub-release-date'] ||
          !parsed.links.some(t => /\.pdf(?:$|[?#])/i.test(t)))) {
        throw Error('Missing NIST identity, title, date or publication attachment: ' + url);
      }
      for (const href of parsed.links) targets.add(officialUrl(href, finalUrl));
    }
    files[url] = { ...parsed, type, url: finalUrl, sha256 };
  }
  return { files };
}
