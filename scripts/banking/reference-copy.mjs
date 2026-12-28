// Website copy is keyed to reviewed assessments. Reuse the same limit at every
// entry point, including curve applications. Never infer scope from punctuation.
const boundaries = new Map();

// An optional list of exact equivalents avoids repeating the same limit
// below the disclosure. It cannot create a boundary or affect other cases.
function limit(text, ids, equivalents = []) {
  for (const id of ids) {
    if (boundaries.has(id)) throw Error('Duplicate reference boundary for ' + id);
    boundaries.set(id, { text, equivalents });
  }
}

limit('This rating covers collision resistance. HMAC has a separate assessment.', [
  'sha1-signature-r16-a@rsassa-pkcs1-v1-5-sha1-collision-binding',
  'sha1-signature-r16-a',
  'sha-1-collision-resistance-decision',
  'ssh-rsa-signature-collision-weak',
]);
limit('A combined secret with independent inputs requires separate analysis.', [
  'x448-crqc-decision',
]);
limit('The group estimate does not cover password or session-key recovery.', [
  'srp-field-1024-estimate-decision',
  'srp-field-1536-estimate-decision',
]);
limit('This excludes nonce management, tag verification and overall message protection.', [
  'aes-128-gcm-128-key-search-decision',
  'aes-192-gcm-192-key-search-decision',
  'aes-256-gcm-256-key-search-decision',
]);
limit('This excludes the 128-bit authentication tag, nonce handling and overall message protection.', [
  'aes-128-ccm-128-key-search-decision',
]);
limit('This excludes the 64-bit authentication tag, nonce handling and overall message protection.', [
  'aes-128-ccm-8-128-key-search-decision',
]);
limit('The wrapped key, integrity check and key derivation are outside this assessment.', [
  'aes-kw-128-key-search-decision',
  'aes-kw-192-key-search-decision',
  'aes-kw-256-key-search-decision',
  'aes-kwp-128-key-search-decision',
  'aes-kwp-192-key-search-decision',
  'aes-kwp-256-key-search-decision',
]);
limit('The second key, combined XTS key material and storage protection are excluded.', [
  'aes-xts-128-key-search-decision',
  'aes-xts-256-key-search-decision',
]);
limit('Three-key TDEA has a separate estimate.', [
  'des-single-r16-a',
]);
limit('Confirm the two-key configuration. Three-key TDEA has a separate assessment.', [
  'tdea-3des-2tdea-r16-a',
  'tdea-3des-2tdea-r16-a@tdea-2key-specialization',
]);
limit('Only key search is assessed. Message forgery and SHA-1 collisions are separate questions.', [
  'hmac-sha1-short-secret-key-decision',
]);
limit('HMAC-MD5 and unspecified MD5 uses have separate scopes.', [
  'md5-signature-r16-a',
]);
limit('Forgery, password-derived keys and protocols using HMAC require separate analysis.', [
  'hmac-sha256-full-tag-decision',
]);
limit('This excludes tag forgery, truncated tags and password-derived keys.', [
  'hmac-sha256-256-key-search-decision',
  'hmac-sha384-384-key-search-decision',
  'hmac-sha512-512-key-search-decision',
]);
limit('The group estimates describe different measures and do not directly rate the derived traffic secret. Application traffic and other key shares are excluded.', [
  'hkdf-tls13-ffdhe-handshake-decision',
]);
limit('This does not establish password recovery or unique key identification.', [
  'pbkdf2-pkcs12-short-key-search-bound-decision',
  'scrypt-pkcs12-short-key-search-bound-decision',
  'pbmac1-pkcs12-short-key-search-bound-decision',
]);
limit('This conclusion excludes subkeys derived with an independent PPK.', [
  'ike-prf-initial-modp-ike-sa-decision',
]);
limit('This judgment is specific to the encryption master key in GmSSL v3.1.1.', [
  'sm9-encryption-master-secret-decision',
]);
limit('Excludes group offers, hybrid groups and the complete TLS key schedule.', [
  'secp256r1-ecdhe-crqc-decision',
  'secp384r1-ecdhe-crqc-decision',
  'secp521r1-selected-ecdh-decision',
  'curve25519-selected-ecdh-decision',
  'curve448-selected-ecdh-decision',
  'brainpoolp256r1-selected-ecdh-decision',
  'brainpoolp384r1-selected-ecdh-decision',
  'brainpoolp512r1-selected-ecdh-decision',
  'curve-sm2-selected-ecdh-decision',
], [
  'A group offer, a hybrid group and the complete TLS key schedule are outside it.',
]);
limit('This assessment does not authorize legacy verification.', [
  'xmldsig-rsa-sha256-xml-short-decision',
  'tls-rsa-pkcs1-sha256-issuer-short-decision',
  'tls-rsa-pss-pss-sha256-certificateverify-short-decision',
  'tls-rsa-pkcs1-sha384-issuer-short-decision',
  'tls-rsa-pss-rsae-sha384-certificateverify-short-decision',
  'tls-rsa-pss-pss-sha384-certificateverify-short-decision',
  'tls-rsa-pkcs1-sha512-issuer-short-decision',
  'tls-rsa-pss-rsae-sha512-certificateverify-short-decision',
  'tls-rsa-pss-pss-sha512-certificateverify-short-decision',
  'ssh-rsa-sha2-256-host-short-decision',
  'ssh-rsa-sha2-256-user-short-decision',
  'ssh-rsa-sha2-512-host-short-decision',
  'ssh-rsa-sha2-512-user-short-decision',
  'x509-sha384-with-rsa-encryption-issuer-short-decision',
  'x509-sha512-with-rsa-encryption-issuer-short-decision',
], [
  'It does not authorize legacy verification.',
]);
limit('A key declaration alone does not establish signature use.', [
  'xmldsig-rsa-sha256-xml-decision',
  'xmldsig-ecdsa-sha256-xml-p-256-decision',
  'xmldsig-ecdsa-sha256-xml-p-384-decision',
  'xmldsig-ecdsa-sha256-xml-p-521-decision',
  'ssh-rsa-sha2-256-host-decision',
  'ssh-rsa-sha2-256-user-decision',
  'ssh-rsa-sha2-512-host-decision',
  'ssh-rsa-sha2-512-user-decision',
  'jose-eddsa-jws-ed25519-decision',
  'jose-eddsa-jws-ed448-decision',
]);
limit('This excludes key derivation, authentication tags, nonce handling and overall protocol security.', [
  'jose-a128kw-aes-128-decision',
  'jose-a192kw-aes-192-decision',
  'jose-a256kw-aes-256-decision',
  'jose-a128gcm-aes-128-decision',
  'jose-a192gcm-aes-192-decision',
  'jose-a256gcm-aes-256-decision',
  'jose-a128cbc-hs256-aes-128-decision',
  'jose-a192cbc-hs384-aes-192-decision',
  'jose-a256cbc-hs512-aes-256-decision',
  'esp-aes-gcm-16-aes-128-decision',
  'esp-aes-gcm-16-aes-192-decision',
  'esp-aes-gcm-16-aes-256-decision',
  'tls-aes-128-gcm-sha256-aes-128-decision',
  'tls-aes-256-gcm-sha384-aes-256-decision',
  'tls-aes-128-ccm-sha256-aes-128-decision',
  'tls-aes-128-ccm-8-sha256-aes-128-decision',
]);
limit('Evaluate the content cipher separately.', [
  'jose-rsa-oaep-256-transport-decision',
  'jose-rsa1-5-transport-decision',
  'jose-rsa-oaep-transport-decision',
]);
limit('Other curves and subsequent key derivation are outside this assessment.', [
  'jose-ecdh-es-agreement-decision',
  'jose-ecdh-es-a128kw-agreement-decision',
  'jose-ecdh-es-a192kw-agreement-decision',
  'jose-ecdh-es-a256kw-agreement-decision',
  'tls-ecdhe-rsa-with-aes-128-gcm-sha256-agreement-decision',
  'tls-ecdhe-rsa-with-aes-256-gcm-sha384-agreement-decision',
  'tls-ecdhe-ecdsa-with-aes-128-gcm-sha256-agreement-decision',
  'tls-ecdhe-ecdsa-with-aes-256-gcm-sha384-agreement-decision',
], [
  'It excludes other curves and later key derivation.',
]);
limit('Only the selected primary contribution is rated. Proposals, additional exchanges and the resulting IKE SA keys require separate assessment.', [
  'ikev2-ke-14-agreement-decision',
  'ikev2-ke-19-selected-ecdh-decision',
  'ikev2-ke-20-selected-ecdh-decision',
  'ikev2-ke-21-selected-ecdh-decision',
  'ikev2-ke-31-selected-ecdh-decision',
  'ikev2-ke-32-selected-ecdh-decision',
  'ikev2-ke-35-kem-secret-decision',
  'ikev2-ke-36-kem-secret-decision',
  'ikev2-ke-37-kem-secret-decision',
], [
  'This covers only the selected primary contribution. Proposals, additional exchange slots and combined IKE SA keys have separate scopes.',
  'This covers the primary contribution only. Additional exchanges and IKE SA keys are separate.',
  'Additional IKE exchanges and the resulting SA keys require separate evidence.',
]);
limit('Other PBES2 cipher choices require separate evidence.', [
  'pbes2-des-cbc-pad-weak',
  'pbes2-rc5-cbc-pad-short-key-weak',
]);
limit('This covers the negotiated handshake. Record confidentiality and version policy are separate. A downgrade requires additional conditions.', [
  'tls10-handshake-integrity-r16-a',
  'tls11-handshake-integrity-r16-a',
]);
limit('Peer authentication, the key schedule and traffic keys are outside this rating.', [
  'tls-mlkem512-kem-secret-decision',
  'tls-mlkem768-kem-secret-decision',
  'tls-mlkem1024-kem-secret-decision',
]);
limit('Use the issuer’s signing key, separately from the subject public key.', [
  'tls-rsa-pkcs1-sha256-issuer-decision',
  'tls-rsa-pkcs1-sha384-issuer-decision',
  'tls-rsa-pkcs1-sha512-issuer-decision',
  'x509-ecdsa-with-sha256-issuer-p-256-decision',
  'x509-ecdsa-with-sha256-issuer-p-384-decision',
  'x509-ecdsa-with-sha256-issuer-p-521-decision',
  'x509-ecdsa-with-sha384-issuer-p-256-decision',
  'x509-ecdsa-with-sha384-issuer-p-384-decision',
  'x509-ecdsa-with-sha384-issuer-p-521-decision',
  'x509-ecdsa-with-sha512-issuer-p-256-decision',
  'x509-ecdsa-with-sha512-issuer-p-384-decision',
  'x509-ecdsa-with-sha512-issuer-p-521-decision',
  'x509-sha384-with-rsa-encryption-issuer-decision',
  'x509-sha512-with-rsa-encryption-issuer-decision',
]);
limit('Only the handshake signature is rated. Certificate-chain signatures, offers and key agreement have separate scopes.', [
  'tls-ecdsa-secp256r1-sha256-public-key-crqc-decision',
  'tls-rsa-pss-rsae-sha256-public-key-crqc-decision',
  'tls-rsa-pss-pss-sha256-certificateverify-decision',
  'tls-rsa-pss-rsae-sha384-certificateverify-decision',
  'tls-rsa-pss-pss-sha384-certificateverify-decision',
  'tls-rsa-pss-rsae-sha512-certificateverify-decision',
  'tls-rsa-pss-pss-sha512-certificateverify-decision',
  'tls-ecdsa-secp384r1-sha384-observed-signature-decision',
  'tls-ecdsa-secp521r1-sha512-observed-signature-decision',
  'tls-ed25519-observed-signature-decision',
  'tls-ed448-observed-signature-decision',
  'tls-ecdsa-brainpoolp256r1tls13-sha256-observed-signature-decision',
  'tls-ecdsa-brainpoolp384r1tls13-sha384-observed-signature-decision',
  'tls-ecdsa-brainpoolp512r1tls13-sha512-observed-signature-decision',
], [
  'This covers the handshake signature only.',
  'Certificate-chain signatures, offers and key agreement are separate operations.',
]);
limit('This excludes prehash variants, certificate chain validation and the security of the surrounding protocol.', [
  'tls-mldsa44-pure-certificateverify-decision',
  'tls-mldsa65-pure-certificateverify-decision',
  'tls-mldsa87-pure-certificateverify-decision',
  'tls-slhdsa-sha2-128s-pure-certificateverify-decision',
  'tls-slhdsa-sha2-128f-pure-certificateverify-decision',
  'tls-slhdsa-sha2-192s-pure-certificateverify-decision',
  'tls-slhdsa-sha2-192f-pure-certificateverify-decision',
  'tls-slhdsa-sha2-256s-pure-certificateverify-decision',
  'tls-slhdsa-sha2-256f-pure-certificateverify-decision',
  'tls-slhdsa-shake-128s-pure-certificateverify-decision',
  'tls-slhdsa-shake-128f-pure-certificateverify-decision',
  'tls-slhdsa-shake-192s-pure-certificateverify-decision',
  'tls-slhdsa-shake-192f-pure-certificateverify-decision',
  'tls-slhdsa-shake-256s-pure-certificateverify-decision',
  'tls-slhdsa-shake-256f-pure-certificateverify-decision',
  'ssh-mldsa-44-pure-host-decision',
  'ssh-mldsa-44-pure-user-decision',
  'ssh-mldsa-65-pure-host-decision',
  'ssh-mldsa-65-pure-user-decision',
  'ssh-mldsa-87-pure-host-decision',
  'ssh-mldsa-87-pure-user-decision',
  'jose-ml-dsa-44-pure-jws-decision',
  'jose-ml-dsa-65-pure-jws-decision',
  'jose-ml-dsa-87-pure-jws-decision',
]);
limit('The exchange hash, server signature and any hybrid exchange are outside this case.', [
  'ssh-curve25519-sha256-selected-ecdh-decision',
  'ssh-curve448-sha512-selected-ecdh-decision',
]);
limit('A certificate authority signature and the exchange secret have separate scopes.', [
  'ssh-ed25519-host-signature-decision',
  'ssh-ed25519-user-signature-decision',
  'ssh-ecdsa-sha2-nistp256-host-signature-decision',
  'ssh-ecdsa-sha2-nistp256-user-signature-decision',
  'ssh-ecdsa-sha2-nistp384-host-signature-decision',
  'ssh-ecdsa-sha2-nistp384-user-signature-decision',
  'ssh-ecdsa-sha2-nistp521-host-signature-decision',
  'ssh-ecdsa-sha2-nistp521-user-signature-decision',
  'ssh-ed448-host-signature-decision',
  'ssh-ed448-user-signature-decision',
]);
limit('The server signature and any hybrid exchange are separate.', [
  'ssh-ecdh-sha2-nistp256-selected-ecdh-decision',
  'ssh-ecdh-sha2-nistp384-selected-ecdh-decision',
  'ssh-ecdh-sha2-nistp521-selected-ecdh-decision',
]);
limit('Host authentication and derived SSH keys are separate.', [
  'ssh-mlkem512-sha256-kem-secret-decision',
  'ssh-mlkem768-sha256-kem-secret-decision',
  'ssh-mlkem1024-sha384-kem-secret-decision',
]);
limit('COSE and token authorization are outside this case.', [
  'jose-es256-public-key-crqc-decision',
  'jose-es384-observed-signature-decision',
  'jose-es512-observed-signature-decision',
  'jose-es256k-observed-signature-decision',
]);
limit('Tag forgery and password-derived secrets are outside this assessment.', [
  'jose-hs256-mac-key-decision',
  'jose-hs384-mac-key-decision',
  'jose-hs512-mac-key-decision',
], [
  'It does not establish tag forgery resistance or cover password-derived secrets.',
]);
limit('A single tag comparison does not establish the cost of repeated attempts.', [
  'cmac-ipsec-cmac-96-decision',
]);
limit('Tag-guessing probability alone does not rate the full MAC.', [
  'cmac-aes128-full-tag-decision',
]);
limit('The cited category for longer outputs does not settle this output range.', [
  'shake256-intermediate-output-collision-decision',
  'shake256-intermediate-output-preimage-decision',
]);
limit('The verified case requires a 1–13 byte key and a usable comparison. The recommendation for keys below 20 bytes does not determine the rating here.', [
  'pbkdf2-pkcs12-short-key-review',
  'scrypt-pkcs12-short-key-review',
  'pbmac1-pkcs12-short-key-review',
]);
limit('Proof privacy and the choice of commitment are separate questions.', [
  'groth16-bn254-verification-review',
  'groth16-bls12-381-verification-review',
]);
limit('Storage under a local key is outside this exchange case.', [
  'x9-143-exchange-review',
]);
limit('The sender’s signing certificate cannot establish the rating for recipient key transport.', [
  'tr-34-aws-transport-review',
], [
  'The signing certificate restriction cannot supply a recipient transport assessment.',
]);
limit('A primitive rating does not establish transaction-key isolation.', [
  'aes-dukpt-working-key-review',
]);
limit('Individual component ratings do not establish a rating for the combined exchange.', [
  'tls-x25519mlkem768-hybrid-floor',
  'tls-secp256r1mlkem768-hybrid-floor',
  'tls-secp384r1mlkem1024-hybrid-floor',
  'tls-curvesm2mlkem768-open',
  'ssh-mlkem768x25519-sha256-hybrid-floor',
  'ssh-mlkem768nistp256-sha256-hybrid-floor',
  'ssh-mlkem1024nistp384-sha384-hybrid-floor',
  'ssh-sntrup761x25519-sha512-hybrid-floor',
]);
limit('Individual signature ratings do not establish a rating for paired verification.', [
  'ssh-mldsa44-ed25519-open',
  'ssh-mldsa87-p384-open',
]);
limit('A subject key identifier alone does not establish an issuer signature.', [
  'x509-mldsa44-rsa2048-pss-sha256-open',
  'x509-mldsa44-rsa2048-pkcs15-sha256-open',
  'x509-mldsa44-ed25519-sha512-open',
  'x509-mldsa44-ecdsa-p256-sha256-open',
  'x509-mldsa65-rsa3072-pss-sha512-open',
  'x509-mldsa65-rsa3072-pkcs15-sha512-open',
  'x509-mldsa65-rsa4096-pss-sha512-open',
  'x509-mldsa65-rsa4096-pkcs15-sha512-open',
  'x509-mldsa65-ecdsa-p256-sha512-open',
  'x509-mldsa65-ecdsa-p384-sha512-open',
  'x509-mldsa65-ecdsa-brainpoolp256r1-sha512-open',
  'x509-mldsa65-ed25519-sha512-open',
  'x509-mldsa87-ecdsa-p384-sha512-open',
  'x509-mldsa87-ecdsa-brainpoolp384r1-sha512-open',
  'x509-mldsa87-ed448-shake256-open',
  'x509-mldsa87-rsa3072-pss-sha512-open',
  'x509-mldsa87-rsa4096-pss-sha512-open',
  'x509-mldsa87-ecdsa-p521-sha512-open',
], [
  'A subject key OID alone gives no issuer signature.',
]);
limit('The HTTPS evidence does not cover low-volume use, SSH or IPsec.', [
  'tdea-3des-sweet32-https-tls-r16-b',
  'tdea-3key-sweet32-https-tls-r16-b',
]);
limit('The DES key estimate applies to message confidentiality. Password recovery is a separate question.', [
  'pbkdf1-pbes1-sha1-des-password-recovery-review',
]);
limit('The category comparison concerns the PPK. No category is assigned to the derived SK_d.', [
  'ike-prf-rfc8784-ppk-sk-d-decision',
], [
  'Its numeric category comparison applies to the PPK. The RFC does not assign a category to SK_d.',
]);
limit('A protocol using this commitment or a different curve needs its own assessment.', [
  'kzg-bn254-verification-review',
  'kzg-bls12-381-verification-review',
]);
limit('A bound on searching for a random HMAC key does not quantify pseudorandomness in this key schedule.', [
  'ikev2-prf-sha256-open',
  'ikev2-prf-sha384-open',
  'ikev2-prf-sha512-open',
]);
limit('The derivation method alone does not establish full key-block authentication or recipient acceptance.', [
  'tr-31-export-b-review',
  'tr-31-export-d-review',
], [
  'It does not evaluate the complete header and payload authentication procedure or the receiving device’s acceptance rules.',
]);
limit('The export example does not assess separation between devices that share a base key.', [
  'dukpt-device-key-review',
], [
  'This does not evaluate separation between devices sharing one base key.',
]);
limit('A documented HSM translation does not establish confidentiality at the receiving endpoint.', [
  'iso-pin-block-0-translation-review',
  'iso-pin-block-1-translation-review',
  'iso-pin-block-3-translation-review',
  'iso-pin-block-4-translation-review',
], [
  'Neither source rates the resulting encrypted PIN block at the receiving endpoint.',
]);
limit('Request verification and response generation are different operations. The API does not assess card-side verification.', [
  'arpc-method-1-review',
  'arpc-method-2-review',
], [
  'It does not evaluate card-side verification of that response. Request verification and response generation are different operations.',
]);
limit('Key length alone cannot establish this confidentiality guarantee.', [
  'tls-chacha20-poly1305-sha256-open',
  'tls-sm4-gcm-sm3-open',
  'tls-sm4-ccm-sm3-open',
]);

// Translate the recurring editorial shorthand without removing the measured
// bound, its comparator or the distinction between a source and project policy.
function publicReason(reason, boundary) {
  const text = reason
    .replace(/NIST’s assessment covers the pure (ML-DSA-\d+) signature on the JWS signature input\./,
      'The Atlas applies the NIST assessment of pure $1 to the signature method specified in RFC 9964.')
    .replace('The reviewed classical strength bound (112 bits) does not meet R16-A (< 112 bits).',
      'The reviewed 112-bit bound is at the project’s classical strength threshold.')
    .replace(/The reviewed classical strength bound \(([^)]+)\) meets R16-A \(< 112 bits\)\./g,
      'The reviewed bound ($1) falls below the project’s 112-bit classical strength threshold.')
    .replace('remains needs_context', 'requires further context');
  if (/\b(?:R\d+-[A-Z]|M-Q[SV]-\d+|needs_context)\b/i.test(text)) {
    throw Error('Review internal terminology before publishing the explanation');
  }
  if (!boundary) return text;
  const repeated = [boundary.text, ...boundary.equivalents].find(line => text.endsWith(' ' + line));
  return repeated ? text.slice(0, -repeated.length).trimEnd() : text;
}

// Repeated protocol constraints come from the cited scope, never from a
// display allowlist. Missing observations must not be read as protocol defaults.
function protocolContext(a) {
  const { protocol, when = {}, use, property } = a.scope;
  if (a.scope.entity === 'md2' && use === 'hashing') {
    return 'This estimate covers the full MD2 function, including its checksum. It does not assess a MAC.';
  }
  if (a.scope.entity === 'pbes1' && property === 'confidentiality') {
    return 'This bound applies to PBES1 encryption with DES or RC2. Password recovery is a separate question.';
  }
  if (protocol === 'JWS' && use === 'digital-signature' && when.observed_modulus_length) {
    return when.observed_modulus_length.lt === 2048
      ? 'A signing key this short falls below the 2048-bit minimum in RFC 7518. The algorithm name alone does not establish key size.'
      : 'Confirm the signing key size separately from the JWS algorithm identifier.';
  }
  if (protocol === 'JWS' && when.signature_interface === 'pure-direct' && when.signature_scheme?.startsWith('ML-DSA-')) {
    const reduced = when.signature_scheme === 'ML-DSA-44'
      ? ' For an approved generator with at least 128 but less than 192 bits of strength, the applicable category is 1.' : '';
    return 'RFC 9964 requires an empty signing context.' + reduced;
  }
  if (protocol === 'AWS Payment Cryptography' && when.key_role === 'KDH signing certificate') {
    return 'Only the exporting host’s signing key is assessed. The recipient certificate and the overall transfer have separate scopes.';
  }
  if (protocol === 'TLS 1.2' && use === 'tls-rsa-key-transport' && when.static_rsa_key_transport_negotiated) {
    return 'This requires a full static RSA handshake. A suite offer or an RSA signature alone is insufficient.';
  }
  if (property === 'approved-symmetric-primitive-strength' && when.approval_scope) {
    return 'Verify approval and assessed strength for the actual operating conditions. The mechanism name alone establishes neither.';
  }
  if (a.decision && a.scope.entity.startsWith('x509-') && property === 'signature-authenticity') {
    return 'Use the issuer’s signing key, separately from the subject public key.';
  }
  return '';
}

export function referenceNotes(catalog, { earlierEdition = false } = {}) {
  const notes = {};
  const unbound = new Set(boundaries.keys());
  for (const item of Object.values(catalog.items)) {
    item.assessments.forEach((a, index) => {
      const boundary = boundaries.get(a.id);
      if (boundary) unbound.delete(a.id);
      const reason = publicReason(a.reason, boundary);
      const limit = [protocolContext(a), boundary?.text].filter(Boolean).join(' ');
      if (limit || reason !== a.reason) {
        notes[item.id + ':' + (index + 1)] = {
          ...(limit && { boundary: limit }),
          ...(reason !== a.reason && { reason }),
        };
      }
    });
  }
  // An earlier, digest-verified edition predates some of the reviewed limits.
  if (!earlierEdition && unbound.size) throw Error('Missing assessment for reference boundary: ' + [...unbound].join(', '));
  return notes;
}
