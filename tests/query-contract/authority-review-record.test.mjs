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
const documents = { registry: { files: [{ sha256: digest('document') }] } };
const notice = { id: 'notice', key: 'change', date, source: 'registry', url: reference.url };
const edition = { snapshot: digest('snapshot'), catalog: digest('catalog'), adapter: 2 };
const finding = { id: notice.id, recommendation: 'monitor', basis: 'Section 2', scope: 'Names', next: 'Check revision' };

function fixture(run, { replay = false, exitCode = 2, pending = [notice] } = {}) {
  const cwd = process.cwd();
  withTemporaryDirectory(join(tmpdir(), 'atlas-review-'), directory => {
    try {
      process.chdir(directory);
      const inbox = join('dist/authority-inbox', date, replay ? 'replay-example' : 'run-12-' + origin.name);
      mkdirSync(inbox, { recursive: true });
      const context = { origin: replay ? { replay: true } : origin, exitCode, documents };
      const report = { date, edition, exitCode, pending };
      const coverage = { date, edition, summary: { manualDue: 1 }, rows: [reference] };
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
        items: pending.map(row => ({ ...finding, id: row.id })), manual: [{ ...finding, id: reference.id }] };
      run({ draft, impact, inbox, context, report });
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
