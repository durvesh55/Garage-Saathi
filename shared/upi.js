import { paiseToDecimal } from './money.js';

export const isUpiId = (text) => /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(text);

/** A link that opens any UPI app with the amount filled in. Also used as QR text. */
export function upiLink({ upiId, name, amount, note }) {
  const fields = { pn: name, am: paiseToDecimal(amount), cu: 'INR', tn: note };
  const query = Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  // UPI apps expect the @ in the ID as it is, not encoded.
  return `upi://pay?pa=${upiId}&${query.join('&')}`;
}
