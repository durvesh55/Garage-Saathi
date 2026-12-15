import { Router } from 'express';
import { z } from 'zod';
import { istDate } from '../../../shared/dates.js';
import { paiseToDecimal as rupees } from '../../../shared/money.js';
import { invalidField } from '../../lib/errors.js';
import { isoDate, parse } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { toCsv } from './csv.js';
import { dailyRevenue, gstSummary, pendingPayments } from './service.js';

const querySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

// `from` is each report's start date when the request gives none.
const monthStart = () => `${istDate().slice(0, 7)}-01`;
const REPORTS = {
  'daily-revenue': {
    load: dailyRevenue,
    from: monthStart,
    columns: [
      ['Date', 'date'], ['Bills', 'bills'], ['Taxable value', 'taxable', rupees],
      ['GST', 'tax', rupees], ['Billed', 'billed', rupees], ['Collected', 'collected', rupees],
    ],
  },
  pending: {
    load: pendingPayments,
    from: () => '2000-01-01', // old unpaid bills matter most, so never hide them
    columns: [
      ['Bill no', 'bill_no'], ['Date', 'bill_date'], ['Days pending', 'days_pending'],
      ['Customer', 'customer_name'], ['WhatsApp', 'whatsapp'], ['Vehicle', 'vehicle_reg_no'],
      ['Total', 'grand_total', rupees], ['Paid', 'paid_total', rupees], ['Balance', 'balance', rupees],
    ],
  },
  'gst-summary': {
    load: gstSummary,
    from: monthStart,
    columns: [
      ['GST rate %', 'gst_rate', (rate) => rate / 100], ['Taxable value', 'taxable', rupees],
      ['CGST', 'cgst', rupees], ['SGST', 'sgst', rupees], ['IGST', 'igst', rupees],
      ['Total tax', 'total_tax', rupees],
    ],
  },
};

export function reportRoutes({ db }) {
  const router = Router();
  router.use(managers);

  for (const [name, report] of Object.entries(REPORTS)) {
    router.get(`/${name}`, async (req, res) => {
      const query = parse(querySchema, req.query);
      const range = { from: query.from ?? report.from(), to: query.to ?? istDate() };
      if (range.from > range.to) throw invalidField('from', 'must be on or before the end date');

      const rows = await report.load(db, req.ctx.garageId, range);
      if (query.format === 'json') return res.json({ ...range, rows });
      res
        .type('text/csv')
        .attachment(`${name}-${range.from}-to-${range.to}.csv`)
        .send(toCsv(report.columns, rows));
    });
  }
  return router;
}
