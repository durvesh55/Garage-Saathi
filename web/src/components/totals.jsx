import { money } from '../lib/format.js';

/** The money summary shown while editing a bill and on the finished bill. */
export function Totals({ bill }) {
  const rows = [
    ['Subtotal', bill.subtotal],
    bill.discount_amount > 0 && ['Discount', -bill.discount_amount],
    bill.discount_amount > 0 && bill.gst_applied && ['Taxable value', bill.taxable],
    bill.gst_applied && !bill.inter_state && ['CGST', bill.cgst],
    bill.gst_applied && !bill.inter_state && ['SGST', bill.sgst],
    bill.inter_state && ['IGST', bill.igst],
    bill.round_off !== 0 && ['Round off', bill.round_off],
  ].filter(Boolean);
  return (
    <dl class="totals">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{money(value)}</dd></div>)}
      <div class="grand"><dt>Total</dt><dd>{money(bill.grand_total)}</dd></div>
    </dl>
  );
}
