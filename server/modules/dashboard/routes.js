import { Router } from 'express';
import { istDate } from '../../../shared/dates.js';
import { managers } from '../../middleware/auth.js';
import { toSummary } from '../bills/service.js';
import { listLowStock } from '../items/service.js';

const UNPAID = ['pending', 'partially_paid'];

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
      low_stock: await listLowStock(db, garageId),
    });
  });
  return router;
}
