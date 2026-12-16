import { istDate } from '../../../shared/dates.js';
import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { tokenForSending } from '../../lib/links.js';
import { now } from '../../lib/query.js';
import { paymentReminderMessage, serviceReminderMessage } from '../../whatsapp/message.js';

/** Service reminders appear this many days before the date. */
export const UPCOMING_DAYS = 14;
/** A bill is chased once it has been unpaid for this many days. */
export const UNPAID_AFTER_DAYS = 3;

const ISSUED = ['pending', 'partially_paid', 'paid'];
const UNPAID = ['pending', 'partially_paid'];
const DAY = 86_400_000;
const addDays = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const COLUMNS = [
  'bills.id', 'bills.bill_no', 'bills.bill_date', 'bills.next_service_date', 'bills.customer_id',
  'bills.customer_name', 'bills.vehicle_reg_no', 'bills.vehicle_snapshot', 'bills.status',
  'bills.grand_total', 'bills.paid_total', 'customers.whatsapp',
];

const base = (db, garageId) =>
  db('bills')
    .join('customers', 'customers.id', 'bills.customer_id')
    .where({ 'bills.garage_id': garageId, 'bills.deleted_at': null, 'customers.walk_in': false })
    .select(COLUMNS);

/** When each bill was last reminded about, as a map of bill ID to time. */
async function lastReminded(db, garageId, kind, ids) {
  if (!ids.length) return new Map();
  const rows = await db('reminder_log')
    .where({ garage_id: garageId, kind })
    .whereIn('bill_id', ids)
    .groupBy('bill_id')
    .select('bill_id')
    .max({ at: 'created_at' });
  return new Map(rows.map((row) => [row.bill_id, row.at]));
}

/**
 * A vehicle is due when its latest bill names a service date that is near or past.
 * Coming back and getting a newer bill ends the reminder.
 */
async function serviceDue(db, garageId, today) {
  const latest = db('bills')
    .where({ garage_id: garageId, deleted_at: null })
    .whereIn('status', ISSUED)
    .whereNotNull('vehicle_id')
    .groupBy('vehicle_id')
    .select(db.raw('MAX(id)'));
  const rows = await base(db, garageId)
    .whereIn('bills.id', latest)
    .where('bills.next_service_date', '<=', addDays(today, UPCOMING_DAYS))
    .orderBy(['bills.next_service_date', 'bills.id']);
  const reminded = await lastReminded(db, garageId, 'service', rows.map((row) => row.id));
  return rows.map((row) => {
    const vehicle = JSON.parse(row.vehicle_snapshot ?? 'null');
    return {
      bill_id: row.id,
      bill_no: row.bill_no,
      bill_date: row.bill_date,
      customer_name: row.customer_name,
      whatsapp: row.whatsapp,
      vehicle_reg_no: row.vehicle_reg_no,
      vehicle_model: vehicle ? [vehicle.make, vehicle.model].filter(Boolean).join(' ') : '',
      due_date: row.next_service_date,
      days_until: daysBetween(today, row.next_service_date),
      last_reminded: reminded.get(row.id) ?? null,
    };
  });
}

async function unpaidBills(db, garageId, today) {
  const rows = await base(db, garageId)
    .whereIn('bills.status', UNPAID)
    .where('bills.bill_date', '<=', addDays(today, -UNPAID_AFTER_DAYS))
    .orderBy(['bills.bill_date', 'bills.id']);
  const reminded = await lastReminded(db, garageId, 'unpaid', rows.map((row) => row.id));
  return rows.map((row) => ({
    bill_id: row.id,
    bill_no: row.bill_no,
    bill_date: row.bill_date,
    customer_name: row.customer_name,
    whatsapp: row.whatsapp,
    vehicle_reg_no: row.vehicle_reg_no,
    days_pending: daysBetween(row.bill_date, today),
    balance: row.grand_total - row.paid_total,
    last_reminded: reminded.get(row.id) ?? null,
  }));
}

export async function listReminders(db, garageId) {
  const today = istDate();
  return {
    service: await serviceDue(db, garageId, today),
    unpaid: await unpaidBills(db, garageId, today),
    upcoming_days: UPCOMING_DAYS,
    unpaid_after_days: UNPAID_AFTER_DAYS,
  };
}

/** Builds the message for one bill, has the sender deliver it, and remembers that it did. */
export async function sendReminder(db, config, sender, ctx, { kind, bill_id }) {
  const row = await base(db, ctx.garageId).where('bills.id', bill_id).first();
  if (!row) throw notFound('Bill');
  const garage = await db('garages').where({ id: ctx.garageId }).first();

  let text;
  if (kind === 'service') {
    if (!row.next_service_date || !ISSUED.includes(row.status)) {
      throw conflict('This bill has no service date');
    }
    text = serviceReminderMessage({
      customerName: row.customer_name, regNo: row.vehicle_reg_no, garage,
      dueDate: row.next_service_date, overdue: row.next_service_date < istDate(),
    });
  } else {
    if (!UNPAID.includes(row.status)) throw conflict('This bill has nothing left to pay');
    const public_token = await tokenForSending(db, config, {
      table: 'bills', garageId: ctx.garageId, id: bill_id, fallback: 'issued_at',
    });
    const url = config.publicBaseUrl && `${config.publicBaseUrl}/#/bill/${public_token}`;
    text = paymentReminderMessage({
      customerName: row.customer_name, billNo: row.bill_no, billDate: row.bill_date,
      balance: row.grand_total - row.paid_total, garage, url,
    });
  }
  const result = await sender.send({ to: row.whatsapp, text });
  await db('reminder_log').insert({
    garage_id: ctx.garageId, kind, bill_id, user_id: ctx.userId,
    action: result.type === 'sent' ? 'sent' : 'opened', created_at: now(),
  });
  return result;
}

/** Sets or clears the date on a bill, which stays open to this change after it is issued. */
export async function setNextService(trx, ctx, id, date, { getBill, logChange }) {
  const bill = await getBill(trx, ctx.garageId, id, { lock: true });
  if (bill.status === 'cancelled') throw conflict('This bill is cancelled');
  if (date && !bill.vehicle_id) {
    throw invalidField('next_service_date', 'needs a vehicle on the bill');
  }
  if (bill.next_service_date === date) return bill;
  await trx('bills').where({ id, garage_id: ctx.garageId }).update({ next_service_date: date, updated_at: now() });
  await logChange(trx, ctx, id, 'updated', { next_service_date: { from: bill.next_service_date, to: date } });
  return getBill(trx, ctx.garageId, id);
}
