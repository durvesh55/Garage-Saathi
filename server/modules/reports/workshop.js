import { istDate } from '../../../shared/dates.js';
import { toNumbers } from '../../lib/query.js';

const ISSUED = ['pending', 'partially_paid', 'paid'];

/** Times are stored in UTC, and the dates asked for are Indian days. */
const between = ({ from, to }) => [
  new Date(`${from}T00:00:00+05:30`).toISOString(),
  new Date(`${to}T23:59:59.999+05:30`).toISOString(),
];

export async function stockReport(db, garageId, range) {
  const moved = await db('stock_movements')
    .where({ garage_id: garageId })
    .whereBetween('created_at', between(range))
    .groupBy('item_id', 'reason')
    .select('item_id', 'reason')
    .sum({ total: 'qty_change' });
  const sum = (itemId, ...reasons) => moved
    .filter((m) => m.item_id === itemId && reasons.includes(m.reason))
    .reduce((total, m) => total + Number(m.total), 0);
  const items = await db('items')
    .where({ garage_id: garageId, type: 'part', track_stock: true, active: true })
    .orderBy('name');
  return items.map((item) => ({
    name: item.name,
    unit: item.unit,
    stock_qty: item.stock_qty,
    bought: sum(item.id, 'purchase', 'purchase_cancelled'),
    used: 0 - sum(item.id, 'bill_issued', 'bill_cancelled'),
    value: Math.max(0, Math.round((item.stock_qty * item.unit_price) / 1000)),
  }));
}

export async function jobReport(db, garageId, range) {
  const rows = await db('jobs')
    .leftJoin('users', 'users.id', 'jobs.assigned_to')
    .where({ 'jobs.garage_id': garageId })
    .whereBetween('jobs.created_at', between(range))
    .orderBy('jobs.id')
    .select(
      'jobs.id as job_id', 'job_no', 'jobs.created_at', 'vehicle_reg_no', 'customer_name', 'status',
      'users.name as assigned_name', 'grand_total'
    );
  return rows.map(({ created_at, assigned_name, ...row }) => ({
    ...row, date: istDate(new Date(created_at)), assigned_name: assigned_name ?? '',
  }));
}

export async function vehicleReport(db, garageId, { from, to }) {
  const rows = await db('bills')
    .where({ garage_id: garageId, deleted_at: null })
    .whereIn('status', ISSUED)
    .whereNotNull('vehicle_reg_no')
    .whereBetween('bill_date', [from, to])
    .groupBy('vehicle_reg_no')
    .select(
      'vehicle_reg_no',
      db.raw('MAX(customer_name) AS customer_name'),
      db.raw('SUM(grand_total - paid_total) AS due')
    )
    .count({ visits: '*' })
    .max({ last_visit: 'bill_date' })
    .sum({ billed: 'grand_total' });
  return rows
    .map((row) => toNumbers(row, ['visits', 'billed', 'due']))
    .sort((a, b) => b.billed - a.billed);
}

export async function feedbackReport(db, garageId, range) {
  const rows = await db('feedback')
    .join('bills', 'bills.id', 'feedback.bill_id')
    .where({ 'feedback.garage_id': garageId })
    .whereBetween('feedback.created_at', between(range))
    .orderBy('feedback.id', 'desc')
    .select('feedback.created_at', 'bills.id as bill_id', 'bill_no', 'customer_name', 'rating', 'comment');
  return rows.map(({ created_at, ...row }) => ({ date: istDate(new Date(created_at)), ...row }));
}
