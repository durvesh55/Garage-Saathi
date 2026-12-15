// Converts typed decimals to the whole numbers the API uses, working on the
// text itself so that 0.1 + 0.2 style errors cannot creep in.

import { paiseToDecimal } from './money.js';

/** ("1,420.5", 2) -> 142050. Returns null for anything that is not exact. */
export function parseDecimal(input, places) {
  const text = String(input ?? '').trim().replace(/,/g, '');
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || !/\d/.test(text)) return null;
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > places) return null;
  const value = Number(`${match[1] || '0'}${fraction.padEnd(places, '0')}`);
  return Number.isSafeInteger(value) ? value : null;
}

/** (3500, 3) -> "3.5" */
export function formatDecimal(value, places) {
  const digits = String(Math.abs(value)).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  const text = digits.slice(0, -places) + (fraction && `.${fraction}`);
  return value < 0 ? `-${text}` : text;
}

export const parseRupees = (text) => parseDecimal(text, 2);
export const parseQty = (text) => parseDecimal(text, 3);
export const parsePercent = (text) => parseDecimal(text, 2);
/** 42000 -> "420", 26050 -> "260.50" */
export const rupeesText = (paise) => paiseToDecimal(paise).replace(/\.00$/, '');
export const qtyText = (qty) => formatDecimal(qty, 3);
export const percentText = (basisPoints) => formatDecimal(basisPoints, 2);
