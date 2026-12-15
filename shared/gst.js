import { allocate, mulDivRound } from './money.js';

export const QTY_SCALE = 1000; // 3.5 litres is stored as 3500
export const BASIS_POINTS = 10000; // 18% is stored as 1800

function discountAmount(type, value, subtotal) {
  if (type === 'percent') {
    if (value > BASIS_POINTS) throw new RangeError('Discount cannot be more than 100%');
    return mulDivRound(subtotal, value, BASIS_POINTS);
  }
  if (type === 'amount') {
    if (value > subtotal) throw new RangeError('Discount cannot be more than the subtotal');
    return value;
  }
  return 0;
}

/** Decides which state a bill is taxed in, and so whether IGST applies. */
export function taxTreatment({ garage, customer, supply_override }) {
  const place_of_supply = supply_override ?? customer?.state_code ?? garage.state_code;
  const gst_applied = Boolean(garage.gstin);
  return {
    place_of_supply,
    gst_applied,
    inter_state: gst_applied && place_of_supply !== garage.state_code,
  };
}

/**
 * Calculates a full bill. The browser uses this for live totals; the server
 * always runs it again before saving.
 *
 * lines: [{ qty (thousandths), unit_price (paise), gst_rate (basis points) }]
 * discount_value: paise for 'amount', basis points for 'percent'
 */
export function calculateBill({
  lines,
  discount_type = 'none',
  discount_value = 0,
  gst_applied = true,
  inter_state = false,
}) {
  const grossAmounts = lines.map((l) => mulDivRound(l.qty, l.unit_price, QTY_SCALE));
  const subtotal = sum(grossAmounts);
  const discount = discountAmount(discount_type, discount_value, subtotal);
  const discountShares = allocate(discount, grossAmounts);

  const calculated = lines.map((line, i) => {
    const taxable = grossAmounts[i] - discountShares[i];
    const rate = gst_applied ? line.gst_rate : 0;
    const igst = inter_state ? mulDivRound(taxable, rate, BASIS_POINTS) : 0;
    // CGST and SGST are each half the rate, rounded alike, so they always match.
    const half = inter_state ? 0 : mulDivRound(taxable, rate, 2 * BASIS_POINTS);
    return {
      gross: grossAmounts[i],
      discount: discountShares[i],
      taxable,
      cgst: half,
      sgst: half,
      igst,
      total: taxable + half + half + igst,
    };
  });

  const exactTotal = sum(calculated.map((l) => l.total));
  const grand_total = mulDivRound(exactTotal, 1, 100) * 100;

  return {
    subtotal,
    discount_amount: discount,
    taxable: subtotal - discount,
    cgst: sum(calculated.map((l) => l.cgst)),
    sgst: sum(calculated.map((l) => l.sgst)),
    igst: sum(calculated.map((l) => l.igst)),
    round_off: grand_total - exactTotal,
    grand_total,
    lines: calculated,
  };
}

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
