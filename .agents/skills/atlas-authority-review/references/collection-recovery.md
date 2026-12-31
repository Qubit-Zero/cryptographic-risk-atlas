# Collection and recovery

Use the [observation workflow](../../../../.github/workflows/authority.yml), [trusted artifact selector](../../../../scripts/authority/actions.mjs) and [operations guide](../../../../docs/AUTHORITY-SYNC.md#scheduled-collection-and-private-review) for the current repository, schedule and retry rules. Check the repository owner against the checkout and workflow. Resolve disagreements before acting. Never change remotes or switch branches to fix a review.

## Daily review

Use Asia/Shanghai for the observation date. Inspect the master runs of `authority.yml` and the queue in the canonical repository. Verify the branch, event, commit, run ID, attempt, conclusion, artifact and actual observation start. Run `npm run review:authorities` on the matching trusted checkout with Node 24 and authenticated read access. Capture stdout, stderr and the exit code. Check the command's origin, edition, date and scope against the requested run. If a newer run arrived, reconcile the identities before continuing. Resolve `context.origin.sha` as a Git commit in the matching repository. This repository uses SHA-256 object IDs. Keep the commit, snapshot digest, observation digest and document digests in separate fields.

| Evidence | Decision |
| --- | --- |
| No run visible | Report missing **as of the check time**. A delayed run may still arrive. Never replace today's data with yesterday's success. |
| Queued or running | Recheck the same run within the caller's time limit. At the cutoff record its state and remaining uncertainty. |
| Exit 1 without a verified packet | Record missing, stale, incompatible, damaged or inaccessible evidence. Do not infer zero changes. |
| Exit 1 with a verified packet | Keep the failure visible. Review successful records, linked gaps, pending notices and feed or history errors. |
| Exit 2 | A complete observation has open notices. Inspect every occurrence. |
| Exit 0 | Check scope, first observations, manual review dates and missed days before reporting what was unchanged. |

A workflow conclusion and a private review exit code answer different questions. Check `checked` versus `already checked`, the collection timestamp and the observation digest. Reused attempts count once. Distinguish a stale feed, a day without a run and a source that was not due. Report `stale` and `promotionBlocked` as recorded.

## Choosing the ledger

Use the exact `impact.path` and full `impact.ledger` returned by the review command. A separate impact invocation returns `path` and `ledger` at the top level. The same packet can have multiple ledgers when search terms, repository text or prior records change. Never choose by modification time or directory order.

For read-only inspection without the original command result, verify the full SHA-256 of `impact.json` against a saved invocation or report. Check the packet hashes in `materials`, the hash of `coverage.json`, origin and edition. The directory suffix alone identifies only a prefix. Without a unique verified match, report the uncertainty and any scope differences. If offline regeneration is allowed, record the newly computed scope separately.

## Manual recovery only

After an operator requests a run, recheck the Shanghai slot, queue, saved artifacts and last trusted state. Wait for active work. If eligible and unsaved, follow the [manual recovery command](../../../../docs/AUTHORITY-SYNC.md#scheduled-collection-and-private-review) **once**. Follow it to completion and verify the resulting date, commit, artifact and private packet. A saved partial slot will be reused. Address its gaps individually. Never add a timer.

For an edition or parser change, archive the previous queue and fingerprints, compare dependencies and verify the new snapshot, catalogue and plan first. Explicit initialization is reserved for an authorized first or reviewed new baseline. Stop on unexplained artifact loss or mismatch. The documented primary-only expansion is a separate, exceptional action.

## Offline replay

Use only trusted local inputs. Record the historical run, attempt and edition. Keep original files intact.

- For a matching archive use `npm run review:authorities -- --replay "$ARCHIVE"`. Use its returned replay inbox and impact directory.
- For a saved packet use `npm run impact:authorities -- --inbox "$INBOX"`. For a previous edition add `--snapshot "$OLD_PUBLIC" --catalog "$OLD_CATALOG"` with both original byte hashes verified. This can add a new immutable impact directory to the packet. Never pass a historical archive to the live collector.
- Verify the source exit separately. An expected partial exit still needs a usable result. If the frozen pair, plan or receipt does not match, report the gap. Replaying an old edition against today's repository may find different text matches. Label the scan version.
- Mark private output as replay, even when the saved packet has a hosted origin. Never put a replay result in a live run's top-level `review.json`. Separate evidence available at that time from later corrections.
