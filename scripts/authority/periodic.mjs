import { digest } from './fetch.mjs';
import { sourceRecords } from './inventory.mjs';

// Only these publisher origins may be contacted outside the primary adapters.
// Never expand the network boundary from links returned by a publisher.
const categories = {
  standard: [
    'bips.dev', 'cyclonedx.org', 'docs.oasis-open.org', 'eips.ethereum.org', 'falcon-sign.info',
    'listings.pcisecuritystandards.org', 'openid.net', 'pq-crystals.org', 'pqc-hqc.org', 'signal.org',
    'webstore.ansi.org', 'www.etsi.org', 'www.gsma.com', 'www.iso.org', 'www.secg.org', 'www.w3.org',
  ],
  policy: [
    'cirg.org', 'english.aivd.nl', 'nukib.gov.cz', 'openai.com', 'www.aha.org', 'www.cryptrec.go.jp',
    'www.federalregister.gov', 'www.govinfo.gov', 'www.ncsc.gov.uk', 'www.nsa.gov', 'www.whitehouse.gov',
  ],
  software: [
    'btrfs.readthedocs.io', 'doc.libsodium.org', 'docs.aws.amazon.com', 'docs.kernel.org',
    'docs.openssl.org', 'docs.oracle.com', 'docs.rs', 'docs.strongswan.org', 'downloads.bouncycastle.org',
    'downloads.osmocom.org', 'fedoraproject.org', 'github.com', 'go.dev', 'learn.microsoft.com',
    'man.freebsd.org', 'man.openbsd.org', 'mbed-tls.readthedocs.io', 'openzfs.github.io', 'pkg.go.dev',
    'raw.githubusercontent.com', 'security.apple.com', 'veracrypt.io', 'www.openssh.org', 'www.openwall.com',
  ],
  network: [
    'blog.ethereum.org', 'developer.bitcoin.org', 'ethereum.org', 'pq.ethereum.org', 'ripple.com',
    'solana.com', 'xrpl.org',
  ],
  bibliography: [
    'arxiv.org', 'cordis.europa.eu', 'cr.yp.to', 'doi.org', 'files.usenix.org', 'homes.esat.kuleuven.be',
    'ir.cwi.nl', 'openssl-library.org', 'pure.tue.nl', 'quantumai.google', 'saweis.net', 'sweet32.info',
    'u.math.biu.ac.il', 'w2.eff.org', 'weakdh.org', 'who.paris.inria.fr', 'www.cwi.nl', 'www.iacr.org',
    'www.ieee-security.org', 'www.schneier.com', 'www.usenix.org',
  ],
};
const publishers = new Map(Object.entries(categories).flatMap(([group, hosts]) => hosts.map(h => [h, group])));
const intervals = { software: [7, 30], network: [7, 30], standard: [14, 30], policy: [7, 14], bibliography: [30, 90] };

// These HTML pages intermittently or permanently omit validators. Keep one
// comparable byte signal across runs, even when Last-Modified reappears.
const bibliographyPages = new Set([
  'https://www.cwi.nl/en/news/2012/cwi-cryptanalist-discovers-new-cryptographic-attack-variant-in-flame-spy-malware/',
  'https://www.schneier.com/academic/archives/1994/09/description_of_a_new.html',
  'https://www.schneier.com/academic/fortuna/',
  'https://ir.cwi.nl/pub/26763',
]);

export function periodicUrl(input, parent) {
  const url = new URL(input, parent);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !publishers.has(url.hostname) ||
      (parent && url.origin !== new URL(parent).origin)) {
    throw Error(parent ? 'Unsupported redirect outside the original HTTPS origin' : 'Unsupported periodic publisher');
  }
  url.hash = '';
  return url.href;
}

export function periodicJobs(atlas, catalog, daily) {
  const known = new Set(daily.flatMap(job => job.refs.map(ref => ref.id)));
  const groups = new Map();
  for (const ref of sourceRecords(atlas, catalog).values()) {
    if (known.has(ref.id)) continue;
    const target = new URL(ref.url);
    target.hash = '';
    const category = publishers.get(target.hostname) ?? 'unclassified';
    const url = category === 'unclassified' ? target.href : periodicUrl(target.href);
    const key = 'periodic:' + digest(url);
    if (!groups.has(key)) groups.set(key, { key, type: 'periodic', category, url, refs: [],
      method: category === 'bibliography' && !bibliographyPages.has(url) ? 'HEAD' : 'GET' });
    groups.get(key).refs.push(ref);
  }
  for (const job of groups.values()) {
    const uses = job.refs.map(row => atlas.evidence_usage[row.id]);
    job.priority = uses.some(u => u?.decisions.length) ? 'decision' :
      uses.some(u => u?.projections.length) ? 'projection' : 'reference';
    job.interval = intervals[job.category]?.[job.priority === 'reference' ? 1 : 0] ?? 1;
  }
  return [...groups.values()].sort((a, b) => a.priority.localeCompare(b.priority) || a.key.localeCompare(b.key));
}

export function nextReview(checked, days) {
  return new Date(Date.parse(checked) + days * 86_400_000).toISOString().slice(0, 10);
}

// A successful HEAD proves only that a bibliographic validator was returned.
// All other responses remain opaque bytes. Do not parse code, PDFs or scripts.
export async function observePeriodic(job, get, previous, timing = {}) {
  if (job.category === 'unclassified') throw Error('Publisher needs a monitoring policy');
  const htmlDigestOnly = job.category === 'bibliography' && job.method === 'GET';
  if (htmlDigestOnly && !bibliographyPages.has(job.url)) throw Error('Unsupported bibliographic page');
  const record = await get(job.url, job.method, { ...timing, htmlDigestOnly });
  if (!record.sha256 || !record.url || periodicUrl(record.url, job.url) !== record.url) {
    throw Error('Invalid periodic observation');
  }
  if (job.method === 'GET' && /\.pdf$/i.test(new URL(job.url).pathname) &&
      !record.bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw Error('Expected a PDF response');
  const kind = job.method === 'HEAD' ? 'metadata' : 'bytes';
  const metadata = { kind, resolved: record.url, sha256: record.sha256 };
  const before = previous?.metadata;
  const changes = before && (before.kind !== kind || before.resolved !== record.url || before.sha256 !== record.sha256)
    ? [{ path: ['periodic', kind], before, after: metadata }] : [];
  return { changes, observation: { metadata, files: {
    [job.url]: { type: kind, url: record.url, sha256: record.sha256, units: {} },
  } } };
}
