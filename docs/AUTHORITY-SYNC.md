# Tracking changes to primary sources

A publisher can change one row, term, cross-reference or qualification without issuing a new document. A change can affect a single use of an algorithm. The review unit is the smallest official passage or field that supports a fact.

## What is available now

[The local comparison tool](../scripts/authority-diff.mjs) reads saved IANA XML and a validated public Atlas snapshot. It resolves cited tables and rows, compares nested fields, and traces changes back to evidence, facts, identifiers, bindings, decisions, projections and optional catalogue navigation. It can also trace any existing Atlas evidence ID without an XML input. It does not fetch, schedule, edit, rate, approve or publish. The other source adapters and service targets below are a proposed operating model.

Use a trusted snapshot and its matching catalogue. The first command writes a candidate baseline for one registry. The second reads it and a subsequent official XML capture. The third traces a publication beyond the registry adapter.

```sh
node scripts/authority-diff.mjs --snapshot public.json \
  --capture tls-parameters.xml --output tls-baseline.json

node scripts/authority-diff.mjs --snapshot public.json --catalog banking-catalog.json \
  --before tls-baseline.json --after tls-latest.xml --output tls-diff.json

node scripts/authority-diff.mjs --snapshot public.json --catalog banking-catalog.json \
  --source fips204-signature-parameter-sets --output fips-impact.json
```

- The output path must be new. Omit it to print JSON. A saved baseline preserves codes, paths and field digests for cited rows, and whole-row digests for adjacent rows. It records the raw file hash and Atlas data revision. If retention permits, supply the earlier XML to `--before` to see field values. Compare before deleting transient inputs.
- `--capture` records an observation. Before promotion, replay it against the same XML to catch date conflicts, compare against the previous accepted input, and review the current row meanings. On a change of Atlas revision, review the previous pair under the old revision and establish a new baseline under the new one. Archive the approved receipt in a separately protected store. An embedded checksum can detect accidental edits and does not authenticate the publisher.
- Exit 0 covers a successful observation, impact query or comparison with no changes to cited units. Inspect `status`. A `discovery` result identifies other changed records in watched tables. `watched-rows-unchanged` says nothing about untracked tables. Exit 2 means a cited record, table or date needs review. Exit 1 means the input or operation failed. A failed check cannot advance the accepted baseline.
- Where an older locator relies on a table and prose, the adapter resolves keys from typed identifiers in that table. Ambiguity widens the review. A changed table note can affect every row. A dependency is an invitation to verify, never an instruction to copy a grade. A website entry can be a parent, library mapping or reference to an assessment held elsewhere.
- The optional catalogue is a trusted local reviewed input for navigation. Its snapshot digest must match the supplied Atlas bytes. The [website publication check](BANKING-CATALOG.md#automatic-website-disclosure) separately pins both byte digests before publication.

## Proposed collection and response targets

These are engineering targets from the time a publisher makes a change observable. No scheduler or alert channel has been enabled. Publisher notification and a periodic reconciliation complement one another.

| Authority and input | Unit and change signal | Target |
|---|---|---|
| [IANA](https://www.iana.org/protocols) | Registry, subtable, exact code, name, usage, implementation requirement, reference type and section, row dates and notes. Track addition, reassignment, withdrawal and draft-to-RFC references. | Check every 6 hours. Reconcile the full table daily. |
| [IETF Datatracker](https://datatracker.ietf.org/api/) and [RFC Editor](https://www.rfc-editor.org/series/rfc-errata/) | Draft series and revision, section, normative requirements and exceptions, publication, updates, obsoletions and erratum ID, status and affected text. Keep reported, verified, rejected and held-for-update states distinct. | Check every 6 hours and on publication events. Reconcile documents and errata independently. |
| [NIST publications](https://csrc.nist.gov/publications) | Landing page, edition, referenced PDF, linked errata and annexes. Compare clause, table, row, column, unit, operator, footnote and effective date. A potential correction is distinct from an adopted amendment. | Check metadata and linked-file digests daily, with a 6-hour check for sources underpinning positive website ratings. |
| Vendor documentation, libraries and APIs | Product, version or commit, provider, parameter, default, constant, operation, release notes and retirement. Version-pinned references stay reproducible. A newer release opens a separate comparison. | Check version and advisory feeds daily. Reconcile supported release lines weekly. |
| Research, paid and licensed standards | Publisher notice, bibliographic version, correction, retraction, accessible clause and the exact licensed edition. Access failure stays visible internally. | Check accessible notices daily and reconcile access with the content owner monthly. |

## Observation and review contract

1. **Locate.** Build the watch inventory from Atlas evidence and catalogue-only references. Keep a queue for sources without a machine-readable locator. Use document ID and edition, a stable logical anchor and the clause, row, column or symbol. Preserve capitalization, code spelling and namespaces. Store corrections and supersession edges separately. A page or line number can help a reviewer find an anchor.
2. **Collect.** Fetch allowed HTTPS hosts with a bounded response size, request deadline and per-host concurrency. Verify redirects. Preserve final URL, status, validators, capture time, raw SHA-256 and adapter version. Use conditional requests only against a verified local copy. A 304 confirms transport state for that copy. It does not set a publication date, prove no linked file changed or count as a content review. Perform periodic unconditional reconciliation.
3. **Extract.** Keep typed before and after values where licensed. Otherwise store path and value digests. Preserve normative verbs, negation, limits, exceptions, signs, units and notes. For PDFs, match headings and table headers across page moves. Require visual inspection when updated tables, footnotes, OCR or a changed layout make alignment uncertain. A parse that loses the target or returns a login page cannot be accepted.
4. **Trace.** Join a changed unit to its evidence ID and candidate facts. Follow `evidence_usage`, binding facts, projections, scope parameters, protocol roles, identifiers, curve references and library mappings. Identify catalogue-only content separately. Keep old and new locators, effective dates, the precise diff and the reason each dependent is included. If the mapping is ambiguous, queue the wider source and flag the ambiguity.
5. **Triage.** Record a root timestamp or pure reformat as observation metadata. Route new uncited rows to discovery. Recheck field changes against the same entity, operation, property and threat. Prioritize withdrawals, contradictory requirements, status changes and changes to assumptions behind positive claims. Notify the review owner within one hour of detection. Target initial disposition within one workday for those cases and three for other cited changes.
6. **Review and release.** Freeze the affected claim in the next build on material uncertainty. If the public statement is unsupported, issue a scoped correction or temporarily remove the claim through the normal release route. Do not turn a missing fetch into a different rating. Review the source and decision separately under the [source policy](../SOURCE_POLICY.md). Keep `reviewed_at` for the actual review, preserve the source's own date precision, and require a second reviewer for substantive changes. Compare [the complete releases](DATA_CONTRACT.md#release-comparison), including matching, missing and excluded observations. Rebuild the canonical database, public snapshot, catalogue, Pages and website projection from the same revision. Check the release digests, live entity links and offline model before promoting the new baseline. Roll back the data, view and receipts together.

## Reliability and stop conditions

- Key a work item by authority, unit, old and new field hashes and extractor version. Coalesce duplicate alerts, retain reversals and prevent an older concurrent response from replacing a newer observation. An updated whole-document date does not rewrite every row date.
- Retain the last accepted observation separately from the latest attempted and successful fetches. Retry transient failures with backoff and jitter, honoring publisher rate limits. After two missed intervals, raise a freshness alert. After four, block promotion of dependent new claims pending review. Escalate duplicate keys, lost anchors, wrong document versions, parser drift and unexpected empty extracts immediately.
- Summarize last successful observation, maximum age, extraction failures, outstanding critical changes and time to reviewed publication by authority. Audit recovery by replaying a saved pair, a field-only amendment, removal of a cited unit, a new unrelated row, stale data and a failed fetch. The [offline tests](../tests/query-contract/authority-diff.test.mjs) cover the comparison boundary. Collection, alerts and production approval still require operational acceptance.
- Keep licensed bodies in the permitted internal location only. Retain source URLs, provenance, dates, hashes and minimal audit evidence. Confirm no active reader before removing reproducible temporary copies.
