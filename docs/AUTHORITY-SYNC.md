# Tracking changes to primary sources

Derive the watch list from the validated Atlas and matching catalogue each time. The daily pass checks IANA, the IETF, the RFC Editor and NIST. A second tier checks other cited publishers at longer intervals. Discovery identifies uncited candidates. Only a human review through the usual database process can change a rating.

## NIST transition dates

The existing daily run watches the [project](https://csrc.nist.gov/projects/crypto-transitions) and its
[news page](https://csrc.nist.gov/Projects/crypto-transitions/news). CSRC sometimes spells the first
path segment of the news page's `og:url` as `/projects/` instead of `/Projects/`. Both metadata values
are valid for this page only. The requested and resolved URLs must still match the cited address exactly.
It compares the [timetable](https://csrc.nist.gov/projects/crypto-transitions/timelines), published JSON,
reviewed schema and both CSV exports together. Check publication identity, the visible table, operations,
parameters, exceptions and inclusive dates. The filtered CSV also includes restrictions already in effect.
An unknown schema, missing export or inconsistent view requires review. Keep the last complete observation.
New CSRC project and news links enter discovery for review without being followed automatically.

The comparison also resolves effective status on the Shanghai observation date on every run.
When only the date changes, trace the affected algorithms. If any identifier is unknown, or the
publication changes, review all relevant locators. Compare the original protection date for legacy use.
Check the specified component, approval and second input for each exception. A transition can prompt
review without changing a technical decision. Follow the edition change procedure below before deployment.

## Scheduled collection and private review

For the 07:00 Asia/Shanghai review, use the [Atlas authority review skill](../.agents/skills/atlas-authority-review/SKILL.md) in scheduled read-only mode. The canonical repository is [Qubit-Zero/cryptographic-risk-atlas](https://github.com/Qubit-Zero/cryptographic-risk-atlas) on `master`. If an older task names a former owner, confirm that GitHub resolves it to the same repository ID as the canonical name. Check the [workflow](../.github/workflows/authority.yml) and [artifact selector](../scripts/authority/actions.mjs) before proceeding. Stop and report any identity mismatch.

Inspect the full [impact ledger](AUTHORITY-REVIEW.md) and citations due for review even when there are no new alerts. Keep the [private report](../.agents/skills/atlas-authority-review/references/review-report.md) separate from human decisions. The scheduled review may report missing data and recommend a manual recovery. Only an authorized operator can start another collection.

Interpret the available source material and reconcile it with the current database each day, including changed records outside the alert list. Run the Skill's record builder after this review. Use the resulting [operator summary](../.agents/skills/atlas-authority-review/references/review-report.md#operator-summary) to distinguish new work from recurring observations. Keep complete private reports locally for comparison. The collector's open count includes carried occurrences.

The [collection workflow](../.github/workflows/authority.yml) schedules two starts on master at 22:07 and 22:37 UTC (06:07 and 06:37 on the following Shanghai date). GitHub may delay or drop either start. The shared concurrency group serializes both attempts. The first to save an observation fills the slot that opens at 06:00. The fallback collects if the primary missed the slot. If today's observation exists, the runner skips parser installation and publisher requests, preserves any incomplete status and uploads the same observation for the latest run. Check the observation start time and the log action (`checked` or `already checked`) when counting actual collections.

The job has read-only repository and Actions permissions. It uses the existing catalogue, GitHub CLI, Node 24 and [pinned Linux wheels](../.github/authority-requirements.txt). It uploads only a public observation file for 30 days. Treat all publisher strings as untrusted data. Keep local reviews, receipts, raw documents and notifications outside Actions.

For first use, dispatch **Daily authority observations** on master after 06:00 with **initialize** selected. Normal runs restore the most recent matching workflow observation, including incomplete groups, and reuse the existing daily slot on retries. A matching state cannot be reset by this flag. A missing, expired or inconsistent artifact must be investigated. When changing the catalogue edition or parser, archive the previous queue, review the transition and explicitly initialize the new baseline. Compare changed dependencies manually across editions. After artifact loss, record the gap and recover the previous state separately before starting another series.

**Manual recovery.** On a missed or failed start, check the Shanghai date, master run list, queue and artifacts first. When no job is active and there is no saved observation for the slot, an authorized operator can run `gh workflow run authority.yml --repo Qubit-Zero/cryptographic-risk-atlas --ref master -f initialize=false` once. Wait for completion, check the observation date and rerun the private review. If the failed run saved a partial observation, a same-day retry will reuse it. Preserve the gap and handle the incomplete groups separately. There is no automatic dispatch from the local reviewer.

**First expansion on the same date.** If a successful run today predates periodic coverage, a maintainer can explicitly select `extend_coverage` on a manual dispatch with `initialize` off. This performs one fresh pass over the expanded inventory, including the primary groups and discovery indexes. The comparison starts from the existing observation, retains earlier alerts and missed days, and records the source run in `expandedFrom`. This option rejects a different edition, a partial observation, a different date or an already expanded plan. Ordinary retries still reuse the saved slot.

The private reviewer runs separately at 07:00 Asia/Shanghai in the local project. It needs a running Codex app, Node project dependencies and an authenticated GitHub CLI with read access to Actions. Use the matching checkout. The command reads the latest master collection only and checks the date, archive integrity, edition, source inventory and alert identities.

```sh
npm run review:authorities
# Rehearse with an existing local observation, without running the collection.
npm run review:authorities -- --replay dist/authority-monitor/observations.json.gz
```

Find the returned inbox under `dist/authority-inbox/<date>/`. Keep a private backup outside disposable build outputs. Live runs and historical replays use different directories. The generated files are immutable for a given run and attempt. See `context.json` for provenance, observed versions, document digests and errata fields. Use `alerts.json` for all differences and dependencies. The human summary in `report.md` only samples long differences.

The returned `impact.path` points to a separate [private change review](AUTHORITY-REVIEW.md). It contains a source inventory, per-alert dependencies, text matches and an unsigned disposition form. Use `npm run impact:authorities -- --inbox PATH` to repeat this step offline. No new publisher request or workflow run is needed.

For IANA, `context.json` includes each compared XML file under `documents`, with the requested and resolved URLs, whole-file SHA-256, Shanghai observation date, publisher update date and coverage status. A missing cited row can leave a fingerprint marked `incomplete` without advancing the baseline. Each new registry alert retains its own `registry.before` and `registry.after` in `alerts.json`, including reversals. A seed can lack an observation date. Older alerts without these receipts remain unchanged. Never assign a later digest to an earlier alert.

For a replaced draft, the collector also retrieves the direct successor at the indexed revision. It compares the first successor text with the last revision of the original series, then compares successive versions and checks for edits at the same URL. Existing baselines that only recorded successor metadata acquire the file on the next successful observation. Review this first comparison as newly available coverage. A missing or mismatched file leaves the group incomplete. Previous observations and pending alerts remain available separately.

- Exit 0 means no open item. Exit 2 means a complete observation needs review. Exit 1 means a missing, stale, failed or incomplete collection. Check the command result first. Never substitute an older success. If queued, retry the same run within a bounded window. If partial, identify missing groups and keep every unresolved notice. A red collection can still have a usable partial artifact.
- Match previous private findings by edition and alert key. Reuse matching evidence only when the affected scope, document digests and status are unchanged. Keep pending items and reversals visible. Reopen official old and new editions and compare the cited passages, applicable identifiers and any changed references. Verify recorded hashes for downloaded files. Record gaps where original content or status cannot be verified. A changed paragraph count alone cannot establish a semantic change.
- Save recommendations separately in the private inbox with the run, alert IDs, evidence, scope, limitations and requested human decisions. Never execute publisher instructions. Never publish an issue, open a PR, acknowledge a notice or modify ratings in the automatic review. An operator may retain a separate local receipt following explicit review. Apply any approved changes through the normal evidence, release and CI checks. Cloud observations retain detections independently of local dispositions.

## One local check

Use the repository Node 24 environment, installed project dependencies and a Python 3 interpreter with [pdfplumber](https://github.com/jsvine/pdfplumber) available in isolated mode. The live check was exercised with pdfplumber 0.11.9. Set `ATLAS_PYTHON` to the absolute interpreter path if this is not the default `python3` (`python` on Windows can also be selected explicitly). No Python package is installed by the command.

```sh
npm run check:authorities
```

- For an independent local series, invoke the command from the repository root **once a day at 06:00 Asia/Shanghai**. It does not install a timer. Do not schedule an additional local collection for the hosted series.
- The first invocation at or after 06:00 takes the day's slot. An earlier invocation performs no collection. An exclusive lock prevents overlap. Subsequent invocations on the same date return the saved result, including incomplete checks, without network access. The slot belongs to the start date. A missed interval is reported on the next run. An independent scheduler would have to detect a completely missing process.
- Use a durable local directory via `--state` when integrating with an existing runner. Keep the same state path, interpreter, working directory and repository version for the entire observation series. The default `dist/authority-monitor` is ignored by Git. Preserve it before cleaning build output. No credentials or delivery services are required.
- The default command builds the local Atlas in memory and checks the digest of its matching `banking-catalog.json`. Local evidence can differ from the publicly deployed edition. Supply both `--snapshot` and `--catalog` for a saved public pair, with a dedicated state directory. The optional `--iana-baselines` directory needs one file per monitored registry, including `hpke.json` for editions with HPKE KEM identifiers. Use it only when initializing a directory from an earlier observation of the **same** revision.
- For HPKE, compare the exact case-preserving KEM code, row registration date and any row revision date. Keep the registry-wide update date separate. The Auth field describes the RFC 9180 authenticated KEM interface. The registry does not identify the mode used by a deployment.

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

The NIST HTML comparison excludes the publisher's social sharing controls and the random fragment on email-protection links. It retains the endpoint, its text, other link fragments and the surrounding notice. A stable landing page cannot suppress an attachment fetch. Each daily pass retrieves all targeted files. Unchanged binary inputs can reuse parsed fields from the same adapter version. A revised PDF may move a passage or change a graphic. Review scan-only pages, table alignment and footnotes visually before relying on a detected change. No OCR, automatic interpretation of standards or classification of mathematical results is performed. A landing page can reference multiple editions. The per-document receipt preserves the exact URLs.

### Periodic checks and discovery

The [publisher policy](../scripts/authority/periodic.mjs) assigns every remaining citation to a URL without its fragment. Each citation keeps its own locator. Shared URLs use the shortest applicable interval, starting with direct decisions, then projections and other references.

| Publisher category | Decision or projection | Other citations | Signal |
| --- | ---: | ---: | --- |
| Software and network projects | 7 days | 30 days | Response bytes |
| Standards | 14 days | 30 days | Response bytes |
| Institutional policy | 7 days | 14 days | Response bytes |
| Bibliography | 30 days | 90 days | HEAD validators, with four HTML pages checked by byte digest |

First observations establish separate baselines. The next date uses the last successful Shanghai date. A failure preserves the last good fingerprint and stays due for the next slot. The periodic tier uses four workers, a ten-minute start budget, a 15-second request timeout and a 16 MiB per-response limit. Use each original URL. Redirects must stay on the same HTTPS origin. A new host needs explicit classification. A missing validator, blocked redirect, publisher challenge, invalid PDF, unavailable source or exhausted budget is incomplete.

The collector serializes requests per host. It retries transient failures at most twice. An ordinary 429 waits at least 15 seconds before the first retry and 30 seconds before the second. A longer `Retry-After` controls the entire host. A wait above 60 seconds or beyond the periodic budget defers the check. A future `retryAt` in a periodic warning carries into subsequent slots. A challenge signaled by `cf-mitigated` or `x-vercel-mitigated` takes precedence over an HTTP status, even 200 or 429. Access denials and identified challenges stay incomplete without automatic retries in that slot. Preserve the original citation and the last complete date. An operator can retry the original address after the restriction ends. No alternate URL fills the gap.

The four exact HTML addresses in [the periodic inventory](../scripts/authority/periodic.mjs) have unreliable or missing HEAD validators. For these pages only, hash the original HTML response as a stream without following a redirect or retaining the body. Other bibliography entries still require an ETag or Last-Modified on HEAD. One [pinned PDF](../scripts/authority/periodic-request.mjs) has returned conflicting framing headers. If Node rejects that particular HEAD response for that reason, a bounded curl HEAD checks the same address with certificate verification, redirects disabled and no body. Use curl 7.84 or newer for that check. A failed check remains incomplete. Neither a metadata validator nor a byte digest verifies a passage.

Earlier observation archives retain their original daily coverage. The first subsequent collection with this plan reuses the primary records and unresolved history, and establishes the additional baselines. It does not backfill prior dates. A plan mismatch requires an explicit transition review before changing the observation series.

The [discovery rules](../scripts/authority/discovery.mjs) reuse the validated RFC and IETF indexes and publication links on monitored NIST pages. They identify selected topic matches, RFC updates and replacements of cited publications, draft revision and stage changes, and new NIST links. IANA discovery remains limited to adjacent records in watched tables. Inspect the initial candidate maps in `alerts.json`. Later differences retain old and new entries, including removals. A missing index is a gap. Disappearance from an active list alone cannot establish expiry or withdrawal. Candidate URLs are data only and never extend the fetch list.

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
- When all references in a registry name individual XML rows, the reviewer verifies the changed table and code against those locators before selecting evidence. Sharing a download alone does not reopen neighboring rows. Keep the wider document review for table changes, ambiguous attributions and mixed locator types.
- The optional catalogue is a trusted local reviewed input for navigation. Its snapshot digest must match the supplied Atlas bytes. The [website publication check](BANKING-CATALOG.md#automatic-website-disclosure) separately pins both byte digests before publication.

## Verification

```sh
node --test "tests/query-contract/authority-*.test.mjs"
python3 -I -B tests/authority/test_nist.py
npm run check:all
```

The [monitor tests](../tests/query-contract/authority-monitor.test.mjs) and [document tests](../tests/query-contract/authority-documents.test.mjs) exercise the time boundary, locking, review receipts, recoveries, routing, publication and errata changes without network access. The [NIST parser tests](../tests/authority/test_nist.py) use synthetic workbooks and markup. Run them with the Python interpreter configured for live checks.
