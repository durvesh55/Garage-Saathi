import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../lib/errors.js';
import { billPrefix, optionalText, parse, text } from '../../lib/validate.js';
import { ownerOnly } from '../../middleware/auth.js';
import { SESSION_COOKIE, switchBranch } from '../auth/service.js';
import { createBranch, isSameOrg, listBranches } from './service.js';

const createSchema = z.strictObject({
  name: text(),
  address: optionalText(500).default(''),
  bill_prefix: billPrefix,
  copy_price_book: z.boolean().default(true),
});
const switchSchema = z.strictObject({ branch_id: z.number().int().positive() });

export function branchRoutes({ db }) {
  const router = Router();
  router.use(ownerOnly);

  const send = async (res, garageId) => res.json({ branches: await listBranches(db, garageId) });

  router.get('/', (req, res) => send(res, req.ctx.garageId));
  router.post('/', async (req, res) => {
    await createBranch(db, req.ctx, parse(createSchema, req.body));
    await send(res.status(201), req.ctx.garageId);
  });
  router.post('/switch', async (req, res) => {
    const { branch_id } = parse(switchSchema, req.body);
    if (!(await isSameOrg(db, req.ctx.garageId, branch_id))) throw notFound('Branch');
    await switchBranch(db, req.cookies[SESSION_COOKIE], branch_id);
    await send(res, branch_id);
  });
  return router;
}
