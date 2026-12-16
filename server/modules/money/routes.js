import { Router } from 'express';
import { z } from 'zod';
import { istDate } from '../../../shared/dates.js';
import { idParam, isoDate, MAX_PRICE, optionalText, parse, text } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { addEntry, dayBook, voidEntry } from './cashbook.js';

export const money = z.number().int().min(1, 'must be more than zero').max(2 * MAX_PRICE);
export const method = z.enum(['cash', 'upi', 'card', 'bank', 'other']);

const entrySchema = z.strictObject({
  direction: z.enum(['in', 'out']),
  amount: money,
  method,
  category: text(40),
  note: optionalText(200).default(''),
  supplier_id: z.number().int().positive().nullable().default(null),
  entry_date: isoDate.optional(),
});

export function cashbookRoutes({ db }) {
  const router = Router();
  router.use(managers);
  router.get('/', async (req, res) => {
    const { date = istDate() } = parse(z.object({ date: isoDate.optional() }), req.query);
    res.json(await dayBook(db, req.ctx.garageId, date));
  });
  router.post('/', async (req, res) => {
    const entry = parse(entrySchema, req.body);
    const id = await db.transaction((trx) => addEntry(trx, req.ctx, entry));
    res.status(201).json({ id });
  });
  router.post('/:id/void', async (req, res) => {
    await voidEntry(db, req.ctx, idParam(req));
    res.status(204).end();
  });
  return router;
}
