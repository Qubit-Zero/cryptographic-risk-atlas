import { boringRevision } from '../../examples/identifiers/resolve.mjs';

export const libraries = {
  openssl: ['OpenSSL', 'TLS cipher strings and OpenSSL 3.5 EVP names for ciphers, signatures, key encapsulation, key derivation and random generation.'],
  boringssl: ['BoringSSL', 'Selected AEAD functions from the pinned aead.h header.'],
  liboqs: ['liboqs', 'ML-KEM and ML-DSA identifier macros from liboqs 0.14.0.'],
  gmssl: ['GmSSL', 'Selected SM2, SM3, SM4 and SM9 function names in the GmSSL 3.1.1 headers.'],
  openbsd: ['OpenBSD crypt', 'A bcrypt preference example for the OpenBSD 7.7 crypt_newhash API. A function name alone is insufficient.'],
  cng: ['Windows CNG', 'Selected algorithm constants from the Microsoft CNG Bcrypt.h reference.'],
  jca: ['Java JCA / JCE', 'Java SE 21 standard algorithm names and cipher transformations.'],
  pkcs11: ['PKCS #11', 'Selected Java 21 SunPKCS11 mappings and OASIS PKCS #11 v3.1 key wrap mechanisms.'],
  go: ['Go cryptography', 'Package and symbol names from the Go 1.24.0 standard library.'],
  bc: ['Bouncy Castle', 'Selected Java class names from the prov 1.87 API.'],
  gnark: ['gnark-crypto', 'Curve and polynomial commitment packages from gnark-crypto v0.18.0.'],
  'gnark-backend': ['gnark', 'Groth16 and PLONK proof backends in gnark v0.13.0.'],
};

export function softwareSource(lib, role, value, url) {
  const [name] = libraries[lib];
  if (lib === 'pkcs11' && url.startsWith('https://docs.oasis-open.org/')) {
    return { publisher: 'OASIS', version: '3.1', title: 'PKCS #11 Specification Version 3.1',
      locator: '§§6.16.1–6.16.3, CKM_AES_KEY_WRAP and CKM_AES_KEY_WRAP_KWP. Check IV and input formatting separately.', url };
  }
  if (lib === 'openssl') {
    const page = url.split('/').at(-2);
    return { publisher: 'OpenSSL', version: '3.5', title: page, locator: page === 'EVP_CIPHER-AES'
      ? 'Algorithm names · GCM, WRAP, WRAP-PAD and XTS' : 'Name and description · ' + page, url };
  }
  const [publisher, version, locator] = {
    jca: ['Oracle', 'Java SE 21', role === 'cipher'
      ? 'Cipher and mode tables, AESWrap and AESWrapPad equivalence to AES with KW or KWP and NoPadding'
      : 'Standard Algorithm Names, ' + role + ' names'],
    pkcs11: ['Oracle', 'Java SE 21', 'SunPKCS11 provider mapping table, Cipher, Mac and Signature mechanisms'],
    gmssl: ['GmSSL', '3.1.1', value + ' declaration in ' + url.split('/').at(-1)],
    openbsd: ['OpenBSD', '7.7', 'crypt_newhash(3) · explicit bcrypt preference and base-2 cost'],
    cng: ['Microsoft', 'Documentation checked 2026-12-31', 'CNG Algorithm Identifiers · Bcrypt.h constants'],
    boringssl: ['BoringSSL', boringRevision, 'include/openssl/aead.h · AES-GCM and ChaCha20-Poly1305 AEAD declarations'],
    liboqs: ['Open Quantum Safe', '0.14.0', url.includes('/kem/') ? 'src/kem/kem.h · ML-KEM macros' : 'src/sig/sig.h · ML-DSA macros'],
    gnark: ['Consensys gnark-crypto', 'v0.18.0', value],
    'gnark-backend': ['Consensys gnark', 'v0.13.0', value],
    go: ['Go', 'go1.24.0', value],
    bc: ['Bouncy Castle', 'prov 1.87', value],
  }[lib];
  return { publisher, version, title: name + ' · ' + role, locator, url };
}

export function registrySource({ namespace }, url) {
  if (namespace === 'iana.tls-supported-groups') {
    return ['iana-group-labels', 'TLS Supported Groups', 'IANA', 'Registry checked 2026-12-21',
      'NamedGroup values 23–25, 29–33 including the TLS 1.3 Brainpool names'];
  }
  if (namespace.startsWith('inventory.')) {
    const key = namespace === 'inventory.rsa-modulus';
    return ['adapter-' + namespace, 'PKCS #1: RSA Cryptography Specifications Version 2.2', 'RFC Editor', 'RFC 8017',
      key ? '§3.1, modulus n. RSA-3072 and RSA-4096 are local size labels.' : '§8.1, RSASSA-PSS. RSA-PSS is a search alias.'];
  }
  if (url.endsWith('SECObjectIdentifiers.html#secp256k1')) return ['bc-secp256k1-oid', 'SECObjectIdentifiers',
    'Bouncy Castle', 'prov 1.87', 'secp256k1 · ASN.1 object identifier'];
  if (url.includes('/rfc5480#')) return ['curve-oids', 'Elliptic Curve Cryptography Subject Public Key Information',
    'RFC Editor', 'RFC 5480', '§2.1.1.1, secp384r1 and secp521r1'];
  if (url.includes('/rfc9881#')) return ['ml-dsa-oids', 'ML-DSA identifiers in X.509', 'RFC Editor', 'RFC 9881',
    '§2, id-ml-dsa-44, id-ml-dsa-65 and id-ml-dsa-87'];
  if (url.endsWith('/algorithm-registration')) return ['sha2-oids', 'Cryptographic Algorithm Object Registration',
    'NIST', 'Registry checked 2026-12-21', 'Hash algorithms, id-sha256, id-sha384 and id-sha512'];
  throw Error('Unknown identifier source ' + url);
}
