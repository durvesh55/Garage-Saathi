import { Router } from 'express';
import { z } from 'zod';
import {
  gstRate, hsnSac, idParam, MAX_QTY, optionalText, paging, paise, parse, queryFlag, text, sortBy,
} from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import {
  adjustStock, createItem, getItem, listItems, listLowStock, updateItem,
} from './service.js';

const type = z.enum(['part', 'labour']);
const listSchema = z.object({
  q: optionalText().optional(),
  type: type.optional(),
  category: optionalText().optional(),
  include_inactive: queryFlag.optional(),
  ...paging,
  sort: sortBy('name', 'category', 'unit_price', 'stock_qty'),
});
const stockSchema = z.strictObject({
  change: z.number().int().min(-MAX_QTY).max(MAX_QTY).refine((n) => n !== 0, 'cannot be zero'),
  note: optionalText(200).default(''),
});

export function itemRoutes({ db, config }) {
  const router = Router();

  const editable = {
    name: text(),
    category: optionalText(),
    hsn_sac: hsnSac,
    unit: text(12),
    unit_price: paise,
    gst_rate: gstRate(config),
    track_stock: z.boolean(),
    low_stock_threshold: z.number().int().min(0).max(MAX_QTY).nullable(),
  };
  const createSchema = z.strictObject({
    ...editable,
    type,
    category: editable.category.default(''),
    hsn_sac: hsnSac.default(null),
    unit: editable.unit.default('pc'),
    track_stock: editable.track_stock.default(false),
    low_stock_threshold: editable.low_stock_threshold.default(null),
    stock_qty: z.number().int().min(0).max(MAX_QTY).default(0),
  });
  // Type is fixed, and stock only changes through POST /:id/stock so that
  // every change has a recorded reason.
  const updateSchema = z.strictObject({ ...editable, active: z.boolean() }).partial();

  router.get('/', async (req, res) => {
    res.json(await listItems(db, req.ctx.garageId, parse(listSchema, req.query)));
  });
  router.get('/low-stock', async (req, res) => {
    res.json({ items: await listLowStock(db, req.ctx.garageId) });
  });
  router.get('/:id', async (req, res) => {
    res.json({ item: await getItem(db, req.ctx.garageId, idParam(req)) });
  });
  router.post('/', managers, async (req, res) => {
    const input = parse(createSchema, req.body);
    res.status(201).json({ item: await createItem(db, req.ctx, input) });
  });
  router.patch('/:id', managers, async (req, res) => {
    const input = parse(updateSchema, req.body);
    res.json({ item: await updateItem(db, req.ctx, idParam(req), input) });
  });
  router.post('/:id/stock', managers, async (req, res) => {
    const input = parse(stockSchema, req.body);
    res.json({ item: await adjustStock(db, req.ctx, idParam(req), input) });
  });
  return router;
}
