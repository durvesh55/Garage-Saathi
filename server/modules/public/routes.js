import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { billUpiLink, qrSvg } from '../../lib/upi.js';
import { parse } from '../../lib/validate.js';
import { getBillByToken } from '../bills/sharing.js';
import { decideEstimate, getPublicEstimate } from '../jobs/service.js';

const decisionSchema = z.strictObject({
  decision: z.enum(['approved', 'declined']),
  version: z.number().int().positive(),
});

/** What customers can reach from their links, without signing in. */
export function publicRoutes({ db, config }) {
  const router = Router();
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
    next();
  });
  router.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.publicRequestsPer15Min,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_requests', 'Too many requests. Try again in a few minutes.')),
  }));

  router.get('/bills/:token', async (req, res) => {
    const { garageId, bill } = await getBillByToken(db, req.params.token);
    const link = await billUpiLink(db, garageId, bill);
    const { name, address, phone } = bill.garage;
    res.json({
      bill: {
        garage: { name, address, phone },
        customer_name: bill.customer.name,
        vehicle_reg_no: bill.vehicle_reg_no,
        bill_no: bill.bill_no,
        bill_date: bill.bill_date,
        status: bill.status,
        lines: bill.lines.map(({ name: item, type, qty, unit, unit_price, gross }) => ({
          name: item, type, qty, unit, unit_price, gross,
        })),
        ...Object.fromEntries([
          'subtotal', 'discount_amount', 'taxable', 'cgst', 'sgst', 'igst', 'round_off',
          'grand_total', 'paid_total', 'balance', 'gst_applied', 'inter_state',
        ].map((key) => [key, bill[key]])),
      },
      upi: link && { link, qr: await qrSvg(link) },
    });
  });
  router.get('/estimates/:token', async (req, res) => {
    res.json({ estimate: await getPublicEstimate(db, req.params.token) });
  });
  router.post('/estimates/:token', async (req, res) => {
    const input = parse(decisionSchema, req.body);
    res.json({ estimate: await decideEstimate(db, req.params.token, input) });
  });
  return router;
}
