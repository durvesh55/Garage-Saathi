import { Router } from 'express';
import { z } from 'zod';
import {
  gstin, idParam, mobile, optionalText, paging, parse, stateCode, text,
} from '../../lib/validate.js';
import { saveOnce } from '../../lib/save-once.js';
import { managers } from '../../middleware/auth.js';
import {
  addVehicle, createCustomer, deleteCustomer, deleteVehicle, getCustomer, getVehicle, listCustomers,
  updateCustomer, updateVehicle, vehicleHistory, walkInCustomer,
} from './service.js';

// "mh 12-ab 1234" and "MH12AB1234" are the same vehicle.
const regNo = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{4,12}$/, 'must be a registration number like MH12AB1234'));

const vehicleSchema = z.strictObject({
  reg_no: regNo,
  make: optionalText(60).default(''),
  model: optionalText(60).default(''),
});
const vehicleUpdateSchema = z
  .strictObject({ reg_no: regNo, make: optionalText(60), model: optionalText(60) })
  .partial();

const createSchema = z.strictObject({
  name: text(),
  whatsapp: mobile,
  gstin: gstin.default(null),
  state_code: stateCode.default(null),
  vehicles: z.array(vehicleSchema).max(50).default([]),
});
const updateSchema = z
  .strictObject({ name: text(), whatsapp: mobile, gstin, state_code: stateCode })
  .partial();
const listSchema = z.object({ q: optionalText().optional(), ...paging });

export function customerRoutes({ db }) {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json(await listCustomers(db, req.ctx.garageId, parse(listSchema, req.query)));
  });
  router.post('/', async (req, res) => {
    const input = parse(createSchema, req.body);
    const { record, repeated } = await saveOnce(
      db, req, 'customer', (trx) => createCustomer(trx, req.ctx, input), (trx, id) => getCustomer(trx, req.ctx.garageId, id)
    );
    res.status(201).json({ customer: record, repeated });
  });
  router.post('/walk-in', async (req, res) => {
    res.json({ customer: await walkInCustomer(db, req.ctx) });
  });
  router.get('/:id', async (req, res) => {
    res.json({ customer: await getCustomer(db, req.ctx.garageId, idParam(req)) });
  });
  router.patch('/:id', async (req, res) => {
    const input = parse(updateSchema, req.body);
    res.json({ customer: await updateCustomer(db, req.ctx, idParam(req), input) });
  });
  router.delete('/:id', managers, async (req, res) => {
    await deleteCustomer(db, req.ctx, idParam(req));
    res.status(204).end();
  });
  router.post('/:id/vehicles', async (req, res) => {
    const input = parse(vehicleSchema, req.body);
    const customerId = idParam(req);
    const { record, repeated } = await saveOnce(
      db, req, 'vehicle', (trx) => addVehicle(trx, req.ctx, customerId, input), (trx, id) => getVehicle(trx, req.ctx.garageId, id)
    );
    res.status(201).json({ vehicle: record, repeated });
  });
  return router;
}

export function vehicleRoutes({ db }) {
  const router = Router();
  router.patch('/:id', async (req, res) => {
    const input = parse(vehicleUpdateSchema, req.body);
    res.json({ vehicle: await updateVehicle(db, req.ctx, idParam(req), input) });
  });
  router.delete('/:id', managers, async (req, res) => {
    await deleteVehicle(db, req.ctx, idParam(req));
    res.status(204).end();
  });
  router.get('/:id/history', async (req, res) => {
    res.json(await vehicleHistory(db, req.ctx.garageId, idParam(req)));
  });
  return router;
}
