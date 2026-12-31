import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { digest } from './fetch.mjs';

// A literal search across punctuation, wrapped prose and Unicode variants.
// Input from publishers and reviewers is never interpreted as a pattern.
const compact = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const textFile = /\.(?:[cm]?[jt]sx?|py|sh|css|html?|md(?:\.in)?|txt|ya?ml|jsonl?|csv|xml|toml|svg)$/i;

function* repository() {
  const names = execFileSync('git', ['-c', 'core.fsmonitor=false', 'ls-files',
    '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  for (const path of [...new Set(names.split('\0').filter(name => textFile.test(name)))].sort()) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) continue; // Deleted entries remain in the Git index.
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw Error('Cannot check repository file: ' + path);
    yield [path, readFileSync(path, 'utf8')];
  }
}

function area(path) {
  if (path.startsWith('releases/')) return 'historical';
  if (/^(?:tests|examples)\//.test(path)) return 'example or test';
  if (/^(?:banking-catalog\.json|scripts\/banking\/)/.test(path)) return 'website';
  if (path.startsWith('data/')) return 'database';
  return 'other';
}

function lineAt(ends, offset) {
  let lo = 0, hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ends[mid] <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

export function searchResidue(groups, files = repository()) {
  const patterns = new Map(), codes = new Map(), result = new Map();
  for (const [id, terms] of groups) {
    result.set(id, []);
    for (const term of terms) {
      const pattern = compact(term);
      if (pattern.length > 256) continue;
      const short = pattern.length < 6;
      if (short && !/^(?:\d{3,5}|0x[a-f0-9]{2,3})$/.test(pattern)) continue;
      const map = short ? codes : patterns;
      if (!map.has(pattern)) map.set(pattern, new Map());
      map.get(pattern).set(id, term);
    }
  }
  if (!patterns.size && !codes.size) return result;
  for (const [path, body] of files) {
    const ends = [];
    const codeLines = new Map();
    let size = 0;
    const text = body.split('\n').map((line, index) => {
      if (codes.size) {
        for (const [code] of line.toLowerCase().matchAll(/\b(?:\d{3,5}|0x[a-f0-9]{2,3})\b/g)) {
          if (!codes.has(code)) continue;
          if (!codeLines.has(code)) codeLines.set(code, new Set());
          codeLines.get(code).add(index + 1);
        }
      }
      const value = compact(line);
      size += value.length;
      ends.push(size);
      return value;
    }).join('');
    const matches = new Map();
    function record(owners, lines) {
      for (const [id, term] of owners) {
        if (!matches.has(id)) matches.set(id, []);
        matches.get(id).push({ term, lines: [...lines] });
      }
    }
    for (const [code, lines] of codeLines) record(codes.get(code), lines);
    for (const [pattern, owners] of patterns) {
      let start = text.indexOf(pattern);
      if (start < 0) continue;
      const lines = new Set();
      while (start >= 0) {
        lines.add(lineAt(ends, start));
        start = text.indexOf(pattern, start + pattern.length);
      }
      record(owners, lines);
    }
    if (!matches.size) continue;
    const sha256 = digest(body);
    for (const [id, hits] of matches) result.get(id).push({ path, area: area(path), sha256, hits });
  }
  return result;
}

export function extraTerms(input) {
  if (!Array.isArray(input) || input.length > 32 || input.some(s =>
    typeof s !== 'string' || s.length > 256 || compact(s).length < 6)) {
    throw Error('Expected up to 32 literal terms of 6–256 letters or digits each');
  }
  return input;
}
