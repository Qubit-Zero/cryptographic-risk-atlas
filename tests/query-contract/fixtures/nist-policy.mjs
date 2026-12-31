// The October timetable remains pinned by the historical scenario fixture.
const phase = 'Acceptable through December 31, 2028 / Deprecated from January 1, 2029 through December 31, 2032 / ';
const signatures = ['rsassa-pkcs1-v1-5', 'rsassa-pss'].flatMap(scheme => {
  const id = 'rsa-signature-fips186-nist-' + scheme;
  return [
    ['NIST', phase + 'Disallowed from January 1, 2033', [id + '-signing-standard']],
    ['NIST', phase + 'Legacy use from January 1, 2033', [id + '-verifying-standard']],
    ['NIST', 'Disallowed', [id + '-signing-short']],
    ['NIST', 'Legacy use', [id + '-verifying-short']],
  ];
});

export const rsaPolicy = [
  ['Executive Office of the President of the United States', 'PQC for digital signatures by December 31, 2031',
    ['rsa-signature-priority-hva-deadline']],
  ['Office of Management and Budget', 'Phase 4 (Signature Migration – 2031)', ['rsa-signature-priority-plan-phase']],
  ['NIST', 'Accelerate planned PQC migration', ['rsa-signature-fips186-nist-dec2026']],
  ['NSA', 'Immediately accelerate the transition to PQC', ['rsa-signature-fips186-nsa-nss-acceleration']],
  ...signatures,
];

export const rsaEvidence = [
  'eo14412-priority-signatures', 'nist-dec2026-research-statement', 'nist-ir8547-signature-transition',
  'nist-transition-overview', 'nist-transition-rsassa-pkcs1-v1-5', 'nist-transition-rsassa-pss',
  'nist-transition-status-terms', 'nsa-nss-pqc-acceleration', 'nsa-pp-26-4956-inventory', 'omb-m2615-signature-phase',
];
