import { randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { markdown, summarize } from './report.mjs';
import { fingerprint, localDate, scan } from './scan.mjs';

function replaceFile(path, bytes) {
  const temporary = path + '.' + randomUUID();
  writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600, flush: true });
  try {
    renameSync(temporary, path);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

export function readObservation(path) {
  if (!existsSync(path)) return;
  if (!lstatSync(path).isFile()) throw Error('Expected a regular local observation file');
  const bytes = gunzipSync(readFileSync(path), { maxOutputLength: 192 * 1024 * 1024 });
  const { state, hash } = JSON.parse(bytes);
  if (!state || hash !== fingerprint(state) || !state.date || !state.records ||
      !Array.isArray(state.coverage) || !Array.isArray(state.pending) || !Array.isArray(state.errors)) {
    throw Error('Invalid or damaged observation state');
  }
  return state;
}

export function readStore(path, edition) {
  const state = readObservation(path);
  if (state && fingerprint(state.edition) !== fingerprint(edition)) {
    throw Error('Observation state belongs to a different edition or parser. Use a separate directory.');
  }
  return state;
}

export function encodeObservation(state) {
  return gzipSync(JSON.stringify({ state, hash: fingerprint(state) }));
}

function acknowledge(state, review, now) {
  if (!state || !review.reviewer?.trim() || !review.note?.trim()) {
    throw Error('A local review needs an alert ID, reviewer and note');
  }
  const record = state.pending.find(row => row.id === review.id);
  if (!record) throw Error('Unknown or previously reviewed alert');
  if (state.errors.some(error => error.source === record.source)) {
    throw Error('Incomplete source check. Retain the review until a successful collection.');
  }
  state.reviews.push({ ...review, reviewed: new Date(now).toISOString(), alert: record });
  state.pending = state.pending.filter(row => row !== record);
  if (!state.pending.some(row => row.source === record.source)) {
    state.records[record.source].accepted = fingerprint(state.records[record.source].observed);
  }
  return state;
}

// One attempt per local day and inventory, including partial results.
// A manual expansion may follow a complete primary-only observation once.
// State is committed first. Repeating the invocation can reconstruct reports
// after a crash without making any network requests or clearing prior alerts.
export async function runOnce({ directory, now = Date.now(), review, extendFrom, ...options }) {
  const { date, due } = localDate(now);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory()) throw Error('Expected a local state directory');
  const lock = join(directory, 'check.lock');
  const path = join(directory, 'observations.json.gz');
  writeFileSync(lock, JSON.stringify({ pid: process.pid, date }), { flag: 'wx', mode: 0o600 });
  try {
    const previous = readStore(path, options.edition);
    if (extendFrom && (review || !due || previous?.date !== date || previous.plan || !options.periodic?.length ||
        !Number.isSafeInteger(extendFrom.run) || extendFrom.run <= 0 ||
        !/^authority-observation-[1-9]\d*$/.test(extendFrom.name) || summarize(previous).exitCode === 1)) {
      throw Error('Invalid same-day coverage expansion');
    }
    if (!previous && ['alerts.json', 'report.md'].some(f => existsSync(join(directory, f)))) {
      throw Error('Previous reports without observation state. Restore the matching baseline.');
    }
    if (previous && date < previous.date) throw Error('Clock predates last observation');
    let state = previous, action;
    if (review) {
      state = acknowledge(state, review, now);
      action = 'review recorded';
    } else if (!extendFrom && date === previous?.date) {
      action = 'already checked';
    } else if (!due) {
      action = 'not due';
    } else {
      state = await scan({ ...options, now, previous });
      if (extendFrom) {
        state.expandedFrom = { ...extendFrom, started: previous.started, pending: previous.pending.map(row => row.id) };
        state.missedDays = previous.missedDays;
      }
      action = extendFrom ? 'expanded' : 'checked';
    }
    if (!state) return { action, date, exitCode: 0 };
    if (action === 'checked' || action === 'expanded' || review) {
      replaceFile(path, encodeObservation(state));
    }
    const report = summarize(state);
    replaceFile(join(directory, 'alerts.json'), JSON.stringify(report, null, 2) + '\n');
    replaceFile(join(directory, 'report.md'), markdown(report));
    return { action, date, exitCode: report.exitCode, open: report.pending.length,
      incomplete: report.errors.length, sources: report.sources, directory };
  } finally {
    unlinkSync(lock);
  }
}
