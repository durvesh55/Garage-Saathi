import { Router } from 'express';
import { z } from 'zod';
import { idParam, isoDate, MAX_QTY, optionalText, paise, parse, text } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { method } from '../money/routes.js';
import { cancelOrder, createOrder, listOrders, receiveOrder } from './orders.js';
import { createPurchase, createSupplier, listPurchases, listSuppliers, voidPurchase } from './service.js';

const id = z.number().int().positive();
const supplierSchema = z.strictObject({ name: text(), phone: optionalText(20).default('') });
const purchaseSchema = z.strictObject({
  supplier_id: id.nullable().default(null),
  purchase_date: isoDate.optional(),
  lines: z.array(z.strictObject({
    item_id: id,
    qty: z.number().int().min(1, 'must be more than zero').max(MAX_QTY),
    cost: paise, // price paid for each unit
  })).min(1, 'add at least one part').max(100),
  paid: paise.default(0),
  method: method.default('cash'),
  note: optionalText(200).default(''),
});

const orderSchema = z.strictObject({
  supplier_id: id,
  lines: z.array(z.strictObject({
    item_id: id,
    qty: z.number().int().min(1, 'must be more than zero').max(MAX_QTY),
    cost: paise.default(0),
  })).min(1, 'add at least one part').max(100),
  note: optionalText(200).default(''),
});
const receiveSchema = purchaseSchema.omit({ supplier_id: true });

export function orderRoutes({ db }) {
  const router = Router();
  router.use(managers);
  router.get('/', async (req, res) => res.json({ orders: await listOrders(db, req.ctx.garageId) }));
  router.post('/', async (req, res) => {
    res.status(201).json(await createOrder(db, req.ctx, parse(orderSchema, req.body)));
  });
  router.post('/:id/receive', async (req, res) => {
    res.status(201).json(await receiveOrder(db, req.ctx, idParam(req), parse(receiveSchema, req.body)));
  });
  router.post('/:id/cancel', async (req, res) => {
    await cancelOrder(db, req.ctx, idParam(req));
    res.status(204).end();
  });
  return router;
}

export function supplierRoutes({ db }) {
  const router = Router();
  router.use(managers);
  router.get('/', async (req, res) => res.json({ suppliers: await listSuppliers(db, req.ctx.garageId) }));
  router.post('/', async (req, res) => {
    res.status(201).json({ supplier: await createSupplier(db, req.ctx, parse(supplierSchema, req.body)) });
  });
  return router;
}

export function purchaseRoutes({ db }) {
  const router = Router();
  router.use(managers);
  router.get('/', async (req, res) => res.json({ purchases: await listPurchases(db, req.ctx.garageId) }));
  router.post('/', async (req, res) => {
    res.status(201).json(await createPurchase(db, req.ctx, parse(purchaseSchema, req.body)));
  });
  router.post('/:id/void', async (req, res) => {
    await voidPurchase(db, req.ctx, idParam(req));
    res.status(204).end();
  });
  return router;
}
