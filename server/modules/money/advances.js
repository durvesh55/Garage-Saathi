import { istDate } from '../../../shared/dates.js';
import { formatRupees } from '../../../shared/money.js';
import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { logChange } from '../bills/audit.js';

export const listAdvances = (db, garageId, jobId) =>
  db('job_advances')
    .where({ garage_id: garageId, job_id: jobId, voided_at: null })
    .orderBy('id')
    .select('id', 'amount', 'method', 'paid_date', 'payment_id');

export const advanceTotal = (advances) => advances.reduce((sum, a) => sum + a.amount, 0);

/** Money taken before the bill exists. `job` must already be checked to belong to the garage. */
export async function addAdvance(trx, ctx, job, { amount, method, paid_date }) {
  if (job.status === 'cancelled') throw conflict('This job is cancelled');
  if (job.bill && job.bill.status !== 'draft') {
    throw conflict('This job is billed. Record the payment on the bill.');
  }
  const taken = advanceTotal(await listAdvances(trx, ctx.garageId, job.id));
  if (job.grand_total > 0 && taken + amount > job.grand_total) {
    throw invalidField('amount', `is more than the ${formatRupees(job.grand_total - taken)} left on the estimate`);
  }
  const today = istDate();
  if (paid_date && paid_date > today) throw invalidField('paid_date', 'cannot be in the future');
  await trx('job_advances').insert({
    garage_id: ctx.garageId, job_id: job.id, amount, method,
    paid_date: paid_date ?? today, created_by: ctx.userId, created_at: now(),
  });
}

export async function voidAdvance(trx, ctx, jobId, advanceId) {
  const advance = await trx('job_advances')
    .where({ id: advanceId, garage_id: ctx.garageId, job_id: jobId, voided_at: null })
    .first();
  if (!advance) throw notFound('Advance');
  const used = advance.payment_id
    && (await trx('payments').where({ id: advance.payment_id, voided_at: null }).first('id'));
  if (used) throw conflict('This advance is already on a bill. Cancel the bill first.');
  await trx('job_advances').where({ id: advanceId, garage_id: ctx.garageId }).update({ voided_at: now() });
}

/**
 * Counts a job's advances as payments on the bill being issued. Anything more than the bill
 * stays in the cash book, to be handed back. Also covers a bill made again after a cancel.
 */
export async function applyAdvances(trx, ctx, billId) {
  const job = await trx('jobs').where({ garage_id: ctx.garageId, bill_id: billId }).first('id');
  if (!job) return;
  const bill = await trx('bills').where({ id: billId, garage_id: ctx.garageId }).first();
  let balance = bill.grand_total - bill.paid_total;

  for (const advance of await listAdvances(trx, ctx.garageId, job.id)) {
    const used = advance.payment_id
      && (await trx('payments').where({ id: advance.payment_id, voided_at: null }).first('id'));
    const amount = used ? 0 : Math.min(advance.amount, balance);
    if (amount <= 0) continue;
    const [{ id }] = await trx('payments')
      .insert({
        garage_id: ctx.garageId, bill_id: billId, amount, method: advance.method,
        paid_date: advance.paid_date, recorded_by: ctx.userId, created_at: now(), advance_id: advance.id,
      })
      .returning('id');
    await trx('job_advances').where({ id: advance.id, garage_id: ctx.garageId }).update({ payment_id: id });
    balance -= amount;
    await logChange(trx, ctx, billId, 'payment_added', { amount, method: advance.method });
  }

  const paid_total = bill.grand_total - balance;
  if (paid_total === bill.paid_total) return;
  await trx('bills').where({ id: billId, garage_id: ctx.garageId }).update({
    paid_total, status: balance === 0 ? 'paid' : 'partially_paid', updated_at: now(),
  });
}
