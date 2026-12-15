import { Router } from 'express';
import { z } from 'zod';
import {
  gstin, gstRate, MAX_QTY, optionalText, parse, reconcileState, stateCode, text,
} from '../../lib/validate.js';
import { ownerOnly } from '../../middleware/auth.js';

const FIELDS = [
  'name', 'address', 'phone', 'gstin', 'state_code',
  'default_gst_rate', 'low_stock_default', 'bill_prefix',
];

const settingsSchema = (config) =>
  z.strictObject({
    name: text(),
    address: optionalText(500),
    // Garages may list a landline, so this is looser than a WhatsApp number.
    phone: z.string().trim().regex(/^(\+?[\d\s-]{6,20})?$/, 'must be a phone number'),
    gstin: gstin.default(null),
    state_code: stateCode.default(null),
    default_gst_rate: gstRate(config),
    low_stock_default: z.number().int().min(0).max(MAX_QTY),
    // Four characters at most keeps GS/26-27/00001 inside GST's 16 characters.
    bill_prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/, 'must be 1 to 4 letters or digits'),
  });

export function settingsRoutes({ db, config }) {
  const router = Router();
  const schema = settingsSchema(config);

  const send = async (req, res) => {
    const settings = await db('garages').where({ id: req.ctx.garageId }).first(FIELDS);
    res.json({ settings, gst_rates: config.gstRates });
  };

  router.get('/', send);
  router.put('/', ownerOnly, async (req, res) => {
    const input = parse(schema, req.body);
    input.state_code = reconcileState(input);
    await db('garages').where({ id: req.ctx.garageId }).update(input);
    await send(req, res);
  });
  return router;
}
