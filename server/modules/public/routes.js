import { Router } from 'express';
import { z } from 'zod';
import { billUpiLink, qrSvg } from '../../lib/upi.js';
import { optionalText, parse } from '../../lib/validate.js';
import { appointmentSchema } from '../appointments/routes.js';
import { garageForBooking, requestAppointment } from '../appointments/service.js';
import { addFeedback, getRating } from '../bills/feedback.js';
import { getBillByToken } from '../bills/sharing.js';
import { decideEstimate, getPublicEstimate, getTracking, streamPublicPhoto } from '../jobs/service.js';

const feedbackSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: optionalText(500).default(''),
});

const decisionSchema = z.strictObject({
  decision: z.enum(['approved', 'declined']),
  version: z.number().int().positive(),
});

/** What customers can reach from their links, without signing in. */
export function publicRoutes({ db, config, publicLimit }) {
  const router = Router();
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' });
    next();
  });
  router.use(publicLimit);

  router.get('/bills/:token', async (req, res) => {
    const { garageId, bill } = await getBillByToken(db, config, req.params.token);
    const link = await billUpiLink(db, garageId, bill);
    const { name, address, phone } = bill.garage;
    res.json({
      bill: {
        garage: { name, address, phone },
        customer_name: bill.customer.name,
        vehicle_reg_no: bill.vehicle_reg_no,
        bill_no: bill.bill_no,
        bill_date: bill.bill_date,
        status: bill.status,
        lines: bill.lines.map(({ name: item, type, qty, unit, unit_price, gross }) => ({
          name: item, type, qty, unit, unit_price, gross,
        })),
        ...Object.fromEntries([
          'subtotal', 'discount_amount', 'taxable', 'cgst', 'sgst', 'igst', 'round_off',
          'grand_total', 'paid_total', 'balance', 'gst_applied', 'inter_state',
        ].map((key) => [key, bill[key]])),
      },
      upi: link && { link, qr: await qrSvg(link) },
      rating: await getRating(db, bill.id),
    });
  });
  router.post('/bills/:token/feedback', async (req, res) => {
    await addFeedback(db, config, req.params.token, parse(feedbackSchema, req.body));
    res.status(204).end();
  });
  router.get('/track/:token', async (req, res) => {
    res.json({ job: await getTracking(db, config, req.params.token) });
  });
  router.get('/book/:token', async (req, res) => {
    const { id, ...garage } = await garageForBooking(db, req.params.token);
    res.json({ garage });
  });
  router.post('/book/:token', async (req, res) => {
    await requestAppointment(db, req.params.token, parse(appointmentSchema, req.body));
    res.status(204).end();
  });
  router.get('/estimates/:token', async (req, res) => {
    res.json({ estimate: await getPublicEstimate(db, config, req.params.token) });
  });
  router.get('/estimates/:token/photos/:photoId', async (req, res) => {
    const { photoId } = parse(z.object({ photoId: z.coerce.number().int().positive() }), req.params);
    await streamPublicPhoto(res, db, config, req.params.token, photoId);
  });
  router.post('/estimates/:token', async (req, res) => {
    const input = parse(decisionSchema, req.body);
    res.json({ estimate: await decideEstimate(db, config, req.params.token, input) });
  });
  return router;
}
