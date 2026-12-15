import { z } from 'zod';
import { isRealDate } from '../../shared/dates.js';
import { isStateCode, isValidGstin } from '../../shared/gstin.js';
import { normalizeIndianMobile } from '../../shared/phone.js';
import { invalid, invalidField } from './errors.js';

/** Parses `data`, or throws a 400 that names each bad field. */
export function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;

  const fields = {};
  for (const issue of result.error.issues) {
    fields[issue.path.join('.') || 'body'] ??= issue.message;
  }
  const summary = Object.entries(fields)
    .map(([key, message]) => (key === 'body' ? message : `${key}: ${message}`))
    .join('; ');
  throw invalid(summary, fields);
}

export const text = (max = 120) => z.string().trim().min(1, 'is required').max(max);
export const optionalText = (max = 120) => z.string().trim().max(max);

export const MAX_PRICE = 1_000_000_000; // 1 crore rupees
export const MAX_QTY = 100_000_000; // 1 lakh units
export const paise = z.number().int('must be a whole number of paise').min(0).max(MAX_PRICE);

// Four characters at most keeps GS/26-27/00001 inside GST's 16 characters.
export const billPrefix = z.string().trim().toUpperCase()
  .regex(/^[A-Z0-9]{1,4}$/, 'must be 1 to 4 letters or digits');

export const isoDate = z.string().refine(isRealDate, 'must be a date like 2026-12-31');

export const mobile = z.string().transform((value, ctx) => {
  const normalized = normalizeIndianMobile(value);
  if (normalized) return normalized;
  ctx.addIssue({ code: 'custom', message: 'must be a 10-digit Indian mobile number' });
  return z.NEVER;
});

// Empty text from a form field means "not set".
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const gstin = z.preprocess(
  emptyToNull,
  z.string().trim().toUpperCase().refine(isValidGstin, 'is not a valid GSTIN').nullable()
);
export const stateCode = z.preprocess(
  emptyToNull,
  z.string().refine(isStateCode, 'must be a GST state code such as 27').nullable()
);
export const hsnSac = z.preprocess(
  emptyToNull,
  z.string().trim().regex(/^\d{4,8}$/, 'must be 4 to 8 digits').nullable()
);
export const gstRate = (config) =>
  z.number().refine((rate) => config.gstRates.includes(rate), {
    message: `must be one of ${config.gstRates.join(', ')} (basis points)`,
  });

const idSchema = z.object({ id: z.coerce.number().int().positive() });
export const idParam = (req) => parse(idSchema, req.params).id;

/** Accepts any of the columns, or one with a minus in front for largest first. */
export const sortBy = (...columns) =>
  z.enum(columns.flatMap((column) => [column, `-${column}`])).optional();

export const queryFlag = z.enum(['true', 'false']).transform((value) => value === 'true');
export const paging = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};

/** Fills in the state from the GSTIN, and rejects a pair that disagrees. */
export function reconcileState({ gstin: number, state_code }) {
  if (!number) return state_code ?? null;
  const fromGstin = number.slice(0, 2);
  if (state_code && state_code !== fromGstin) {
    throw invalidField('state_code', 'does not match the GSTIN');
  }
  return fromGstin;
}
