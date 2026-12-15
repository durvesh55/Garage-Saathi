import { toNumbers } from '../../lib/query.js';

export const ISSUED = ['pending', 'partially_paid', 'paid'];
const AMOUNTS = ['taxable', 'cgst', 'sgst', 'igst'];

const linesOfIssuedBills = (db, garageId, { from, to }) =>
  db('bill_lines')
    .join('bills', 'bills.id', 'bill_lines.bill_id')
    .where({ 'bills.garage_id': garageId })
    .whereIn('bills.status', ISSUED)
    .whereBetween('bills.bill_date', [from, to])
    .sum(Object.fromEntries(AMOUNTS.map((key) => [key, `bill_lines.${key}`])));

/** One row per bill and GST rate, the way GSTR-1 asks for sales. */
export async function salesRegister(db, garageId, range) {
  const rows = await linesOfIssuedBills(db, garageId, range)
    .groupBy('bills.id', 'bill_lines.gst_rate')
    .orderBy(['bills.bill_date', 'bills.id', 'bill_lines.gst_rate'])
    .select(
      'bills.id as bill_id', 'bills.bill_no', 'bills.bill_date', 'bills.customer_name',
      'bills.customer_snapshot', 'bills.place_of_supply', 'bills.gst_applied', 'bills.grand_total',
      'bill_lines.gst_rate'
    );
  return rows.map(({ customer_snapshot, gst_applied, ...row }) => {
    const { gstin } = JSON.parse(customer_snapshot);
    return toNumbers({
      ...row,
      gst_rate: gst_applied ? row.gst_rate : 0,
      customer_gstin: gstin,
      supply_type: !gst_applied ? 'No GST' : gstin ? 'B2B' : 'B2C',
    }, AMOUNTS);
  });
}

/** Totals by HSN or SAC code, which GST returns also ask for. */
export async function hsnSummary(db, garageId, range) {
  const rows = await linesOfIssuedBills(db, garageId, range)
    .where({ 'bills.gst_applied': true })
    .groupBy('bill_lines.hsn_sac', 'bill_lines.unit', 'bill_lines.gst_rate')
    .orderBy(['bill_lines.hsn_sac', 'bill_lines.gst_rate'])
    .select('bill_lines.hsn_sac', 'bill_lines.unit', 'bill_lines.gst_rate')
    .sum({ qty: 'bill_lines.qty' });
  return rows.map((row) => toNumbers(row, ['qty', ...AMOUNTS]));
}

export async function paymentsReceived(db, garageId, { from, to }) {
  return db('payments')
    .join('bills', 'bills.id', 'payments.bill_id')
    .where({ 'payments.garage_id': garageId, voided_at: null })
    .whereBetween('paid_date', [from, to])
    .orderBy(['paid_date', 'payments.id'])
    .select(
      'payments.id as payment_id', 'paid_date', 'bills.bill_no', 'bills.customer_name',
      'bills.customer_snapshot', 'method', 'amount'
    )
    .then((rows) => rows.map(({ customer_snapshot, ...row }) => ({
      ...row, whatsapp: JSON.parse(customer_snapshot).whatsapp,
    })));
}
