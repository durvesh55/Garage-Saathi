import { Router } from 'express';
import { istDate } from '../../../shared/dates.js';
import { toNumbers } from '../../lib/query.js';
import { managers } from '../../middleware/auth.js';
import { toSummary } from '../bills/service.js';
import { countJobs } from '../jobs/service.js';
import { dailyRevenue } from '../reports/service.js';
import { listLowStock } from '../items/service.js';
import { listReminders } from '../reminders/service.js';
import { dayBook } from '../money/cashbook.js';
import { daySummaryMessage } from '../../whatsapp/message.js';

const TREND_DAYS = 14;
const UNPAID = ['pending', 'partially_paid'];

/** Billed and collected for each of the last two weeks' days, including quiet ones. */
async function trend(db, garageId) {
  const today = Date.parse(istDate());
  const days = Array.from({ length: TREND_DAYS }, (_, i) =>
    new Date(today - (TREND_DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10)
  );
  const rows = await dailyRevenue(db, garageId, { from: days[0], to: days.at(-1) });
  return days.map((date) => {
    const row = rows.find((r) => r.date === date);
    return { date, billed: row?.billed ?? 0, collected: row?.collected ?? 0 };
  });
}

/** The same days of last month, such as 1 to 15 November on 15 December. */
function lastMonthSoFar(today) {
  const [year, month, day] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  const iso = (d) => new Date(Date.UTC(year, month - 2, d)).toISOString().slice(0, 10);
  return [iso(1), iso(Math.min(day, lastDay))];
}

/** This month's money by payment method, and the parts that brought in most. */
async function monthBreakdown(db, garageId, monthStart) {
  const methods = await db('payments')
    .where({ garage_id: garageId, voided_at: null })
    .where('paid_date', '>=', monthStart)
    .groupBy('method').select('method').sum({ amount: 'amount' });
  const items = await db('bill_lines')
    .join('bills', 'bills.id', 'bill_lines.bill_id')
    .where({ 'bills.garage_id': garageId, 'bill_lines.type': 'part' })
    .whereIn('bills.status', [...UNPAID, 'paid'])
    .where('bills.bill_date', '>=', monthStart)
    .groupBy('bill_lines.name').select('bill_lines.name')
    .sum({ amount: 'bill_lines.taxable' });
  const largest = (rows) =>
    rows.map((row) => toNumbers(row, ['amount'])).sort((a, b) => b.amount - a.amount);
  return { payment_methods: largest(methods), top_parts: largest(items).slice(0, 5) };
}

async function reminderCounts(db, garageId) {
  const { service, unpaid } = await listReminders(db, garageId);
  return { service: service.length, unpaid: unpaid.length };
}

/** What happened today, as a message the owner can send to any WhatsApp chat. */
async function daySummary(db, garageId) {
  const date = istDate();
  const startOfDay = new Date(`${date}T00:00:00+05:30`).toISOString();
  const number = async (query) => Number((await query).total ?? 0);
  const delivered = await number(db('job_events')
    .where({ garage_id: garageId, action: 'status_delivered' })
    .where('created_at', '>=', startOfDay)
    .countDistinct({ total: 'job_id' }).first());
  const bills = await db('bills')
    .where({ garage_id: garageId, bill_date: date, deleted_at: null })
    .whereIn('status', [...UNPAID, 'paid']);
  const owed = await number(db('bills')
    .where({ garage_id: garageId, deleted_at: null })
    .whereIn('status', UNPAID)
    .first(db.raw('COALESCE(SUM(grand_total - paid_total), 0) AS total')));
  const book = await dayBook(db, garageId, date);
  const text = daySummaryMessage({
    garage: await db('garages').where({ id: garageId }).first(), date, delivered,
    bills: bills.length, billed: bills.reduce((sum, b) => sum + b.grand_total, 0),
    received: book.received, spent: book.spent, cashInHand: book.cash_in_hand, owed,
    lowStock: (await listLowStock(db, garageId)).length,
  });
  return { text, url: `https://wa.me/?text=${encodeURIComponent(text)}` };
}

export function dashboardRoutes({ db }) {
  const router = Router();

  router.get('/', managers, async (req, res) => {
    const { garageId } = req.ctx;
    const bills = () => db('bills').where({ garage_id: garageId, deleted_at: null });
    const issued = () => bills().whereIn('status', [...UNPAID, 'paid']);
    const total = async (query, expression) => {
      const row = await query.first(db.raw(`COALESCE(SUM(${expression}), 0) AS total`));
      return Number(row.total);
    };

    const today = istDate();
    const monthStart = `${today.slice(0, 7)}-01`;
    res.json({
      billed_today: await total(issued().where({ bill_date: today }), 'grand_total'),
      pending_amount: await total(bills().whereIn('status', UNPAID), 'grand_total - paid_total'),
      total_billed: await total(issued(), 'grand_total'),
      billed_this_month: await total(issued().where('bill_date', '>=', monthStart), 'grand_total'),
      billed_last_month: await total(
        issued().whereBetween('bill_date', lastMonthSoFar(today)), 'grand_total'
      ),
      ...(await monthBreakdown(db, garageId, monthStart)),
      recent_bills: (await bills().orderBy('id', 'desc').limit(10)).map(toSummary),
      trend: await trend(db, garageId),
      jobs: await countJobs(db, garageId),
      low_stock: await listLowStock(db, garageId),
      reminders: await reminderCounts(db, garageId),
    });
  });
  // The home screen shows how much work there is, never money.
  router.get('/counts', managers, async (req, res) => {
    const { garageId } = req.ctx;
    res.json({ jobs: await countJobs(db, garageId), reminders: await reminderCounts(db, garageId) });
  });
  router.get('/day-summary', managers, async (req, res) => {
    res.json(await daySummary(db, req.ctx.garageId));
  });
  return router;
}
