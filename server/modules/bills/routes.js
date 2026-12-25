import { Router } from 'express';
import { z } from 'zod';
import {
  idParam, isoDate, MAX_PRICE, optionalText, paging, paise, parse, stateCode, text, sortBy,
} from '../../lib/validate.js';
import { saveOnce } from '../../lib/save-once.js';
import { managers } from '../../middleware/auth.js';
import { billUpiLink, qrSvg } from '../../lib/upi.js';
import { listChanges } from './audit.js';
import { lineSchema } from './line-schema.js';
import {
  addPayment, cancelBill, createBill, deleteDraft, getBill, issueBill, listBills, setNextServiceDate, updateBill,
} from './service.js';
import { sendOnWhatsApp, sendPdf } from './sharing.js';

const id = z.number().int().positive();

const billSchema = (config) =>
  z.strictObject({
    customer_id: id,
    vehicle_id: id.nullable().default(null),
    supply_override: stateCode.default(null), // null uses the customer's state
    discount_type: z.enum(['none', 'amount', 'percent']).default('none'),
    discount_value: paise.default(0),
    notes: optionalText(1000).default(''),
    next_service_date: isoDate.nullable().default(null),
    lines: z.array(lineSchema(config)).max(200),
  });

const listSchema = z.object({
  q: optionalText().optional(),
  status: z.enum(['draft', 'pending', 'partially_paid', 'paid', 'cancelled']).optional(),
  customer_id: z.coerce.number().int().positive().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  ...paging,
  sort: sortBy('bill_date', 'customer_name', 'vehicle_reg_no', 'status', 'grand_total'),
});
const paymentSchema = z.strictObject({
  amount: z.number().int().min(1, 'must be more than zero').max(2 * MAX_PRICE),
  method: z.enum(['cash', 'upi', 'card', 'bank', 'other']),
  paid_date: isoDate.optional(),
});
const nextServiceSchema = z.strictObject({ next_service_date: isoDate.nullable() });
const cancelSchema = z.strictObject({ reason: text(300) });

export function billRoutes({ db, config, sender, heavy }) {
  const router = Router();
  const schema = billSchema(config);

  router.get('/', async (req, res) => {
    res.json(await listBills(db, req.ctx.garageId, parse(listSchema, req.query)));
  });
  router.post('/', async (req, res) => {
    const input = parse(schema, req.body);
    const { record, repeated } = await saveOnce(
      db, req, 'bill', (trx) => createBill(trx, req.ctx, input), (trx, id) => getBill(trx, req.ctx.garageId, id)
    );
    res.status(201).json({ bill: record, repeated });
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
  router.patch('/:id/next-service', managers, async (req, res) => {
    const { next_service_date } = parse(nextServiceSchema, req.body);
    res.json({ bill: await setNextServiceDate(db, req.ctx, idParam(req), next_service_date) });
  });
  router.post('/:id/cancel', managers, async (req, res) => {
    const { reason } = parse(cancelSchema, req.body);
    res.json({ bill: await cancelBill(db, req.ctx, idParam(req), reason) });
  });
  router.get('/:id/pdf', heavy, async (req, res) => {
    await sendPdf(res, db, req.ctx.garageId, await getBill(db, req.ctx.garageId, idParam(req)));
  });
  router.get('/:id/upi', async (req, res) => {
    const link = await billUpiLink(
      db, req.ctx.garageId, await getBill(db, req.ctx.garageId, idParam(req))
    );
    res.json({ upi: link && { link, qr: await qrSvg(link) } });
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
