# Private review record

Keep the immutable packet, human forms and review drafts separate. Use private permissions, trusted paths and new files only. Keep the private inbox out of Git, public releases and website output. Preserve the original private evidence before any cleanup.

## Missing packet

If validation produced no usable inbox, use a fresh `dist/authority-inbox/<Shanghai-date>/missing-run-<time>/`. Save `review.md` and `review.json` with the check time, requested repository, branch, run or absence, attempted command, exit, reason, coverage unknown, next check and limitations. Never invent a run, edition, alert list or zero-change finding. Stop here.

## Verified packet

Use the returned `impact.path` and full `ledger` digest. Prepare a new English `findings.json` in a private working directory. For a hosted review select `live`. For any historical exercise select `replay`. Follow this shape and replace the illustrative entries.

```json
{
  "mode": "live",
  "ledger": "full digest returned by the command",
  "reviewer": "reviewer identity and whether the second pass was independent",
  "summary": "scope checked, new signals, previously reviewed items, gaps and changes proposed",
  "limits": "unverified versions, missing sources, checks still required and human decisions",
  "items": [
    {
      "id": "alert occurrence ID",
      "recommendation": "defer",
      "topic": "implementation-revision",
      "state": "edition-unconfirmed",
      "basis": "original URL, edition, precise locator and result of checking the passage",
      "scope": "affected IDs, exclusions, contrary evidence and prior review if eligible",
      "next": "evidence needed or proposed action for the human reviewer"
    }
  ],
  "manual": [],
  "other": []
}
```

- Include every `impact.json` item once in `items`. In `manual` use the same fields once for each `coverage.json` row with `manualReviewDue`, keyed by citation ID. Use empty arrays only for empty queues. If a check is incomplete, choose `defer` and explain exactly what is missing. Other recommendations are `retain`, `revise` and `monitor`. None approves a change.
- Preserve evidence links, versions and checked digests in the basis or a referenced private comparison. Put findings outside both queues in `other`, including problems introduced by database edits. Use the same fields, with `id` equal to `topic`. Link evidence in the report. Keep locally verified recoveries separate from hosted coverage.

## Identify substantive changes

Make a fresh determination before comparing conclusions. Inspect current database edits and unresolved questions even if the publisher, pending list or edition appears unchanged. Compare affected records and dependencies to the actual applicable passage. Do not infer a change from a new hash alone. Examine each earlier open topic even when it vanished from the queue. Include it in `other` if necessary. Explain the evidence for any closure.

- Give each live `revise`, `defer` and `monitor` finding a stable `topic` for the precise question and a `state` for its substantive outcome. Keep both fields when closing an earlier topic with `retain`. Use lowercase tokens up to 200 characters, starting with a letter or digit. Use hyphens between words. Several occurrences of the same issue share one topic and outcome. Keep different issues separate.
- Keep the same topic across new occurrence IDs, source editions and review dates. Change the state when the actual proposed correction, affected scope, official disposition or evidence needed for a decision changes. For example, a missing deployment version can become a confirmed edition. Do not encode report wording, fetch time, file formatting, unrelated version changes or retry counts. Preserve the evidence and scope in full in the descriptive fields.
- For a specific status in `context.json` use a `watch` array of keys under `documents`. For example, use `["rfc:9846","errata","9404","errata_status_code"]` with `state` set to `reported` if the actual value is Reported. The builder checks the lowercased status with whitespace replaced by hyphens. Recheck a mismatch. If the field is unavailable, keep the last known state explicitly unverified and report the gap. Never infer resolution from absence. A source returning online still needs passage review.
- An unchanged proposal remains open. A completed correction is quiet. A new error in a corrected record is a new proposal. Record new evidence on a deferred question or a change to a monitored disposition even when the final recommendation is to retain current data.

## Build the report

The [record builder](../scripts/review-record.mjs) binds the findings to the exact impact ledger, context, observation and coverage. Set `IMPACT` to the returned impact directory, `DRAFT` to the findings file and `OUT` to a **fresh** private staging folder outside the recognized report locations. Run from the repository root in a subshell. Inspect the exit before adopting any output.

```sh
(
  umask 077
  set -C
  node .agents/skills/atlas-authority-review/scripts/review-record.mjs "$IMPACT" "$DRAFT" > "$OUT/review.json"
)
```

A successful command checks structure and local file consistency. It cannot authenticate the publisher, the run or the reviewer. Inspect the actual passages and recommendations separately. The output keeps the observation's `exitCode`. It includes the origin, edition, document receipts and alert keys used by [prior-review matching](../../../../scripts/authority/history.mjs). Mismatches, duplicate or missing findings must be resolved against the original packet. Discard only your own failed draft output.

Write the companion `review.md`. Keep all observations, findings and reasoning in the private pair. Use the live run root for a new report when both names are free. Otherwise use a fresh child such as `review-20261231T051312156Z` (UTC timestamp including milliseconds). Install the Markdown first and JSON last without overwriting existing files. Preserve earlier human decisions. Keep exercises in a separate replay directory.

## Operator summary

The builder compares the current live findings with the latest local live pair by Shanghai date, run, attempt and review time. It checks the earlier record against its own packet, including partial packets and earlier editions. Only an exact same-ledger and same-finding upgrade can use a report from before structured topics. The comparison concerns reporting only. It never carries over approval, relaxes evidence checks or changes the collector. Replays have no live comparison.

1. Check `changes.history`. Use its path relative to the private inbox and digest to inspect the comparison. For `first` disclose the missing baseline. For `unavailable` report the history problem and inspect unresolved matters before claiming any stability. Treat a newly structured topic as first recorded, then verify whether it is an existing issue. Preserve the private inbox across cleanups.
2. Summarize the Shanghai date, run, version, coverage, gaps, report path and action counts. Detail only verified developments from `changes.attention`, newly due manual reviews in `changes.newlyDue` and new or worsening gaps in `changes.collection`. Group related items once. Verify the actual change against evidence before reporting. Correct a mistaken topic or state and rebuild if the comparison misses an actionable change.
3. Keep all repeated gaps visible in totals. Escalate affected sources when they reach the two-day stale or four-day blocked thresholds. A missing or invalid observation always needs an explicit warning. A partial observation remains partial. Separate source recovery from resolution of the underlying question.
4. For each actionable change give its basis, affected records, proposed update or next evidence and any decision needed. Count stable holds and previous proposals without repeating their detail. If there is no new action, say so briefly. Never imply all sources were checked or outstanding approvals were granted.
