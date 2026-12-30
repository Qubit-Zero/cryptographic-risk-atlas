import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readObservation } from './store.mjs';

const repository = 'Qubit-Zero/cryptographic-risk-atlas';
const workflow = 'authority.yml';
const prefix = 'authority-observation-';
const file = 'observations.json.gz';

function gh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8', timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_HOST: 'github.com' },
  });
}

function api(path) {
  return JSON.parse(gh(['api', 'repos/' + repository + '/actions/' + path]));
}

function trusted(run) {
  return run.head_repository?.full_name === repository && run.head_branch === 'master' &&
    run.path === '.github/workflows/' + workflow &&
    ['schedule', 'workflow_dispatch'].includes(run.event) && Number.isSafeInteger(run.id);
}

// Review must never silently consume yesterday's success after today's failed
// job. Restore may skip a failed attempt that never produced an observation.
export function selectArtifact({ restore, runId, attempt, initialize }, request = api) {
  const page = request('workflows/' + workflow + '/runs?branch=master&per_page=30');
  const runs = page.workflow_runs.filter(trusted).sort((a, b) => b.run_number - a.run_number);
  for (const run of runs) {
    const current = restore && run.id === runId;
    if (current && attempt === 1) continue;
    // A queued fallback can be waiting on this very job's concurrency lock.
    if (restore && !current && run.run_attempt === 1 && ['queued', 'pending'].includes(run.status)) continue;
    if (!current && run.status !== 'completed') throw Error('Collection still running: ' + run.id);
    const list = request('runs/' + run.id + '/artifacts?per_page=100');
    const candidates = list.artifacts.filter(item => {
      const suffix = item.name.slice(prefix.length);
      return item.name.startsWith(prefix) && /^[1-9]\d*$/.test(suffix) &&
        Number(suffix) <= (current ? attempt - 1 : run.run_attempt);
    }).sort((a, b) => b.id - a.id);
    const artifact = candidates[0];
    if (!artifact) {
      if (current || (restore && run.conclusion !== 'success')) continue;
      throw Error('Missing observation for run ' + run.id);
    }
    if (artifact.expired || artifact.size_in_bytes > 64 * 1024 * 1024 ||
        artifact.workflow_run?.id !== run.id || artifact.workflow_run.head_sha !== run.head_sha ||
        (!restore && artifact.name !== prefix + run.run_attempt)) {
      throw Error('Expired, mismatched or superseded observation for run ' + run.id);
    }
    return { run: run.id, sha: run.head_sha, name: artifact.name, conclusion: run.conclusion };
  }
  if (restore && initialize) return null;
  throw Error('No previous collection found. A first collection needs explicit initialization.');
}

export function downloadObservation(options) {
  const origin = selectArtifact(options);
  if (!origin) return null;
  const dir = mkdtempSync(join(tmpdir(), 'atlas-observation-'));
  try {
    gh(['run', 'download', String(origin.run), '-R', repository, '--name', origin.name, '--dir', dir]);
    const path = join(dir, file);
    if (readdirSync(dir).length !== 1 || !lstatSync(path).isFile() ||
        lstatSync(path).size > 64 * 1024 * 1024) throw Error('Unexpected observation archive');
    const state = readObservation(path);
    if (!state || !Array.isArray(state.reviews) || state.reviews.length) {
      throw Error('Expected public observations without review receipts');
    }
    return { origin, state };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
