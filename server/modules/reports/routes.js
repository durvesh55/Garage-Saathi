import { Router } from 'express';
import { z } from 'zod';
import { istDate } from '../../../shared/dates.js';
import { paiseToDecimal as rupees } from '../../../shared/money.js';
import { invalidField } from '../../lib/errors.js';
import { isoDate, parse } from '../../lib/validate.js';
import { managers } from '../../middleware/auth.js';
import { hsnSummary, paymentsReceived, salesRegister } from './accounting.js';
import { toCsv } from './csv.js';
import { dailyRevenue, gstSummary, pendingPayments } from './service.js';
import { tallyXml } from './tally.js';
import { feedbackReport, jobReport, stockReport, vehicleReport } from './workshop.js';

const querySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

// `from` is each report's start date when the request gives none.
const monthStart = () => `${istDate().slice(0, 7)}-01`;
const percent = (rate) => rate / 100;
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
  'sales-register': {
    load: salesRegister,
    from: monthStart,
    columns: [
      ['Bill no', 'bill_no'], ['Date', 'bill_date'], ['Customer', 'customer_name'],
      ['Customer GSTIN', 'customer_gstin'], ['Type', 'supply_type'], ['Place of supply', 'place_of_supply'],
      ['GST rate %', 'gst_rate', percent], ['Taxable value', 'taxable', rupees], ['CGST', 'cgst', rupees],
      ['SGST', 'sgst', rupees], ['IGST', 'igst', rupees], ['Bill total', 'grand_total', rupees],
    ],
  },
  'hsn-summary': {
    load: hsnSummary,
    from: monthStart,
    columns: [
      ['HSN/SAC', 'hsn_sac'], ['Unit', 'unit'], ['Quantity', 'qty', (qty) => qty / 1000],
      ['GST rate %', 'gst_rate', percent], ['Taxable value', 'taxable', rupees],
      ['CGST', 'cgst', rupees], ['SGST', 'sgst', rupees], ['IGST', 'igst', rupees],
    ],
  },
  payments: {
    load: paymentsReceived,
    from: monthStart,
    columns: [
      ['Date', 'paid_date'], ['Bill no', 'bill_no'], ['Customer', 'customer_name'],
      ['Method', 'method'], ['Amount', 'amount', rupees],
    ],
  },
  stock: {
    load: stockReport,
    from: monthStart,
    columns: [
      ['Part', 'name'], ['Unit', 'unit'], ['In stock', 'stock_qty', (q) => q / 1000],
      ['Bought', 'bought', (q) => q / 1000], ['Used', 'used', (q) => q / 1000],
      ['Selling value', 'value', rupees],
    ],
  },
  jobs: {
    load: jobReport,
    from: monthStart,
    columns: [
      ['Job no', 'job_no'], ['Date', 'date'], ['Vehicle', 'vehicle_reg_no'], ['Customer', 'customer_name'],
      ['Status', 'status'], ['Given to', 'assigned_name'], ['Total', 'grand_total', rupees],
    ],
  },
  vehicles: {
    load: vehicleReport,
    from: () => '2000-01-01',
    columns: [
      ['Vehicle', 'vehicle_reg_no'], ['Customer', 'customer_name'], ['Visits', 'visits'],
      ['Last visit', 'last_visit'], ['Billed', 'billed', rupees], ['Due', 'due', rupees],
    ],
  },
  feedback: {
    load: feedbackReport,
    from: monthStart,
    columns: [
      ['Date', 'date'], ['Bill no', 'bill_no'], ['Customer', 'customer_name'],
      ['Rating', 'rating'], ['Comment', 'comment'],
    ],
  },
  'gst-summary': {
    load: gstSummary,
    from: monthStart,
    columns: [
      ['GST rate %', 'gst_rate', percent], ['Taxable value', 'taxable', rupees],
      ['CGST', 'cgst', rupees], ['SGST', 'sgst', rupees], ['IGST', 'igst', rupees],
      ['Total tax', 'total_tax', rupees],
    ],
  },
};

const MAX_DAYS = 400; // a financial year with room to spare

function dateRange(query, defaultFrom) {
  const range = { from: query.from ?? defaultFrom(), to: query.to ?? istDate() };
  if (range.from > range.to) throw invalidField('from', 'must be on or before the end date');
  // Only a start date typed in by the person is limited. The pending report starts long ago on its own.
  if (query.from && (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 > MAX_DAYS) {
    throw invalidField('from', `cannot be more than ${MAX_DAYS} days before the end date`);
  }
  return range;
}

export function reportRoutes({ db, heavy }) {
  const router = Router();
  router.use(managers, heavy);

  for (const [name, report] of Object.entries(REPORTS)) {
    router.get(`/${name}`, async (req, res) => {
      const query = parse(querySchema, req.query);
      const range = dateRange(query, report.from);
      const rows = await report.load(db, req.ctx.garageId, range);
      if (query.format === 'json') return res.json({ ...range, rows });
      res
        .type('text/csv')
        .attachment(`${name}-${range.from}-to-${range.to}.csv`)
        .send(toCsv(report.columns, rows));
    });
  }
  router.get('/tally', async (req, res) => {
    const range = dateRange(parse(querySchema, req.query), monthStart);
    res
      .type('application/xml')
      .attachment(`tally-${range.from}-to-${range.to}.xml`)
      .send(await tallyXml(db, req.ctx.garageId, range));
  });
  return router;
}
