import { Router } from 'express';
import { istDate } from '../../../shared/dates.js';
import { managers } from '../../middleware/auth.js';
import { toSummary } from '../bills/service.js';
import { countJobs } from '../jobs/service.js';
import { dailyRevenue } from '../reports/service.js';
import { listLowStock } from '../items/service.js';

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

    res.json({
      billed_today: await total(issued().where({ bill_date: istDate() }), 'grand_total'),
      pending_amount: await total(bills().whereIn('status', UNPAID), 'grand_total - paid_total'),
      total_billed: await total(issued(), 'grand_total'),
      recent_bills: (await bills().orderBy('id', 'desc').limit(10)).map(toSummary),
      trend: await trend(db, garageId),
      jobs: await countJobs(db, garageId),
      low_stock: await listLowStock(db, garageId),
    });
  });
  return router;
}
