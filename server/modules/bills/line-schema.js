import { z } from 'zod';
import { gstRate, hsnSac, MAX_QTY, paise, text } from '../../lib/validate.js';

/** One part or labour line, as sent for both bills and job cards. */
export const lineSchema = (config) =>
  z
    .strictObject({
      item_id: z.number().int().positive().nullable().optional(),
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
