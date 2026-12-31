import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { reviewRecord } from '../../.agents/skills/atlas-authority-review/scripts/review-record.mjs';
import { digest } from '../../scripts/authority/fetch.mjs';
import { matchPrior } from '../../scripts/authority/history.mjs';
import { ledgerId } from '../../scripts/authority/ledger.mjs';
import { jsonBytes, withTemporaryDirectory } from '../../scripts/cli-files.mjs';

const date = '2026-12-31';
const now = Date.parse(date + 'T07:00:00+08:00');
const origin = { run: 12, name: 'authority-observation-1', sha: digest('commit'), conclusion: 'success' };
const reference = { id: 'citation', url: 'https://example.org/', locator: 'Section 2', manualReviewDue: true };
const documents = { registry: { status: 'Reported', files: [{ sha256: digest('document') }] } };
const notice = { id: 'notice', key: 'change', date, source: 'registry', url: reference.url };
const edition = { snapshot: digest('snapshot'), catalog: digest('catalog'), adapter: 2 };
const finding = { id: notice.id, recommendation: 'monitor', topic: 'registration',
  state: 'reported', watch: ['registry', 'status'], basis: 'Section 2', scope: 'Names', next: 'Check revision' };

function packet({ replay = false, exitCode = 2, pending = [notice], errors = [], reviewBy = null,
  date = notice.date, origin = defaults.origin, documents = defaults.documents, edition = defaults.edition } = {}) {
  const inbox = join('dist/authority-inbox', date, replay ? 'replay-example' : 'run-' + origin.run + '-' + origin.name);
  mkdirSync(inbox, { recursive: true });
  const context = { origin: replay ? { replay: true } : origin, exitCode, documents };
  const report = { date, edition, exitCode, pending, errors };
  const coverage = { date, edition, summary: { manualDue: 1 }, rows: [{ ...reference, reviewBy }] };
  const files = { 'alerts.json': jsonBytes(report), 'context.json': jsonBytes(context), 'report.md': 'Summary' };
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(inbox, file), bytes);
  const materials = Object.fromEntries(Object.entries(files).map(([file, bytes]) => [file, digest(bytes)]));
  const ledger = { version: 1, date, edition, origin: context.origin, materials, exitCode, items: pending,
    coverage: coverage.summary,
    coverageSha256: ledgerId(coverage), incomplete: exitCode === 1 ? ['missing'] : [] };
  const id = ledgerId(ledger);
  const impact = join(inbox, 'impact-' + id.slice(0, 16));
  mkdirSync(impact);
  writeFileSync(join(impact, 'impact.json'), jsonBytes(ledger));
  writeFileSync(join(impact, 'coverage.json'), jsonBytes(coverage));
  const draft = { ledger: id, mode: 'live', reviewer: 'Test', summary: 'Checked', limits: 'Test only',
    items: pending.map(row => ({ ...finding, id: row.id })),
    manual: [{ ...finding, id: reference.id, watch: undefined, topic: 'citation',
      recommendation: 'defer', state: 'unconfirmed' }] };
  return { draft, impact, inbox, context, report };
}

function save(inbox, review, child = '') {
  const out = join(inbox, child);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'review.md'), 'Private review');
  writeFileSync(join(out, 'review.json'), jsonBytes(review));
}

const defaults = { origin, documents, edition };
const tomorrow = now + 86400000;
const nextRun = { date: '2027-01-01', origin: { ...origin, run: 13 } };

function fixture(run, options) {
  const cwd = process.cwd();
  withTemporaryDirectory(join(tmpdir(), 'atlas-review-'), directory => {
    try {
      process.chdir(directory);
      run(packet(options));
    } finally {
      process.chdir(cwd);
    }
  });
}

test('private reports preserve source history and ignore attempts to supply approvals or substitute documents', () => {
  fixture(({ draft, impact, context, report }) => {
    draft.humanApproval = true;
    draft.items[0].documents = {};
    const review = reviewRecord(impact, draft, now);
    assert.equal(review.humanApproval, false);
    assert.equal(review.acknowledged, false);
    assert.deepEqual(review.items[0].documents, documents.registry);
    assert.equal(review.manual[0].locator, reference.locator);
    const next = { report: { ...report, date: '2027-01-01' }, origin: { run: 13 }, documents, exitCode: 2 };
    assert.equal(matchPrior(next, notice, { context, report, review }).reusable, true);
    const replay = reviewRecord(impact, { ...draft, mode: 'replay' }, now);
    assert.deepEqual(replay.origin, { replay: true });
    assert.equal(matchPrior(next, notice, { context, report, review: replay }), undefined);
    assert.throws(() => reviewRecord(impact, draft, now + 86400000), /today/);
  });
});

test('a partial packet stays incomplete and a historical replay cannot serve as a live packet', () => {
  fixture(({ draft, impact }) => {
    assert.throws(() => reviewRecord(impact, draft, now), /hosted packet/);
    const review = reviewRecord(impact, { ...draft, mode: 'replay' }, now);
    assert.equal(review.exitCode, 1);
    assert.deepEqual(review.incomplete, ['missing']);
    assert.equal(review.items.length, 1);
  }, { replay: true, exitCode: 1 });
});

test('a clean observation can still require manual review of a citation', () => {
  fixture(({ draft, impact }) => {
    assert.throws(() => reviewRecord(impact, { ...draft, manual: [] }, now), /Missing/);
    const review = reviewRecord(impact, draft, now);
    assert.deepEqual(review.items, []);
    assert.equal(review.manual[0].id, reference.id);
  }, { pending: [], exitCode: 0 });
});

test('reject mismatched ledgers, changed files and incomplete or ambiguous findings', () => {
  fixture(({ draft, impact, inbox }) => {
    const check = patch => reviewRecord(impact, { ...draft, ...patch }, now);
    assert.throws(() => check({ ledger: digest('other') }), /different impact ledger/);
    assert.throws(() => check({ items: [] }), /Missing/);
    assert.throws(() => check({ items: [finding, finding] }), /duplicate/);
    assert.throws(() => check({ items: [{ ...finding, id: 'wrong' }] }), /finding ID/);
    assert.throws(() => check({ items: [{ ...finding, basis: '  ' }] }), /Missing review text/);
    assert.throws(() => check({ items: [{ ...finding, recommendation: 'approve' }] }), /recommendation/);
    writeFileSync(join(inbox, 'report.md'), 'Edited');
    assert.throws(() => check({}), /digest mismatch/);
  });
});

test('new and repeated topics are distinct from the full inventory and overdue review dates', () => {
  fixture(({ draft, impact, inbox }) => {
    const first = reviewRecord(impact, draft, now);
    assert.deepEqual(first.changes.attention.map(row => row.topic), ['registration', 'citation']);
    assert.deepEqual(first.changes.newlyDue, [reference.id]);
    save(inbox, first, 'manual-0700-review-123456');
    const next = packet({ ...nextRun, edition: { ...edition, snapshot: digest('unrelated') },
      pending: [{ ...notice, id: 'successor', key: 'new event' }] });
    next.draft.items[0].basis = 'Same outcome, new paragraph number';
    next.draft.changes = { attention: ['injected'] };
    const repeat = reviewRecord(next.impact, next.draft, tomorrow);
    assert.equal(repeat.changes.history.status, 'verified');
    assert.deepEqual(repeat.changes.attention, []);
    assert.deepEqual(repeat.changes.newlyDue, []);
    assert.equal(repeat.items[0].id, 'successor');
    assert.equal(repeat.manual.length, 1);
    assert.equal(repeat.humanApproval, false);
    assert.equal(reviewRecord(next.impact, { ...next.draft, mode: 'replay' }, tomorrow).changes, undefined);
  });
});

test('only new evidence, a substantive proposal or a reopened regression warrants attention', () => {
  fixture(({ draft, impact, inbox }) => {
    const aligned = { ...finding, recommendation: 'retain', watch: undefined };
    draft.items = [aligned];
    const first = reviewRecord(impact, draft, now);
    assert.deepEqual(first.changes.attention.map(row => row.topic), ['citation']);
    save(inbox, first);
    const wrong = { ...aligned, recommendation: 'revise', state: 'wrong-locator' };
    const check = (item, time) => reviewRecord(impact, { ...draft, items: [item] }, now + time);
    const regression = check(wrong, 1);
    assert.deepEqual(regression.changes.attention, [{ topic: 'registration', reason: 'changed' }]);
    save(inbox, regression, 'review-20261231T000000001Z');
    assert.deepEqual(check(wrong, 2).changes.attention, []);
    const fixed = check(aligned, 3);
    assert.deepEqual(fixed.changes.attention, []);
    save(inbox, fixed, 'review-20261231T000000003Z');
    assert.equal(check(wrong, 4).changes.attention.length, 1);
    draft.manual[0].state = 'implementation-identified';
    assert.deepEqual(check(aligned, 5).changes.attention, [{ topic: 'citation', reason: 'changed' }]);
    draft.manual[0].recommendation = 'retain';
    assert.equal(check(aligned, 6).changes.attention.length, 1);
  });
});

test('watch the exact official status and report changed and unavailable evidence separately', () => {
  fixture(({ draft, impact, inbox }) => {
    save(inbox, reviewRecord(impact, draft, now));
    const next = packet({ ...nextRun, documents: { registry: { status: 'Verified' } } });
    assert.throws(() => reviewRecord(next.impact, next.draft, tomorrow), /observed status/);
    next.draft.items[0].state = 'verified';
    const changed = reviewRecord(next.impact, next.draft, tomorrow);
    assert.deepEqual(changed.changes.attention, [{ topic: 'registration', reason: 'changed' }]);
    delete next.draft.items[0].watch;
    assert.throws(() => reviewRecord(next.impact, next.draft, tomorrow), /continuing watch/);
    const gap = packet({ ...nextRun, origin: { ...origin, run: 14 }, documents: {} });
    const unknown = reviewRecord(gap.impact, gap.draft, tomorrow);
    assert.deepEqual(unknown.changes.collection, ['watch/registration']);
    assert.deepEqual(unknown.changes.attention, []);
    gap.draft.items[0].state = 'verified';
    assert.throws(() => reviewRecord(gap.impact, gap.draft, tomorrow), /missing status/);
  });
});

test('a disappeared notice still needs an interpretation and an independent database finding can surface', () => {
  fixture(({ draft, impact, inbox }) => {
    save(inbox, reviewRecord(impact, draft, now));
    const next = packet({ ...nextRun, pending: [], exitCode: 0, reviewBy: nextRun.date });
    const check = () => reviewRecord(next.impact, next.draft, tomorrow);
    assert.throws(check, /missing topic/);
    next.draft.other = [{ ...finding, id: finding.topic }];
    assert.deepEqual(check().changes.newlyDue, ['citation']);
    assert.deepEqual(check().changes.attention, []);
    next.draft.other.push({ ...finding, id: 'outside', topic: 'outside', recommendation: 'revise',
      state: 'missing-reference', watch: undefined });
    assert.deepEqual(check().changes.attention, [{ topic: 'outside', reason: 'first-seen' }]);
  });
});

test('a partial review compares each source separately and escalates at stale and blocked thresholds', () => {
  const missing = days => ({ source: 'missing', days });
  fixture(({ draft, impact, inbox }) => {
    const first = reviewRecord(impact, draft, now);
    assert.deepEqual(first.changes.collection, ['missing']);
    save(inbox, first);
    let run = 12;
    for (const days of [1, 2, 3, 4, 5]) {
      const next = packet({ ...nextRun, origin: { ...origin, run: ++run }, exitCode: 1,
        errors: [missing(days), { source: 'other', days: 1 }] });
      const result = reviewRecord(next.impact, next.draft, tomorrow + days);
      const expected = { 1: ['other'], 2: ['missing'], 4: ['missing'] };
      assert.deepEqual(result.changes.collection, expected[days] ?? []);
      assert.deepEqual(result.changes.attention, []);
      assert.equal(result.exitCode, 1);
      save(next.inbox, result);
    }
  }, { exitCode: 1, errors: [missing(1)] });
});

test('never silence an item using a corrupt, ambiguous or substituted private review', () => {
  fixture(({ draft, impact, inbox }) => {
    const valid = reviewRecord(impact, draft, now);
    save(inbox, valid);
    const latest = reviewRecord(impact, draft, now + 1);
    const check = () => reviewRecord(impact, draft, now + 2);
    const revision = 'review-20261231T000000001Z';
    save(inbox, { ...latest, acknowledged: true }, revision);
    assert.equal(check().changes.history.status, 'unavailable');
    assert.equal(check().changes.attention.length, 2);
    save(inbox, latest, revision);
    assert.equal(check().changes.history.status, 'verified');
    save(inbox, latest, 'review-20261231T000000002Z');
    assert.match(check().changes.history.reason, /Ambiguous/);
    assert.equal(check().changes.attention.length, 2);
  });
});

test('reject absent, inconsistent or conflicting topic information', () => {
  fixture(({ draft, impact }) => {
    const check = patch => reviewRecord(impact, { ...draft, ...patch }, now);
    assert.throws(() => check({ items: [{ ...finding, state: undefined }] }), /stable topic/);
    assert.throws(() => check({ items: [{ ...finding, watch: ['invalid'] }] }), /status path/);
    assert.throws(() => check({ other: [finding] }), /stable topic/);
    assert.throws(() => check({ other: [{ ...finding, id: finding.topic, recommendation: 'revise' }] }), /Conflicting/);
  });
});

test('upgrading a previous report requires identical material and findings', () => {
  fixture(({ draft, impact, inbox }) => {
    const { changes, collectionIssues, other, ...legacy } = reviewRecord(impact, draft, now);
    const strip = ({ topic, state, watch, reviewBy, ...row }) => row;
    legacy.items = legacy.items.map(strip);
    legacy.manual = legacy.manual.map(strip);
    save(inbox, legacy, 'manual-0700-review-130812');
    const upgraded = reviewRecord(impact, draft, now + 1);
    assert.equal(upgraded.changes.history.status, 'identical-legacy');
    assert.deepEqual(upgraded.changes.attention, []);
    draft.manual[0].basis = 'New evidence';
    const different = reviewRecord(impact, draft, now + 2);
    assert.equal(different.changes.history.status, 'unavailable');
    assert.equal(different.changes.attention.length, 2);
  });
});
