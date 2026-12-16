import { Router } from 'express';
import { z } from 'zod';
import { idParam, isoDate, mobile, optionalText, parse, text } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { addAppointment, bookingToken, listAppointments, setAppointmentStatus } from './service.js';

export const appointmentSchema = z.strictObject({
  name: text(60),
  phone: mobile,
  vehicle: optionalText(40).default(''),
  visit_date: isoDate,
  visit_time: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'must be a time like 10:30').default(''),
  note: optionalText(300).default(''),
});
const statusSchema = z.strictObject({ status: z.enum(['booked', 'done', 'cancelled']) });

export function appointmentRoutes({ db }) {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json({ appointments: await listAppointments(db, req.ctx.garageId) });
  });
  router.get('/booking-link', managers, async (req, res) => {
    res.json({ path: `/book/${await bookingToken(db, req.ctx.garageId)}` });
  });
  router.post('/', async (req, res) => {
    const input = parse(appointmentSchema, req.body);
    res.status(201).json({ appointment: await addAppointment(db, req.ctx.garageId, input) });
  });
  router.post('/:id/status', async (req, res) => {
    const { status } = parse(statusSchema, req.body);
    res.json({ appointment: await setAppointmentStatus(db, req.ctx.garageId, idParam(req), status) });
  });
  return router;
}
