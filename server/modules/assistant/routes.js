import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { parse, text } from '../../lib/validate.js';
import { suggestLines } from './service.js';

const noteSchema = z.strictObject({ note: text(1000) });

export function assistantRoutes({ db, config, assistant }) {
  const router = Router();
  router.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.aiRequestsPer15Min,
    keyGenerator: (req) => `garage-${req.ctx.garageId}`, // each request costs money
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_requests', 'The AI helper has been used a lot. Try again in 15 minutes.')),
  }));

  router.post('/lines', async (req, res) => {
    const { note } = parse(noteSchema, req.body);
    if (!assistant) throw new AppError(503, 'ai_helper_off', 'The AI helper is turned off');
    res.json({ lines: await suggestLines(db, req.ctx.garageId, assistant, note) });
  });
  return router;
}
