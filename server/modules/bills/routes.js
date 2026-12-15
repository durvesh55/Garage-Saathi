import { Router } from 'express';
import { z } from 'zod';
import {
  gstRate, hsnSac, idParam, isoDate, MAX_PRICE, MAX_QTY, optionalText, paging, paise, parse,
  stateCode, text,
} from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { listChanges } from './audit.js';
import {
  addPayment, cancelBill, createBill, deleteDraft, getBill, issueBill, listBills, updateBill,
} from './service.js';
import { sendOnWhatsApp, sendPdf } from './sharing.js';

const id = z.number().int().positive();

const lineSchema = (config) =>
  z
    .strictObject({
      item_id: id.nullable().optional(),
      type: z.enum(['part', 'labour']).optional(),
      name: text().optional(),
      hsn_sac: hsnSac.optional(),
      unit: text(12).optional(),
      qty: z.number().int().min(1, 'must be more than zero').max(MAX_QTY),
      unit_price: paise.optional(),
      gst_rate: gstRate(config).optional(),
    })
    .refine(
      (line) => line.item_id || (line.type && line.name && line.unit_price !== undefined),
      'needs an item_id, or a type, name and unit_price'
    );

const billSchema = (config) =>
  z.strictObject({
    customer_id: id,
    vehicle_id: id.nullable().default(null),
    supply_override: stateCode.default(null), // null uses the customer's state
    discount_type: z.enum(['none', 'amount', 'percent']).default('none'),
    discount_value: paise.default(0),
    notes: optionalText(1000).default(''),
    lines: z.array(lineSchema(config)).max(200),
  });

const listSchema = z.object({
  q: optionalText().optional(),
  status: z.enum(['draft', 'pending', 'partially_paid', 'paid', 'cancelled']).optional(),
  customer_id: z.coerce.number().int().positive().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  ...paging,
});
const paymentSchema = z.strictObject({
  amount: z.number().int().min(1, 'must be more than zero').max(2 * MAX_PRICE),
  method: z.enum(['cash', 'upi', 'card', 'bank', 'other']),
  paid_date: isoDate.optional(),
});
const cancelSchema = z.strictObject({ reason: text(300) });

export function billRoutes({ db, config, sender }) {
  const router = Router();
  const schema = billSchema(config);

  router.get('/', async (req, res) => {
    res.json(await listBills(db, req.ctx.garageId, parse(listSchema, req.query)));
  });
  router.post('/', async (req, res) => {
    res.status(201).json({ bill: await createBill(db, req.ctx, parse(schema, req.body)) });
  });
  router.get('/:id', async (req, res) => {
    res.json({ bill: await getBill(db, req.ctx.garageId, idParam(req)) });
  });
  router.put('/:id', async (req, res) => {
    const input = parse(schema, req.body);
    res.json({ bill: await updateBill(db, req.ctx, idParam(req), input) });
  });
  router.delete('/:id', async (req, res) => {
    await deleteDraft(db, req.ctx, idParam(req));
    res.status(204).end();
  });

  router.post('/:id/issue', managers, async (req, res) => {
    res.json(await issueBill(db, req.ctx, idParam(req)));
  });
  router.post('/:id/payments', managers, async (req, res) => {
    const input = parse(paymentSchema, req.body);
    res.status(201).json({ bill: await addPayment(db, req.ctx, idParam(req), input) });
  });
  router.post('/:id/cancel', managers, async (req, res) => {
    const { reason } = parse(cancelSchema, req.body);
    res.json({ bill: await cancelBill(db, req.ctx, idParam(req), reason) });
  });
  router.get('/:id/pdf', async (req, res) => {
    await sendPdf(res, await getBill(db, req.ctx.garageId, idParam(req)));
  });
  router.post('/:id/whatsapp', managers, async (req, res) => {
    res.json(await sendOnWhatsApp(db, config, sender, req.ctx, idParam(req)));
  });
  router.get('/:id/audit', managers, async (req, res) => {
    const billId = idParam(req);
    await getBill(db, req.ctx.garageId, billId);
    res.json({ changes: await listChanges(db, req.ctx.garageId, billId) });
  });
  return router;
}
