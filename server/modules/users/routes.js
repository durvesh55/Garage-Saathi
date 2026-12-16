import { Router } from 'express';
import { z } from 'zod';
import { idParam, paise, parse, text } from '../../lib/validate.js';
import { method, money } from '../money/routes.js';
import { ownerOnly } from '../../middleware/auth.js';
import { email, password } from '../auth/routes.js';
import { createUser, listSignIns, listUsers, paySalary, updateUser } from './service.js';

const role = z.enum(['owner', 'manager', 'technician']);
const createSchema = z.strictObject({ name: text(), email, password, role });
const updateSchema = z
  .strictObject({ name: text(), password, role, active: z.boolean(), salary: paise })
  .partial();
const salarySchema = z.strictObject({ amount: money, method });

export function userRoutes({ db, config }) {
  const router = Router();
  router.use(ownerOnly);

  router.get('/', async (req, res) => {
    res.json({ users: await listUsers(db, req.ctx.garageId) });
  });
  router.get('/sign-ins', async (req, res) => {
    res.json({ sign_ins: await listSignIns(db, req.ctx.garageId) });
  });
  router.post('/', async (req, res) => {
    const input = parse(createSchema, req.body);
    res.status(201).json({ user: await createUser(db, config, req.ctx, input) });
  });
  router.post('/:id/salary', async (req, res) => {
    await paySalary(db, req.ctx, idParam(req), parse(salarySchema, req.body));
    res.status(204).end();
  });
  router.patch('/:id', async (req, res) => {
    const input = parse(updateSchema, req.body);
    res.json({ user: await updateUser(db, config, req.ctx, idParam(req), input) });
  });
  return router;
}
