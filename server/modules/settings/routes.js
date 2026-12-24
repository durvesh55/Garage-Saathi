import { Router } from 'express';
import { z } from 'zod';
import { isUpiId } from '../../../shared/upi.js';
import { invalidField } from '../../lib/errors.js';
import {
  billPrefix, gstin, gstRate, MAX_QTY, optionalText, parse, reconcileState, stateCode, text,
} from '../../lib/validate.js';
import { ownerOnly } from '../../middleware/auth.js';

const FIELDS = [
  'name', 'address', 'phone', 'gstin', 'state_code',
  'default_gst_rate', 'low_stock_default', 'bill_prefix', 'upi_id',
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
    bill_prefix: billPrefix,
    upi_id: z.string().trim().refine((id) => id === '' || isUpiId(id), 'must look like name@bank')
      .transform((id) => id || null).nullable().default(null),
  });

export function settingsRoutes({ db, config, whatsappLogin = false }) {
  const router = Router();
  const schema = settingsSchema(config);

  const send = async (req, res) => {
    const settings = await db('garages').where({ id: req.ctx.garageId }).first(FIELDS);
    res.json({
      branch_id: req.ctx.garageId, settings, gst_rates: config.gstRates, ai_helper: config.aiHelper, demo: config.demo,
      whatsapp_login: whatsappLogin,
    });
  };

  router.get('/', send);
  router.put('/', ownerOnly, async (req, res) => {
    const input = parse(schema, req.body);
    input.state_code = reconcileState(input);
    const { org_id } = await db('garages').where({ id: req.ctx.garageId }).first('org_id');
    const clash = await db('garages')
      .where({ org_id, bill_prefix: input.bill_prefix }).whereNot({ id: req.ctx.garageId }).first('name');
    if (clash) throw invalidField('bill_prefix', `is already used by ${clash.name}`);
    await db('garages').where({ id: req.ctx.garageId }).update(input);
    await send(req, res);
  });
  return router;
}
