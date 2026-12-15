import { istDate } from '../../../shared/dates.js';
import { toNumbers } from '../../lib/query.js';

const ISSUED = ['pending', 'partially_paid', 'paid']; // cancelled bills are left out

/** Billed by bill date, and money collected by payment date, for each active day. */
export async function dailyRevenue(db, garageId, { from, to }) {
  const billed = await db('bills')
    .where({ garage_id: garageId })
    .whereIn('status', ISSUED)
    .whereBetween('bill_date', [from, to])
    .groupBy('bill_date')
    .select('bill_date as date', db.raw('SUM(cgst + sgst + igst) AS tax'))
    .count({ bills: '*' })
    .sum({ taxable: 'taxable', billed: 'grand_total' });
  const collected = await db('payments')
    .where({ garage_id: garageId, voided_at: null })
    .whereBetween('paid_date', [from, to])
    .groupBy('paid_date')
    .select('paid_date as date')
    .sum({ collected: 'amount' });

  const days = new Map();
  for (const row of [...billed, ...collected]) {
    days.set(row.date, { ...days.get(row.date), ...row });
  }
  return [...days.values()]
    .map((row) => toNumbers(row, ['bills', 'taxable', 'tax', 'billed', 'collected']))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function pendingPayments(db, garageId, { from, to }) {
  const rows = await db('bills')
    .where({ garage_id: garageId })
    .whereIn('status', ['pending', 'partially_paid'])
    .whereBetween('bill_date', [from, to])
    .orderBy(['bill_date', 'id']);
  const today = Date.parse(istDate());
  return rows.map((row) => ({
    bill_id: row.id,
    bill_no: row.bill_no,
    bill_date: row.bill_date,
    days_pending: Math.round((today - Date.parse(row.bill_date)) / 86_400_000),
    customer_name: row.customer_name,
    whatsapp: JSON.parse(row.customer_snapshot).whatsapp,
    vehicle_reg_no: row.vehicle_reg_no,
    grand_total: row.grand_total,
    paid_total: row.paid_total,
    balance: row.grand_total - row.paid_total,
  }));
}

/** Tax by GST rate. Bills made while the garage had no GSTIN are left out. */
export async function gstSummary(db, garageId, { from, to }) {
  const rows = await db('bill_lines')
    .join('bills', 'bills.id', 'bill_lines.bill_id')
    .where({ 'bills.garage_id': garageId, 'bills.gst_applied': true })
    .whereIn('bills.status', ISSUED)
    .whereBetween('bills.bill_date', [from, to])
    .groupBy('bill_lines.gst_rate')
    .orderBy('bill_lines.gst_rate')
    .select('bill_lines.gst_rate')
    .sum({
      taxable: 'bill_lines.taxable',
      cgst: 'bill_lines.cgst',
      sgst: 'bill_lines.sgst',
      igst: 'bill_lines.igst',
    });
  return rows.map((row) => {
    const result = toNumbers(row, ['taxable', 'cgst', 'sgst', 'igst']);
    return { ...result, total_tax: result.cgst + result.sgst + result.igst };
  });
}
