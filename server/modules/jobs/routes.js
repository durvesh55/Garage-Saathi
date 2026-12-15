import { Router } from 'express';
import { z } from 'zod';
import { idParam, isoDate, optionalText, paging, parse, sortBy } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { lineSchema } from '../bills/line-schema.js';
import {
  billJob, countJobs, createJob, getJob, JOB_STATUSES, listJobs, messageCustomer, recordDecision,
  setJobStatus, updateJob,
} from './service.js';

const id = z.number().int().positive();
const jobSchema = (config) =>
  z.strictObject({
    customer_id: id,
    vehicle_id: id,
    odometer: z.number().int().min(0).max(9_999_999).nullable().default(null),
    complaint: optionalText(1000).default(''),
    notes: optionalText(1000).default(''),
    promised_date: isoDate.nullable().default(null),
    assigned_to: id.nullable().default(null),
    lines: z.array(lineSchema(config)).max(200).default([]),
  });
const queryId = z.coerce.number().int().positive().optional();
const listSchema = z.object({
  q: optionalText().optional(),
  status: z.enum(['active', ...JOB_STATUSES]).optional(),
  assigned_to: queryId,
  vehicle_id: queryId,
  ...paging,
  sort: sortBy('job_no', 'customer_name', 'vehicle_reg_no', 'status', 'promised_date', 'grand_total'),
});
const statusSchema = z.strictObject({ status: z.enum(JOB_STATUSES) });
const decisionSchema = z.strictObject({ decision: z.enum(['approved', 'declined']) });
const messageSchema = z.strictObject({ kind: z.enum(['estimate', 'ready']) });

export function jobRoutes({ db, config, sender }) {
  const router = Router();
  const schema = jobSchema(config);

  router.get('/', async (req, res) => {
    res.json({
      ...(await listJobs(db, req.ctx.garageId, parse(listSchema, req.query))),
      counts: await countJobs(db, req.ctx.garageId),
    });
  });
  // Names only, so technicians can assign work without seeing staff accounts.
  router.get('/staff', async (req, res) => {
    const staff = await db('users')
      .where({ garage_id: req.ctx.garageId, active: true }).orderBy('name').select('id', 'name', 'role');
    res.json({ staff });
  });
  router.post('/', async (req, res) => {
    res.status(201).json({ job: await createJob(db, req.ctx, parse(schema, req.body)) });
  });
  router.get('/:id', async (req, res) => {
    res.json({ job: await getJob(db, req.ctx.garageId, idParam(req)) });
  });
  router.put('/:id', async (req, res) => {
    const input = parse(schema, req.body);
    res.json({ job: await updateJob(db, req.ctx, idParam(req), input) });
  });
  router.post('/:id/status', async (req, res) => {
    const { status } = parse(statusSchema, req.body);
    res.json({ job: await setJobStatus(db, req.ctx, idParam(req), status) });
  });
  router.post('/:id/decision', managers, async (req, res) => {
    const { decision } = parse(decisionSchema, req.body);
    res.json({ job: await recordDecision(db, req.ctx, idParam(req), decision) });
  });
  router.post('/:id/bill', async (req, res) => {
    res.status(201).json({ bill: await billJob(db, req.ctx, idParam(req)) });
  });
  router.post('/:id/whatsapp', managers, async (req, res) => {
    const { kind } = parse(messageSchema, req.body);
    res.json(await messageCustomer(db, config, sender, req.ctx, idParam(req), kind));
  });
  return router;
}
