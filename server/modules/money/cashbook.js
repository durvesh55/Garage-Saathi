import { istDate } from '../../../shared/dates.js';
import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { now, toNumbers } from '../../lib/query.js';

export async function addEntry(trx, ctx, entry) {
  const today = istDate();
  if (entry.entry_date > today) throw invalidField('entry_date', 'cannot be in the future');
  if (entry.supplier_id) {
    if (entry.direction !== 'out') throw invalidField('supplier_id', 'is only for money paid out');
    const found = await trx('suppliers').where({ id: entry.supplier_id, garage_id: ctx.garageId }).first('id');
    if (!found) throw invalidField('supplier_id', 'not found');
  }
  const [{ id }] = await trx('cash_entries')
    .insert({
      ...entry, entry_date: entry.entry_date ?? today,
      garage_id: ctx.garageId, created_by: ctx.userId, created_at: now(),
    })
    .returning('id');
  return id;
}

export async function voidEntry(db, ctx, id) {
  await db.transaction(async (trx) => {
    const entry = await trx('cash_entries').where({ id, garage_id: ctx.garageId, voided_at: null }).first();
    if (!entry) throw notFound('Entry');
    if (entry.purchase_id) throw conflict('This was paid with a purchase. Cancel the purchase instead.');
    await trx('cash_entries').where({ id, garage_id: ctx.garageId }).update({ voided_at: now() });
  });
}

/** Everything that came in or went out between two dates, oldest first. */
async function movements(db, garageId, from, to) {
  const payments = await db('payments')
    .join('bills', 'bills.id', 'payments.bill_id')
    .where({ 'payments.garage_id': garageId, 'payments.voided_at': null, 'payments.advance_id': null })
    .whereBetween('paid_date', [from, to])
    .select('payments.id', 'amount', 'method', 'payments.created_at', 'bill_no', 'customer_name', 'bills.id as bill_id');
  const advances = await db('job_advances')
    .join('jobs', 'jobs.id', 'job_advances.job_id')
    .where({ 'job_advances.garage_id': garageId, voided_at: null })
    .whereBetween('paid_date', [from, to])
    .select('job_advances.id', 'amount', 'method', 'job_advances.created_at', 'job_no', 'customer_name', 'jobs.id as job_id');
  const entries = await db('cash_entries')
    .where({ garage_id: garageId, voided_at: null })
    .whereBetween('entry_date', [from, to]);

  return [
    ...payments.map((p) => ({
      kind: 'bill', id: p.id, direction: 'in', amount: p.amount, method: p.method,
      label: p.customer_name, detail: p.bill_no, link: `/bills/${p.bill_id}`, at: p.created_at,
    })),
    ...advances.map((a) => ({
      kind: 'advance', id: a.id, direction: 'in', amount: a.amount, method: a.method,
      label: a.customer_name, detail: `Advance on job ${a.job_no}`, link: `/jobs/${a.job_id}`, at: a.created_at,
    })),
    ...entries.map((e) => ({
      kind: 'entry', id: e.id, direction: e.direction, amount: e.amount, method: e.method,
      label: e.category, detail: e.note, link: null, at: e.created_at, locked: Boolean(e.purchase_id),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

const total = (rows, direction, method) =>
  rows
    .filter((r) => r.direction === direction && (!method || r.method === method))
    .reduce((sum, r) => sum + r.amount, 0);

export async function dayBook(db, garageId, date) {
  const entries = await movements(db, garageId, date, date);
  const month = await movements(db, garageId, `${date.slice(0, 7)}-01`, date);
  return {
    date,
    entries,
    received: total(entries, 'in'),
    spent: total(entries, 'out'),
    cash_in_hand: total(entries, 'in', 'cash') - total(entries, 'out', 'cash'),
    month: toNumbers({ received: total(month, 'in'), spent: total(month, 'out') }, ['received', 'spent']),
  };
}
