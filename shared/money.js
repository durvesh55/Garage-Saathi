// All money is integer paise. Intermediate products use BigInt, so no
// floating-point arithmetic ever touches an amount.

/** Returns a * b / divisor, rounded half up. Inputs are non-negative integers. */
export function mulDivRound(a, b, divisor) {
  const d = BigInt(divisor);
  return Number((2n * BigInt(a) * BigInt(b) + d) / (2n * d));
}

/**
 * Splits `total` across `weights` in proportion, using largest remainders so
 * the parts always add up to exactly `total`.
 */
export function allocate(total, weights) {
  const sum = weights.reduce((acc, w) => acc + BigInt(w), 0n);
  if (total === 0 || sum === 0n) return weights.map(() => 0);

  const parts = weights.map((w, index) => {
    const product = BigInt(total) * BigInt(w);
    return { index, share: Number(product / sum), remainder: product % sum };
  });
  let left = total - parts.reduce((acc, p) => acc + p.share, 0);

  const byRemainder = [...parts].sort((x, y) =>
    x.remainder === y.remainder ? x.index - y.index : x.remainder > y.remainder ? -1 : 1
  );
  for (const part of byRemainder) {
    if (left === 0) break;
    part.share += 1;
    left -= 1;
  }
  return parts.map((p) => p.share);
}

/** 123456 -> "1234.56" */
export function paiseToDecimal(paise) {
  const abs = Math.abs(paise);
  const text = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return paise < 0 ? `-${text}` : text;
}

/** 12345678 -> "₹1,23,456.78" */
export function formatRupees(paise) {
  const [rupees, fraction] = paiseToDecimal(Math.abs(paise)).split('.');
  const head = rupees.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',');
  const grouped = head ? `${head},${rupees.slice(-3)}` : rupees;
  return `${paise < 0 ? '-' : ''}₹${grouped}.${fraction}`;
}
