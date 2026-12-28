# Tracking changes to primary sources

Run one local check for IANA, the IETF, the RFC Editor and NIST. Derive the watch list from the validated Atlas and matching catalogue each time. A change creates a review entry. Only a human review through the usual database process can change a rating.

## One daily check

Use the repository Node 24 environment, installed project dependencies and a Python 3 interpreter with [pdfplumber](https://github.com/jsvine/pdfplumber) available in isolated mode. The live check was exercised with pdfplumber 0.11.9. Set `ATLAS_PYTHON` to the absolute interpreter path if this is not the default `python3` (`python` on Windows can also be selected explicitly). No Python package is installed by the command.

```sh
npm run check:authorities
```

- Invoke the command from the repository root **once a day at 06:00 Asia/Shanghai**, equivalent to 22:00 UTC on the previous date. The command does not install a timer. No scheduler, external notification channel or publication workflow is enabled.
- The first invocation at or after 06:00 takes the day's slot. An earlier invocation performs no collection. An exclusive lock prevents overlap. Subsequent invocations on the same date return the saved result, including incomplete checks, without network access. The slot belongs to the start date. A missed interval is reported on the next run. An independent scheduler would have to detect a completely missing process.
- Use a durable local directory via `--state` when integrating with an existing runner. Keep the same state path, interpreter, working directory and repository version for the entire observation series. The default `dist/authority-monitor` is ignored by Git. Preserve it before cleaning build output. No credentials or delivery services are required.
- The default command builds the local Atlas in memory and checks the digest of its matching `banking-catalog.json`. Local evidence can differ from the publicly deployed edition. Supply both `--snapshot` and `--catalog` for a saved public pair, with a dedicated state directory. The optional five-file `--iana-baselines` input seeds a first comparison against an earlier observation of that **same** revision. Use it only when initializing the directory.

```sh
npm run check:authorities -- --snapshot public.json --catalog banking-catalog.json \
  --state dist/authority-public --iana-baselines baselines
```

## Local results and review

| Output under the selected directory | Contents |
|---|---|
| `report.md` | Human-readable queue, missed checks, incomplete documents, locators and affected entries |
| `alerts.json` | Field paths, fingerprints, current and pending changes, cited facts, parameters, typed scopes, decisions, projections, library mappings, catalogue-only references and local receipts |
| `observations.json.gz` | Checksummed observation state with the last successful fingerprints per source and unresolved history. This is required for the next run. |
| `check.lock` | Present during a check. Before handling a stale lock, verify the recorded process has exited and the directory is not shared with a live run. |

| Exit | Meaning |
|---|---|
| 0 | No open review or collection error. Inspect `action` to distinguish a new observation from a skipped slot. |
| 1 | At least one input is incomplete, two or more daily slots were missed, or the command failed. Read the error stream for fatal errors. Other successful sources and any open changes remain visible. |
| 2 | Collection completed and at least one change remains open for review. |

The initial observation provides no assertion of past stability. It can already flag a cited draft behind the current revision, a missing series, formal publication, registration-date conflicts, or errata dated after an evidence review. All statuses from the authority are distinct from Atlas decisions. A newly reported correction is not an accepted correction.

Inspect the cited passage and the affected operation, property, threat and parameters. Document-wide dependencies remain visible even when one section matches exactly. A reference can be historical or describe a specific older edition. A reviewer may acknowledge a notice only after a complete source check. Record one local receipt per notice, using the same directory and inputs. For example, after verifying an editorial change:

```sh
npm run check:authorities -- --ack "$ALERT_ID" --reviewer "$REVIEWER" \
  --note "Checked the amended field and related cases. No change to the cited requirement."
```

An acknowledgement archives the alert and note in local state. The collector never writes a source, a review date or a decision to the Atlas. The state directory is private local evidence, not a signature or an authenticated approval system. Keep the last reviewed digest separate from the latest observation. Pending changes and reversals survive subsequent checks until explicitly reviewed. Never acknowledge unresolved material just to clear an exit code.

## Observation scope

| Publisher | Tracked units |
|---|---|
| [IANA](https://www.iana.org/protocols) | Registry, subtable, code, nested attributes, reference types and sections, dates, notes and discoveries. Only cited keys in the watched tables have field-level baselines. |
| [IETF](https://www.ietf.org/id/1id-index.txt) | Cited and current draft revisions, archive text by section and paragraph, printed expiry, conversion to a published RFC. Compare the [full IETF index](https://www.ietf.org/ietf-ftp/internet-drafts/all_id2.txt) with the active list and the RFC index. Track expiry, withdrawal, replacement, the successor's revision and the IESG stage. Missing, conflicting or stale data keeps the check incomplete. Datatracker links are for human review. |
| [RFC Editor](https://www.rfc-editor.org/rfc-index.xml) | Indexed publication status, replacement and update relations, published text, and [errata](https://www.rfc-editor.org/series/rfc-errata/) by ID, section, status, type, dates and corrected fields. A date alone is not proof that an edit changes an assessment. |
| [NIST](https://csrc.nist.gov/publications) | Publication identity, planning notes, dates, links, cited files, primary PDFs and linked correction files. Compare page lines, detected ruled-table cells and workbook addresses, including formulas and cached values. Scanned pages have separate visual fingerprints. |

The HTML comparison excludes the publisher's social sharing controls and the random fragment on email-protection links. It retains the endpoint, its text, other link fragments and the surrounding notice. A stable landing page cannot suppress an attachment fetch. Each daily pass retrieves all targeted files. Unchanged binary inputs can reuse parsed fields from the same adapter version. A revised PDF may move a passage or change a graphic. Review scan-only pages, table alignment and footnotes visually before relying on a detected change. No OCR, automatic interpretation of standards or classification of mathematical results is performed. A landing page can reference multiple editions. The per-document receipt preserves the exact URLs. Vendor and research feeds are outside this check.

HTTPS redirects stay within the supported authority domains. Connections, retries, file sizes, parser time and output are bounded. Only hashes, structure, public metadata and review dependencies are retained by the collector. It does not archive publisher bodies, execute spreadsheet formulas or contact a notification recipient.

## Failure recovery and release

- Keep the last complete observation on failure. A partial draft observation is kept separately. Compare it without manufacturing a status or clearing known history. Checksum, edition or adapter mismatches require investigation. Never silently reset a damaged state directory.
- A failed observation stays visible even if the other feeds succeeded. Two missed intervals raise a stale flag. Four set `promotionBlocked` in the report. These are review signals. No release process is changed. Review the failure and preserve the old edition until the affected claim has been checked.
- State is committed before the two reports. A repeat call rebuilds the reports from the committed state. A process crash before commit needs inspection of the lock and previous observation. Back up the directory after review. A digest detects accidental corruption and cannot authenticate a publisher.
- On an edition transition, reconcile the old evidence first, archive the previous state and establish a separate baseline for the new pair. Keep the original effective dates and the publication's date precision. Follow the [source policy](../SOURCE_POLICY.md), including a second reviewer for substantive changes, and compare [complete releases](DATA_CONTRACT.md#release-comparison). The [website publication check](BANKING-CATALOG.md#automatic-website-disclosure) pins both public files. A working-tree result never changes the public website on its own.

## Offline inspection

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

## Verification

```sh
node --test "tests/query-contract/authority-*.test.mjs"
python3 -I -B tests/authority/test_nist.py
npm run check:all
```

The [monitor tests](../tests/query-contract/authority-monitor.test.mjs) and [document tests](../tests/query-contract/authority-documents.test.mjs) exercise the time boundary, locking, review receipts, recoveries, routing, publication and errata changes without network access. The [NIST parser tests](../tests/authority/test_nist.py) use synthetic workbooks and markup. Run them with the Python interpreter configured for live checks.
