import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { listReminders, sendReminder } from './service.js';

const sendSchema = z.strictObject({
  kind: z.enum(['service', 'unpaid']),
  bill_id: z.number().int().positive(),
});

export function reminderRoutes({ db, config, sender }) {
  const router = Router();
  router.use(managers);
  router.get('/', async (req, res) => {
    res.json(await listReminders(db, req.ctx.garageId));
  });
  router.post('/send', async (req, res) => {
    res.json(await sendReminder(db, config, sender, req.ctx, parse(sendSchema, req.body)));
  });
  return router;
}
