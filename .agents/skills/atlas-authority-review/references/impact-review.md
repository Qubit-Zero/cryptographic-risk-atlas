# Impact analysis and second review

Use the [impact ledger guide](../../../../docs/AUTHORITY-REVIEW.md) and the [source policy](../../../../SOURCE_POLICY.md). Review citation relevance, record identity and public behavior. Keep this work within evidence review and defensive database maintenance.

## Trace each occurrence

1. Match the run, edition, alert ID, key, source and occurrence date. Compare `original` and `current` separately. Use a prior analysis only when the ledger marks it reusable and the documents, scope, status and relevant conditions still agree. Inspect `historyGaps`. An empty list only describes prior record processing. Check `original.before`, `original.after` and the presence of actual historical text for each alert. Metadata alone cannot settle a wording change. A reversal is a new occurrence. Carry no approval across records.
2. Follow `direct`, `sources`, `coCitations`, `scopes` and `selected`. Reconcile every relevant fact, identifier, condition, binding, decision, projection, catalogue entry, parent and website reference. Include unresolved co-citations. A selected dependency is a review candidate.
3. Inspect `residue` and search for old and new terminology, spelling variants and paraphrases in the current data, tests, examples and site. Preserve correct historical descriptions. When needed, use the [offline terms option](../../../../docs/AUTHORITY-REVIEW.md#repeat-a-review-offline) and record the new ledger digest.
4. Review `manualReviewDue` rows independently of alerts. For each due ID verify the exact edition, locator and all uses. Keep separate outcomes for different locators in the same document. Record missing evidence. A new fetch cannot advance the formal review date.
5. During a baseline change, compare both inventories by source ID and group, document digest, status, outstanding occurrences and dependencies. Check the union of old and new records, including newly exposed, removed and unresolved sources. A newly empty queue is not proof that old findings were resolved.

## Second pass

Reopen the exact version or inspect the pinned original receipt during replay. Test the strongest contrary interpretation for the same object, use, property and conditions. Check exceptions and adjacent clauses. Ask separately whether the source supports the fact and whether any decision depends on it. State the narrowest supported correction and list unaffected cases.

Record the actual reviewer, date, sources, limitations and evidence needed to resolve disputes. Disclose same-agent rechecks. Preserve pending decisions for a person. Do not sign, acknowledge or change the database during automatic review.

## After approval

Apply only explicitly accepted changes through [crypto-evidence-review](../../crypto-evidence-review/SKILL.md). Preserve unresolved items. Check old and new callers, missing inputs and incompatible versions. Use the [release comparison](../../../../docs/DATA_CONTRACT.md#release-comparison), [approval procedure](../../../../releases/README.md) and [impact reconciliation](../../../../docs/AUTHORITY-REVIEW.md#verify-approved-work) with the exact baseline and actual candidate.

Verify all affected surfaces including exported data, catalogue, website and extracted distribution. Check the proposed version and actual published version separately when publication is authorized. Distinguish CI, deployment, observation completeness and review status. Never infer a successful collection from a green release build.
