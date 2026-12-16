import { financialYear, istDate } from '../../../shared/dates.js';
import { formatRupees } from '../../../shared/money.js';
import { conflict, invalid, invalidField, notFound } from '../../lib/errors.js';
import { newToken } from '../../lib/links.js';
import { now, orderFrom, paginate, whereContains } from '../../lib/query.js';
import { deductForBill, returnForBill } from '../stock/service.js';
import { diffBill, logChange } from './audit.js';
import { buildDraft, priceBill, snapshotCustomer, snapshotGarage } from './draft.js';
import { applyAdvances } from '../money/advances.js';
import { setNextService } from '../reminders/service.js';
import { nextBillNumber } from './numbering.js';

const balanceOf = (bill) => (bill.status === 'cancelled' ? 0 : bill.grand_total - bill.paid_total);

export const toSummary = (row) => ({
  id: row.id,
  bill_no: row.bill_no,
  bill_date: row.bill_date,
  status: row.status,
  customer_name: row.customer_name,
  vehicle_reg_no: row.vehicle_reg_no,
  grand_total: row.grand_total,
  paid_total: row.paid_total,
  balance: balanceOf(row),
  created_at: row.created_at,
});

export async function listBills(db, garageId, { q, status, customer_id, from, to, sort, ...paging }) {
  const query = db('bills').where({ garage_id: garageId, deleted_at: null });
  if (status) query.where({ status });
  if (customer_id) query.where({ customer_id });
  if (from) query.where('bill_date', '>=', from);
  if (to) query.where('bill_date', '<=', to);
  whereContains(query, ['bill_no', 'customer_name', 'vehicle_reg_no'], q);
  const { rows, ...page } = await paginate(
    query, paging, orderFrom(sort, [{ column: 'id', order: 'desc' }])
  );
  return { bills: rows.map(toSummary), ...page };
}

export async function getBill(db, garageId, id, { lock = false } = {}) {
  const query = db('bills').where({ garage_id: garageId, id, deleted_at: null });
  if (lock) query.forUpdate(); // no effect in SQLite, which has one writer anyway
  const row = await query.first();
  if (!row) throw notFound('Bill');

  const lines = await db('bill_lines').where({ bill_id: id }).orderBy('position');
  const payments = await db('payments')
    .where({ bill_id: id })
    .orderBy('id')
    .select('id', 'amount', 'method', 'paid_date', 'created_at', 'voided_at');
  const {
    garage_id, deleted_at, public_token, customer_snapshot, vehicle_snapshot, garage_snapshot,
    ...bill
  } = row;
  return {
    ...bill,
    gst_applied: Boolean(bill.gst_applied),
    inter_state: Boolean(bill.inter_state),
    balance: balanceOf(bill),
    customer: JSON.parse(customer_snapshot),
    vehicle: vehicle_snapshot && JSON.parse(vehicle_snapshot),
    garage: garage_snapshot && JSON.parse(garage_snapshot),
    lines: lines.map(({ garage_id: _garage, bill_id, position, ...line }) => line),
    payments,
  };
}

async function getDraft(trx, garageId, id) {
  const bill = await getBill(trx, garageId, id, { lock: true });
  if (bill.status !== 'draft') {
    throw conflict('This bill has been issued and is locked. Cancel it and make a new one.');
  }
  return bill;
}

async function replaceLines(trx, garageId, billId, lines) {
  await trx('bill_lines').where({ garage_id: garageId, bill_id: billId }).delete();
  const rows = lines.map(({ id: _old, ...line }, i) => ({
    ...line, position: i + 1, garage_id: garageId, bill_id: billId,
  }));
  // Small batches stay inside the database's limit on values per statement.
  for (let i = 0; i < rows.length; i += 50) {
    await trx('bill_lines').insert(rows.slice(i, i + 50));
  }
}

export const createBill = (db, ctx, input) =>
  db.transaction((trx) => insertBill(trx, ctx, input));

/**
 * Creates a draft inside a transaction that the caller already has open. `source` is the
 * job card it comes from, whose customer and parts may since have been deactivated.
 */
export async function insertBill(trx, ctx, input, source) {
  const draft = await buildDraft(trx, ctx.garageId, input, source);
  const time = now();
  const [{ id }] = await trx('bills')
    .insert({
      ...draft.bill,
      garage_id: ctx.garageId,
      created_by: ctx.userId,
      created_at: time,
      updated_at: time,
    })
    .returning('id');
  await replaceLines(trx, ctx.garageId, id, draft.lines);
  await logChange(trx, ctx, id, 'created', { grand_total: draft.bill.grand_total });
  return getBill(trx, ctx.garageId, id);
}

export async function updateBill(db, ctx, id, input) {
  return db.transaction(async (trx) => {
    const before = await getDraft(trx, ctx.garageId, id);
    const draft = await buildDraft(trx, ctx.garageId, input, before);
    await trx('bills').where({ id, garage_id: ctx.garageId }).update({ ...draft.bill, updated_at: now() });
    await replaceLines(trx, ctx.garageId, id, draft.lines);
    const after = await getBill(trx, ctx.garageId, id);
    const changes = diffBill(before, after);
    if (Object.keys(changes).length) await logChange(trx, ctx, id, 'updated', changes);
    return after;
  });
}

export const setNextServiceDate = (db, ctx, id, date) =>
  db.transaction((trx) => setNextService(trx, ctx, id, date, { getBill, logChange }));

/** Drafts have no bill number yet, so removing one leaves no gap. */
export async function deleteDraft(db, ctx, id) {
  await db.transaction(async (trx) => {
    await getDraft(trx, ctx.garageId, id);
    await trx('bills').where({ id, garage_id: ctx.garageId }).update({ deleted_at: now() });
    await logChange(trx, ctx, id, 'deleted');
  });
}

export async function issueBill(db, ctx, id) {
  return db.transaction(async (trx) => {
    const draft = await getDraft(trx, ctx.garageId, id);
    if (!draft.lines.length) throw invalid('Add at least one part or labour line first');

    const garage = await trx('garages').where({ id: ctx.garageId }).first();
    const customer = await trx('customers').where({ id: draft.customer_id, garage_id: ctx.garageId }).first();
    const { totals, lines } = priceBill({ ...draft, garage, customer });

    const time = new Date();
    const bill_date = istDate(time);
    const financial_year = financialYear(bill_date);
    const bill_no = await nextBillNumber(trx, garage, financial_year);
    await trx('bills').where({ id, garage_id: ctx.garageId }).update({
      ...totals,
      bill_no,
      financial_year,
      bill_date,
      status: totals.grand_total === 0 ? 'paid' : 'pending',
      customer_name: customer.name,
      customer_snapshot: snapshotCustomer(customer),
      garage_snapshot: snapshotGarage(garage),
      public_token: newToken(),
      public_token_at: time.toISOString(),
      issued_at: time.toISOString(),
      updated_at: time.toISOString(),
    });
    // An unregistered garage charges no GST, so the bill must not show a rate.
    const finalLines = totals.gst_applied ? lines : lines.map((line) => ({ ...line, gst_rate: 0 }));
    await replaceLines(trx, ctx.garageId, id, finalLines);

    const warnings = await deductForBill(trx, ctx, id, lines);
    await logChange(trx, ctx, id, 'issued', { bill_no, grand_total: totals.grand_total });
    await applyAdvances(trx, ctx, id);
    return { bill: await getBill(trx, ctx.garageId, id), warnings };
  });
}

const NOT_PAYABLE = {
  draft: 'Issue the bill before taking payment',
  paid: 'This bill is already fully paid',
  cancelled: 'This bill is cancelled',
};

export async function addPayment(db, ctx, id, { amount, method, paid_date }) {
  return db.transaction(async (trx) => {
    const bill = await getBill(trx, ctx.garageId, id, { lock: true });
    if (NOT_PAYABLE[bill.status]) throw conflict(NOT_PAYABLE[bill.status]);
    if (amount > bill.balance) {
      throw invalidField('amount', `is more than the balance of ${formatRupees(bill.balance)}`);
    }
    const today = istDate();
    if (paid_date && paid_date > today) throw invalidField('paid_date', 'cannot be in the future');

    const time = now();
    await trx('payments').insert({
      garage_id: ctx.garageId, bill_id: id, amount, method,
      paid_date: paid_date ?? today, recorded_by: ctx.userId, created_at: time,
    });
    const status = amount === bill.balance ? 'paid' : 'partially_paid';
    await trx('bills')
      .where({ id, garage_id: ctx.garageId })
      .update({ paid_total: bill.paid_total + amount, status, updated_at: time });
    await logChange(trx, ctx, id, 'payment_added', {
      amount, method, status: { from: bill.status, to: status },
    });
    return getBill(trx, ctx.garageId, id);
  });
}

/** Keeps the bill and its number, returns stock and voids its payments. */
export async function cancelBill(db, ctx, id, reason) {
  return db.transaction(async (trx) => {
    const bill = await getBill(trx, ctx.garageId, id, { lock: true });
    if (bill.status === 'draft') throw conflict('This is a draft. Delete it instead.');
    if (bill.status === 'cancelled') throw conflict('This bill is already cancelled');

    const time = now();
    await trx('payments').where({ garage_id: ctx.garageId, bill_id: id, voided_at: null }).update({ voided_at: time });
    await trx('bills').where({ id, garage_id: ctx.garageId }).update({
      status: 'cancelled', cancel_reason: reason, cancelled_at: time, paid_total: 0, updated_at: time,
    });
    await returnForBill(trx, ctx, id);
    await logChange(trx, ctx, id, 'cancelled', {
      reason, status: { from: bill.status, to: 'cancelled' }, payments_voided: bill.paid_total,
    });
    return getBill(trx, ctx.garageId, id);
  });
}
