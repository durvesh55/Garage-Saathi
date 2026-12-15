const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// GST state and union territory codes. 97 is "other territory".
const STATE_CODES = new Set([
  ...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, '0')),
  '97',
]);

export const isStateCode = (code) => STATE_CODES.has(code);

/** Check character for the first 14 characters of a GSTIN. */
export function gstinCheckDigit(first14) {
  let total = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (total % 36)) % 36];
}

export function isValidGstin(gstin) {
  return (
    PATTERN.test(gstin) &&
    isStateCode(gstin.slice(0, 2)) &&
    gstinCheckDigit(gstin.slice(0, 14)) === gstin[14]
  );
}
