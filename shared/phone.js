/**
 * Normalises an Indian mobile number to 91 followed by 10 digits.
 * Returns null if it is not a valid Indian mobile number.
 */
export function normalizeIndianMobile(input) {
  const text = String(input ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  const match = /^(?:0091|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `91${match[1]}` : null;
}
