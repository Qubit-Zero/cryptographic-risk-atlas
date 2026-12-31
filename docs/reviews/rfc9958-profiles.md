# Engineering profiles after RFC 9958

Codex reviewed the [engineering guidance](https://www.rfc-editor.org/rfc/rfc9958.html)
on 2026-12-31 and rechecked the cited source editions. The same agent performed both passes.
This review supplies no independent specialist opinion. The
[release comparison](../../releases/rfc9958-profiles.review.json) follows the
[NIST policy update](../../releases/nist-transitions.review.json). The
[edition table](reference-disclosure.md#rfc-9958-profiles-and-operational-checks-on-2026-12-31)
identifies the reviewed inputs.

## Reading a result

Use the exact identifier namespace and value. Join each `definitions[].fact` to the lookup's
`facts` and `evidence`. A matched definition tells you which specification applies to the supplied
inputs. An empty decision list leaves the risk question unanswered. A conditional definition
needs more input. Inspect the missing fields and qualifications before relying on it.
A `component` link with `reuse: false` prevents assessment transfer. Deployment key separation
requires separate evidence.

| Observation | Evidence and scope |
|---|---|
| ASN.1 signature profile | [NIST CSOR](https://csrc.nist.gov/projects/computer-security-objects-register/algorithm-registration) assigns signature OID suffixes 32–46 under `2.16.840.1.101.3.4.3`. The 15 pre-hash profiles link to separate parameter sets and hashes or XOFs. Identify the subject key field separately from the issuer signature. |
| Input interface | [RFC 9881](https://www.rfc-editor.org/rfc/rfc9881.html) specifies pure ML-DSA in PKIX. External processing of μ leaves the pure interface intact. [RFC 9909](https://www.rfc-editor.org/rfc/rfc9909.html) also specifies pre-hash SLH-DSA in PKIX. Check the empty context. A protocol-defined message and a caller-supplied digest have distinct semantics. |
| HPKE KEM | Query `iana.hpke.kem` with a [registered code](https://www.iana.org/assignments/hpke/hpke.xhtml). The nine selected entries cover three DHKEM examples, three ML-KEM sets and three hybrids. Read `hpke_mode` separately. The Auth flag concerns [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180.html#section-7.1) Auth and AuthPSK. PSK has its own requirements. |
| HPKE serialization | At `0x0041` Nsk describes a 64-byte seed pair. [FIPS 203 Table 3](https://csrc.nist.gov/pubs/fips/203/final) describes the expanded 2400-byte key. The name at `0x647A` remains X-Wing in the reviewed XML. [Draft 05](https://www.ietf.org/archive/id/draft-ietf-hpke-pq-05.html) requests a name change. |
| Composite signatures | Check key separation and both verifications for 18 [X.509](https://www.rfc-editor.org/rfc/rfc10073.html#section-3.1) profiles and two SSH profiles. Compare [SSH draft 00](https://www.ietf.org/archive/id/draft-ietf-sshm-composite-sigs-00.html) with [draft 04](https://datatracker.ietf.org/doc/html/draft-ietf-sshm-composite-sigs-04) before interpreting certificate fields. All 20 cases remain open. |
| Additional key exchanges | For each of nine [IKEv2 methods](https://www.rfc-editor.org/rfc/rfc9370.html#section-2.2), record slot, selected method, completion and order. Use `IKE_INTERMEDIATE` for the initial SA and `IKE_FOLLOWUP_KE` after CREATE_CHILD_SA. Keep the primary IKE_SA_INIT decision separate. TLS and SSH offers, selections and completed exchanges also require separate observations. |
| Stateful signatures | Match the LMS and LM-OTS type pair, including width, tree height and 32-byte SHA-256 digest. The 20 [LMS length cells](https://www.rfc-editor.org/rfc/rfc8554.html#section-5) apply to single-tree signatures. Layering changes HSS lengths. For the same signer, verify protected state continuity and remaining capacity after recovery. Suspend signing when continuity is uncertain. Keep secret material inside the required hardware boundary. |

## Inventory and review limits

Use [NIST's transition schedule](https://csrc.nist.gov/projects/crypto-transitions/timelines)
with the issuing authority, use, protection stage and parameters. Check the original protection
date for legacy processing. The default recommendations for ML-DSA-65 and ML-KEM-768 leave the
actual parameter choice open. Record the deployment owner, data lifetime, signature reliance
period, key lifecycle, supplier, hardware, testing and certification lead times. Measure packet
sizes and resource budgets on the target system. A short session, a firmware verifier and a
trust anchor can have different migration dates.

The 54 encoded sizes on 18 ML-KEM, ML-DSA and SLH-DSA members retain the
[verified correction](https://www.rfc-editor.org/rfc/inline-errata/rfc9958.html) for
ML-KEM-1024 ciphertext at 1568 bytes. A signature size excludes certificate and packet framing.
The SLH-DSA speed and size labels describe design goals. HQC encodings require submission
version 5.1 and a specified parameter set.

FrodoKEM, Classic McEliece, NTRU, BIKE and BBS remain [candidate records](../../data/candidates/).
An ISO listing alone cannot establish individual clauses. BBS and BLS are separate identities.
The initial [profile change](../../releases/rfc9958-profiles.review.json) preserved 486 direct
decisions and 50 projections. See the [profile regressions](../../tests/query-contract/rfc9958.test.mjs).

## Direct signing and transport follow-up

The maintainer approved the 17 dispositions on 2026-12-31. Codex rechecked the original
editions in a second pass. The [release receipt](../../releases/rfc9958-interfaces.review.json)
lists each decision, affected fact and previous scope. All statuses, criteria, protocol decisions
and projections are unchanged.

- [FIPS 204 §5](https://csrc.nist.gov/pubs/fips/204/final) and
  [FIPS 205 §10](https://csrc.nist.gov/pubs/fips/205/final) distinguish the signing interfaces.
  ML-DSA-65, ML-DSA-87 and all 12 SLH-DSA parameter sets now require the observed
  [input route](../DATA_CONTRACT.md#direct-signing-inputs-for-ml-dsa-and-slh-dsa)
  in their assessments, categories and direct decisions. ML-DSA-44 already used this field.
  The migration ledger retires the old text-only match. An unknown route leaves a conditional
  result and a contradictory route excludes the decision. Keep every other prerequisite.
- [RFC 9958 §4](https://www.rfc-editor.org/rfc/rfc9958.html#section-4) expressly covers
  RSA key transport. JWE `RSA-OAEP-256`, `RSA-OAEP` and `RSA1_5` now cite that paragraph.
  This applies to transport of the content encryption key. Check the content cipher separately.
  The other 45 facts retain the shared agreement and signature citation.

The [regressions](../../tests/query-contract/rfc9958-interfaces.test.mjs) compare direct,
family and OID lookups with the offline reader, then check the three JWE identifiers.
