# Reading original sources

Use the per-citation locator and method in `coverage.json` and the [observation scope](../../../../docs/AUTHORITY-SYNC.md#observation-scope). For each claim record the publisher, original URL, document ID, edition, effective status, locator and what the passage establishes. Separate publication, access, observation and formal review dates. Preserve the source's date precision.

| Source | Check before drawing a conclusion |
| --- | --- |
| IANA | Match registry, table, code point, row label, references and relevant notes. Compare the alert's own before and after receipts. A registry update date can differ from the row date. Registration alone cannot establish negotiation or use. |
| IETF drafts | Compare the cited and current revisions, printed expiry, stage and direct successor text. Check changed names and same-revision edits. A proposed revision cannot replace a registered or implemented profile without corresponding evidence. |
| RFC Editor | Check status, updates, obsoletions and the erratum ID and disposition. A reported correction remains a report until its status supports a stronger claim. |
| NIST | Identify the edition, page, section, table, worksheet or supplement. Compare monitored units and links even if the URL changed case or HTML varied. Distinguish a listing from approval for a particular use. |
| NIST transition timelines | Compare the project notice, HTML, schema, published JSON and both CSVs. Review status changes even when only the observation date changed. Match parameter, operation, original protection date, jurisdiction and exceptions. Check each active stance and historical wording separately. Keep general defaults distinct from mandates, and policy dates distinct from technical ratings. |
| Vendor, project or deployment | Pin the release or commit, symbol, configuration, role and evidence of actual use. Separate an available API, a default, a proposal, an activation and an observed transaction. |
| Policy or advisory | Compare actor, normative verb, action, applicability, exceptions and date. Keep general guidance separate from a narrower obligation. Trace the exact words across every affected record. |
| Publication, PDF or standards catalogue | Match title, version and cited page. A catalogue entry, header validator or abstract supports only the available metadata. A missing older file limits historical comparison. |
| Discovery | Check the original publication and relevance. Record a possible new reference separately from changes to an existing citation. |

## What changed

- `fields` compares monitored structure. `bytes` compares the fetched file. `metadata` compares validators. Count only successful observations at their recorded depth. Reopen the affected passage before inferring a change in meaning. Preserve raw digests even if normalized text agrees.
- Use only the cited original URLs. Follow the collector's allowed redirect and retry rules. Respect ordinary rate limits and `Retry-After`. Stop on access challenges, disallowed redirects or exhausted budgets. A challenge page can return HTTP 200. Check media type, document identity and content before counting it.
- Record a separate direct verification with timestamp, URL, digest, method and result. Keep the hosted counts intact. Never fill an earlier missing file with a later download. During replay rely only on archived evidence.
- A first observation supplies a baseline. A changed hash supplies a reason to inspect. Only an applicable source passage supports a correction. If only one version is available, distinguish present wording from when it changed.
