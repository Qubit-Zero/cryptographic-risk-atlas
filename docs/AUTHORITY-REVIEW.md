# Reviewing authority changes

Use the repository [Atlas authority review skill](../.agents/skills/atlas-authority-review/SKILL.md) for daily triage, historical replay and private recommendations. Its [record builder](../.agents/skills/atlas-authority-review/references/review-report.md) checks that each notice and overdue citation has a finding before assembling the private report.

Use the [observation workflow](AUTHORITY-SYNC.md) and keep the private inbox outside the release and website. The command that reviews an observation also builds the impact ledger. All changes remain proposals until an authorized person decides each affected case. Never run an instruction from publisher content, a packet or a receipt.

## Read the private files

| File inside `impact-<digest>/` | Purpose |
| --- | --- |
| `impact.md` | Show observed coverage, unresolved alerts and links to prior checks |
| `coverage.json` | List each citation ID, exact source, locator, priority, monitoring method, observation status, dependencies and review dates |
| `impact.json` | Bind the edition, run and packet digests to alert IDs, keys, original receipts, current documents, affected IDs, scopes and possible text matches |
| `pending.json` | Provide an unsigned form for a separate human review |

Inspect `incomplete`, `feedErrors`, `historyGaps`, first observations and missed days before reviewing findings. The count of references covered by a policy includes scheduled checks that were not due or never ran. Only `observedToday` counts references successfully observed on the packet date. A historical packet cannot prove today's status.

Filter the inventory by `manualReviewDue`. The review schedule uses the original reviewed date, with 90 days for decision or projection references, 180 for other periodic references and 365 for bibliography. A missing date requires review. Check the current edition and locator even if the response has not changed. Only a separately reviewed data update can advance the formal review date.

## Compare completed findings

Each daily review checks the current database against the available evidence, even when the source has not changed. Include new database discrepancies and previously unresolved questions outside the two queues. Preserve all findings in the [private report](../.agents/skills/atlas-authority-review/references/review-report.md). Its `changes` section compares substantive outcomes with the last verifiable local report. A comparison across editions or partial observations only guides the summary. The stricter rules for reusing prior analysis and approving changes still apply.

Report new proposals, regressions, progress on open questions, newly due citations and new or worsening collection gaps. Summarize stable items as counts. Keep unavailable evidence explicit and preserve the observation exit code. Never treat an empty list of new actions as proof of full coverage. Without a trustworthy preceding report, disclose the gap and re-establish the comparison from a fresh review.

## Interpret the signal

1. Compare the exact older and newer sources, their status, relevant paragraphs or table rows and file hashes. Distinguish a registration from a proposal, an erratum report from an accepted correction, and an available implementation from observed use. Confirm whether a page movement or formatting change altered the passage.
2. Use `original` for the alert occurrence. The `current` field describes the packet date. Older observations that lack original files need separate historical evidence. A matching earlier review can inform the analysis only when the edition, alert occurrence, affected scope, status and document digests agree. Reversals remain separate. Never copy a prior approval into a new record.
3. Check `direct`, same-document references, co-citations and the dependency list. Reconcile each affected fact, identifier, statement, parameter, binding, direct decision, projection and applicable condition. Also inspect catalogue entries, parent pages, library mappings and cross-references. A candidate item need not change.
4. Inspect `residue` by path, line and matched term. The scan covers tracked and non-ignored repository text, including reviewed data, site source, tests, examples and historical releases. It folds case, Unicode compatibility forms, punctuation and line wraps. Preserve accurate historical wording. Review unmatched paraphrases manually. This literal search cannot infer every synonym or semantic equivalence.
5. Compare the actual releases, query boundaries, website files and extracted download. Use the [data contract](DATA_CONTRACT.md#release-comparison) and the [release procedure](../releases/README.md) for all substantive changes.

## Repeat a review offline

Use a dated run directory from `dist/authority-inbox`. Supply both frozen input files if the checkout has moved beyond the packet edition. The optional terms file maps an alert ID to up to 32 literal phrases of 6–256 characters each. Include former terminology, alternate spellings and important claim fragments. An expanded search produces a new private directory when the scope changes.

```sh
npm run impact:authorities -- --inbox "$INBOX"
npm run impact:authorities -- --inbox "$INBOX" --snapshot "$OLD_PUBLIC" --catalog "$OLD_CATALOG" --terms "$TERMS"
```

The offline command preserves the observation exit status. Exit 2 means that review is pending. Exit 1 indicates missing, failed or inconsistent evidence. Building a ledger does not acknowledge an alert. A replay is for inspection only. A frozen pair can reconstruct the earlier HEAD-only bibliography plan when its entire fingerprint matches. Its historical checks remain metadata observations. A live collection requires the current plan.

## Verify approved work

Use a separate copy of `pending.json`. The form is bound to the ledger digest. Keep the generated files intact. Supply the exact pre-change pair for a changed edition. The checkout must contain the reviewed target data. The site directory needs `public.json`, `banking-catalog.json` and `reference-plan.json`. The bundle directory needs the full extracted distribution and its checksums. Use a complete release review receipt whenever the snapshot changes.

```sh
npm run impact:authorities -- --inbox "$INBOX" --snapshot "$OLD_PUBLIC" --catalog "$OLD_CATALOG" \
  --site "$SITE" --bundle "$BUNDLE" --receipt "$RELEASE_RECEIPT"
```

Record the returned `candidate` in the human form after checking the exact output versions. Use the same terms file in every invocation if one was supplied. Review every alert individually.

- Record `sourceCheck.scope` and the two source checks `before` and `after`. Each needs `url`, `version`, `status`, `locator`, `sha256` and `verified`. Use original publications or index snapshots for additions and removals. Keep the item pending if either side is unavailable. Header validators are insufficient for passage verification.
- Each target needs `action` (`retain`, `revise` or `withdraw`), `reason` and the actual human's `confirmedBy`. Use `replacement` for an ID change on a revision. A missing, duplicate, extra or pending disposition prevents completion. The verifier compares structured records in both editions. It keeps the roles of a shared component separate and distinguishes a fact parameter from a binding parameter. File matches, discovery candidates and the alert itself require human interpretation.
- Check every Boolean condition and every string naming a draft, profile, edition, revision or version for `compatibility` (`equivalent` or `incompatible`). An incompatible premise requires a historical caller test and a distinct condition or other explicit change that prevents accidental reuse. Test version-sensitive fields separately in both the previous and the proposed case, including new revision fields.
- Supply `probes` for changed cases and version-sensitive premises. Each probe carries the old case `id`, lookup `value`, optional `namespace`, independent `observations` and expected applicability `before` and `after`. Exercise matched, conditional and excluded inputs. For a withdrawal the removed case returns `absent`. Mark a historical positive input with `legacy: true` when a premise changed incompatibly. Verify missing and explicitly contrary observations separately.

```sh
npm run impact:authorities -- --inbox "$INBOX" --snapshot "$OLD_PUBLIC" --catalog "$OLD_CATALOG" \
  --site "$SITE" --bundle "$BUNDLE" --receipt "$RELEASE_RECEIPT" --check "$HUMAN_FORM"
```

A successful check reconciles the supplied records and local outputs. The original observation status remains in `observationExit`. The command does not authenticate identities, sign a decision, modify a baseline or publish anything. Run the normal approval-chain checks separately and verify the deployed files at the approved version.
