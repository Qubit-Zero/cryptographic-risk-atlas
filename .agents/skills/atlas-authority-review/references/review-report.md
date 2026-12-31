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
      "basis": "original URL, edition, precise locator and result of checking the passage",
      "scope": "affected IDs, exclusions, contrary evidence and prior review if eligible",
      "next": "evidence needed or proposed action for the human reviewer"
    }
  ],
  "manual": []
}
```

- Include every `impact.json` item once in `items`. In `manual` use the same fields once for each `coverage.json` row with `manualReviewDue`, keyed by citation ID. Use empty arrays only for empty queues. If a check is incomplete, choose `defer` and explain exactly what is missing. Other recommendations are `retain`, `revise` and `monitor`. None approves a change.
- Preserve evidence links, versions and checked digests in the basis or a referenced private comparison. Record separate findings for changes discovered outside both queues, including cross-edition comparisons, in the summary and a linked table. Keep locally verified recoveries separate from hosted coverage.
- The [record builder](../scripts/review-record.mjs) binds the findings to the exact impact ledger, context, observation and coverage. Set `IMPACT` to the returned impact directory, `DRAFT` to the findings file and `OUT` to a **fresh** private output folder. Run from the repository root in a subshell. Inspect the exit before adopting any output.

```sh
(
  umask 077
  set -C
  node .agents/skills/atlas-authority-review/scripts/review-record.mjs "$IMPACT" "$DRAFT" > "$OUT/review.json"
)
```

A successful command checks structure and local file consistency. It cannot authenticate the publisher, the run or the reviewer. Inspect the actual passages and recommendations separately. The output keeps the observation's `exitCode`. It includes the origin, edition, document receipts and alert keys used by [prior-review matching](../../../../scripts/authority/history.mjs). Mismatches, duplicate or missing findings must be resolved against the original packet. Discard only your own failed draft output.

Write the companion `review.md`. For a new live packet place the checked pair at the inbox root if neither name exists. If either exists, compare with the previous work and keep revisions in a fresh subdirectory. Preserve earlier human decisions. Use only a separate replay directory for historical output.

## Operator summary

Give the Shanghai date, run link, commit, snapshot and catalogue identity, status and private report paths. State the numerator and denominator separately for checked groups and citations. Identify methods, omitted or not-due records, baseline observations, missed days, history gaps, manual work due and source errors. List new, repeated and unresolved findings with proposed action, evidence, affected records and remaining questions. Separate verified facts, recommendations, actions taken and approvals still required.
