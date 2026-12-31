const total = (rows, field) => rows.reduce((n, row) => n + row[field], 0);
const distinct = values => [...new Set(values)].sort();
const safe = value => String(value ?? 'absent').replace(/[\x00-\x1f<>|\x60]/g, ' ').slice(0, 280);
const sample = value => {
  if (value === null || value === undefined) return 'absent';
  if (typeof value === 'object') return Array.isArray(value) ? value.map(safe).join(', ') : 'record';
  return /^[a-f0-9]{64}$/.test(value) ? value.slice(0, 12) : safe(value);
};

export function summarize(state) {
  const { records, ...report } = state;
  const { coverage, errors, pending, missedDays } = report;
  const incomplete = errors.length > 0 || Object.keys(report.feedErrors ?? {}).length > 0 ||
    coverage.some(t => t.status === 'incomplete') || missedDays >= 2;
  const groups = Object.groupBy(coverage, r => r.key.split(':')[0]);
  const sources = Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, {
    groups: rows.length, evidence: total(rows, 'references'),
    complete: rows.filter(t => !['incomplete', 'not due'].includes(t.status)).length,
    ...(key === 'periodic' && { notDue: rows.filter(t => t.status === 'not due').length }),
    files: total(rows, 'files'), units: total(rows, 'units'), registryRows: total(rows, 'rows'),
    errata: total(rows, 'errata'), scannedPages: rows.flatMap(t => t.scanned.flatMap(s => s.pages)).length,
  }]));
  return {
    ...report, sources, exitCode: incomplete ? 1 : pending.length ? 2 : 0,
    reviewRequired: pending.length > 0, stale: missedDays >= 2 || errors.some(t => t.days >= 2),
    promotionBlocked: missedDays >= 4 || errors.some(t => t.days >= 4),
    ratingsModified: false, timeZone: 'Asia/Shanghai', dueAt: '06:00',
    lastComplete: Object.fromEntries(Object.entries(records).map(([k, v]) => [k, v.checked ?? null])),
  };
}

function details(lines, refs) {
  if (!refs.length) {
    lines.push('No cited key matches this discovery. Review it for coverage.', '');
    return;
  }
  lines.push('<details><summary>Evidence and dependent entries (' + refs.length + ')</summary>', '');
  for (const ref of refs) {
    const out = ref.impact;
    lines.push('- ' + safe(ref.evidence) + ' — ' + safe(ref.locator) +
      (ref.matchingSections?.length ? ' (section match ' + ref.matchingSections.map(safe).join(', ') + ')' : ''));
    if (out) {
      const entries = distinct([...out.subjects, ...out.website?.componentParents ?? [], ...out.website?.references ?? []]);
      const counts = [out.facts.length + ' facts', out.decisions.length + ' decisions', out.projections.length + ' projections'];
      lines.push('  - ' + counts.join(', ') + '. Related entries: ' + (entries.map(safe).join(', ') || 'none'));
      if (out.facts.length) lines.push('  - Facts: ' + out.facts.map(safe).join(', '));
      if (out.decisions.length || out.projections.length) {
        lines.push('  - Review: ' + [...out.decisions, ...out.projections].map(safe).join(', '));
      }
    }
    if (ref.catalogueEntries?.length) lines.push('  - Catalogue: ' + ref.catalogueEntries.map(safe).join(', '));
  }
  lines.push('', '</details>', '');
}

function describe(change) {
  if (change.table) {
    const id = [change.table, change.code, change.reason || change.type].filter(Boolean).join(' / ');
    const keys = change.fields?.map(t => t.path.join('.')).join(', ');
    return safe(id + (keys ? ' — ' + keys : ''));
  }
  const path = change.path.map(safe).join(' / ');
  const more = change.differences ? ' (' + change.differences.length + ' paragraph differences)' : '';
  const status = change.latest ? ' · archive ' + safe(change.latest.revision) +
    ' · printed expiry ' + safe(change.latest.expires) : '';
  const successor = change.replacement ? ' · ' + safe(change.replacement) : '';
  const section = change.section ? ' — section ' + safe(change.section) : '';
  return path + section + ' — ' + sample(change.before) + ' → ' + sample(change.after) + more + status + successor;
}

export function markdown(report) {
  const lines = [
    '# Source review · ' + report.date, '',
    'Daily slot 06:00 Asia/Shanghai. Observed ' + report.started + '.',
    'Atlas SHA-256 ' + report.edition.snapshot + '.',
    'Open reviews: ' + report.pending.length + '. Incomplete checks: ' + report.errors.length +
      '. Missed days: ' + report.missedDays + '. Exit code: ' + report.exitCode + '.', '',
    'No ratings were changed. A cited change requires a reviewer to verify the scope. ' +
      'Related entries are candidates for review. A first observation establishes no historical continuity.', '',
    '| Source | Complete groups | References | IANA rows | Files | Errata | Image pages |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const [type, row] of Object.entries(report.sources)) {
    lines.push('| ' + [type.toUpperCase(), row.complete + '/' + row.groups, row.evidence, row.registryRows,
      row.files, row.errata, row.scannedPages].join(' | ') + ' |');
  }
  if (report.plan) {
    if (report.expandedFrom) {
      lines.push('', 'Manual coverage expansion from run ' + report.expandedFrom.run +
        '. Prior notices and the original missed-day count are retained.');
    }
    lines.push('', '## Additional coverage', '',
      'Periodic groups not due today: ' + (report.sources.periodic?.notDue ?? 0) +
      '. A carried fingerprint is not a fresh check. See alerts.json for last and next dates.',
      'Byte differences and metadata validators are review signals. Neither verifies a cited passage.', '',
      'Discovery covers selected RFC and active draft index records and links on watched NIST pages. ' +
      'Initial candidates establish a baseline. Disappearance from an index does not establish withdrawal.', '');
    for (const [id, candidates] of Object.entries(report.discovery)) {
      lines.push('- ' + safe(id) + ': ' + (candidates ? Object.keys(candidates).length : 'incomplete'));
    }
  }
  if (report.pending.length) {
    lines.push('', '## Review queue', '', '| Source | Change | Evidence records |', '| --- | --- | ---: |');
    for (const item of report.pending) {
      const labels = item.changes.slice(0, 2).map(describe);
      lines.push('| ' + safe(item.source) + ' | ' + labels.join('<br>') + ' | ' + item.affected.length + ' |');
    }
  }
  if (report.promotionBlocked) lines.push('', '**Block promotion until stale inputs have been reviewed.**');
  for (const error of report.errors) {
    lines.push('', '## Incomplete · ' + safe(error.source), '',
      'Days without a complete check: ' + error.days + '. Last complete: ' + (error.lastComplete ?? 'none') + '.', '');
    for (const item of error.warnings) lines.push('- ' + safe(item.message), '  ' + safe(item.url));
    lines.push('');
    details(lines, error.affected);
  }
  for (const notice of report.pending) {
    lines.push('', '## ' + safe(notice.source), '', notice.date + ' · ' + notice.id, '', safe(notice.url), '');
    for (const change of notice.changes.slice(0, 12)) lines.push('- ' + describe(change));
    if (notice.changes.length > 12) lines.push('- Additional fields are recorded in alerts.json.');
    lines.push('');
    details(lines, notice.affected);
  }
  lines.push('', 'See alerts.json for the complete field paths, source locators, mappings and review receipts.', '');
  return lines.join('\n');
}
