# Authority and catalogue review on 2026-12-31

Codex compared the original publications, checked the affected references and repeated the checks as the same reviewer. There was no independent specialist assessment. The [release comparison](../../releases/ssh-draft-profile.review.json) preserves the existing grades and the methodology. This review distinguishes the source notices from publication checks and collection availability.

## Nine notices

| Subject | Evidence and action |
| --- | --- |
| SSH method definitions | The [SSH registry](https://www.iana.org/assignments/ssh-parameters/ssh-parameters.xml) cites the new series for all three standalone methods. The rows date to 2025-02-18. The XML update is dated 2026-12-24. Correct the three definitions and their derived summaries. |
| Composite SSH signatures | The [two registrations](https://www.iana.org/assignments/ssh-parameters/ssh-parameters.xml) cite revision 00. The certificate and SSHFP material in [revision 04](https://www.ietf.org/archive/id/draft-ietf-sshm-composite-sigs-04.txt) has separate scope. Retain the registered names without extending the deployment claim. |
| TLS groups 512–514 | Keep the [registered references](https://www.iana.org/assignments/tls-parameters/tls-parameters.xml). Check the editorial differences in [revision 11](https://www.ietf.org/archive/id/draft-ietf-tls-mlkem-11.txt) separately from the publication and registry status. |
| BLS editions | [Ethereum consensus-specs v1.5.0](https://github.com/ethereum/consensus-specs/blob/v1.5.0/specs/phase0/beacon-chain.md#bls-signatures) names draft version 4. The [catalogue example](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-bls-signature-06) uses version 6. The indexed [Solana roadmap](https://solana.com/news/solana-is-going-post-quantum) names the BLS12-381 family without identifying an implemented draft revision. Defer any change pending original collection and implementation evidence. Revision 07 alone cannot establish a deployment version. |
| TLS signature assignments | Keep the [registry](https://www.iana.org/assignments/tls-parameters/tls-parameters.xml) reference to revision 01 for 0x0911–0x091C. The expiry of [revision 02](https://www.ietf.org/archive/id/draft-reddy-tls-slhdsa-02.txt) is a separate fact. No negotiated use follows from the entry. |
| TLS group 4590 | [Revision 04](https://www.ietf.org/archive/id/draft-yang-tls-hybrid-sm2-mlkem-04.txt) proposes DTLS changes. The [IANA entry](https://www.iana.org/assignments/tls-parameters/tls-parameters.xml) still cites revision 03, with DTLS-OK and Recommended both N. Keep the TLS scope. |
| RFC 9846 | [Erratum 9404](https://www.rfc-editor.org/errata/eid9404) remains Reported. The offered PSK list and a selected PSK are separate observations. Retain the published text and monitor the erratum. |
| SSH successor and callers | [Revision 01](https://www.ietf.org/archive/id/draft-harrison-mlkem-ssh-01.txt) of the earlier series and [revision 04](https://www.ietf.org/archive/id/draft-harrison-sshm-mlkem-04.txt) of the successor differ in method names and exchange descriptions. Keep the old citation for the three definition histories. Use the successor for the three current profiles. |
| NIST SP 800-140D | The [supplement](https://csrc.nist.gov/projects/cryptographic-module-validation-program/sp-800-140-series-supplemental-information/sp800-140d) still lists RFC 5869 in §6.2.7. The 147 monitored fields matched on recheck despite different response bytes. Retain the limited listing claim and the open decision. |

The three SSH identifiers are `mlkem512-sha256`, `mlkem768-sha256` and `mlkem1024-sha384`. Callers must establish the [specific revision and the profile confirmation](../DATA_CONTRACT.md) independently of the negotiated name. A caller supplying the earlier Boolean alone receives a conditional result. An explicitly different revision excludes the case. All three profiles remain drafts. The query checks cover complete, missing, incompatible and historical observations.

## Catalogue references

The [43 individual receipts](../../catalogs/banking-source-reviews.json) cover 36 original documents and 147 uses. The review retained 40 locators and clarified three. For [AWS PIN translation](https://docs.aws.amazon.com/payment-cryptography/latest/userguide/translate-pin-data.html), the example body and request fields establish the direction despite the inconsistent heading. The [PCI supplement](https://listings.pcisecuritystandards.org/documents/Implementing_ISO_Format_4_PIN_Blocks_Information_Supplement.pdf) uses a format table, an example and a closing note. The [Java SE 21 names](https://docs.oracle.com/en/java/javase/21/docs/specs/security/standard-names.html) distinguish transformation aliases from independent implementations.

The [catalogue builder](../../scripts/banking/source-reviews.mjs) binds each review to its own locator and uses. It rejects a stale review before stamping the output. The original access timestamp, review date and publication version have distinct meanings. The next scheduled review for these 43 references is 2027-06-29 unless an earlier change requires another check.

## Follow-up on NSA migration guidance

On 2026-12-31 Codex reopened [NSA release 4662430 of December 2](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) and [advisory PP-26-4956, December 2026, version 1.0](https://www.aha.org/system/files/media/file/2026/12/national-security-agency-cybersecurity-advisory-immediate-actions-to-push-toward-post-quantum-december-2026.pdf#page=1). This was a second pass by the same reviewer. The opening paragraph addresses NSS owners, operators and vendors about accelerating migration. Under “What should organizations do now?” the NSA says NSS owners and operators **must** prioritize implementation of CNSA 2.0. The advisory covers the inventory of key establishment and signatures in section 1 on page 1. Footnote 1 identifies the NSS scope.

The [policy receipt](../../releases/nsa-nss-policy.review.json) corrects “should” in six statements. It preserves the broader migration stance and adds no deadline. The source check establishes the wording on the review date. It does not establish when the discrepancy arose.

| Use | Reviewed entities |
| --- | --- |
| Digital signature | [RSA](../../data/reviewed/entity/rsa-signature-fips186.yaml), [ECDSA](../../data/reviewed/entity/ecdsa-signature-fips186.yaml), [EdDSA](../../data/reviewed/entity/eddsa-signature-fips186.yaml) |
| Key establishment | [RSA](../../data/reviewed/entity/rsa-key-establishment-sp80056b.yaml), [elliptic curve DH and MQV](../../data/reviewed/entity/ecc-dh-mqv-sp80056a.yaml), [finite field DH and MQV](../../data/reviewed/entity/ffc-dh-mqv-sp80056a.yaml) |

Each entity links its `-nsa-nss-acceleration` fact to `nsa-nss-pqc-acceleration` and `nsa-pp-26-4956-inventory`. The policy and full views return the revised wording. No decision, binding or projection relies on these facts. The existing evidence and entity review dates describe the original batches. This review covers only the six statements.

## Collection boundaries

The previous observation recorded 24 incomplete periodic groups covering 26 references. Preserve that failure history. The [collection policy](../AUTHORITY-SYNC.md) limits retries, checks only original publisher addresses and separates validator checks from byte digests. A challenge, a redirect outside the permitted origin or a persistent rate limit remains a gap. A successful release comparison does not establish that a publisher was reachable.
