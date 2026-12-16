import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { percentText, qtyText } from '../../../shared/decimal.js';
import { Icon } from '../components/icons.jsx';
import { Empty, Field, Loaded, Page } from '../components/ui.jsx';
import { api, toQuery } from '../lib/api.js';
import { JOB_STATUS, METHODS, money, showDate } from '../lib/format.js';
import { useLoad } from '../lib/hooks.js';

const text = (heading, key, show = String) => ({ heading, key, show });
const total = (heading, key, show = money) => ({ heading, key, show, numeric: true, sum: true });
const rate = { ...text('Rate', 'gst_rate', (value) => `${percentText(value)}%`), numeric: true };
const count = (heading, key, show = String) => ({ heading, key, show, numeric: true });

const REPORTS = {
  'daily-revenue': {
    label: 'Daily revenue',
    note: 'Billed counts bills by bill date. Collected counts payments by payment date.',
    columns: [
      text('Date', 'date', showDate), total('Bills', 'bills', String), total('Taxable', 'taxable'),
      total('GST', 'tax'), total('Billed', 'billed'), total('Collected', 'collected'),
    ],
  },
  pending: {
    label: 'Pending payments',
    note: 'Bills that still have money due. Leave the start date empty to include the oldest.',
    columns: [
      text('Bill', 'bill_no', (no, row) => <a href={`#/bills/${row.bill_id}`}>{no}</a>),
      text('Customer', 'customer_name'), text('Date', 'bill_date', showDate),
      { ...text('Days', 'days_pending'), numeric: true },
      total('Total', 'grand_total'), total('Paid', 'paid_total'), total('Due', 'balance'),
    ],
  },
  'sales-register': {
    label: 'Sales register',
    note: 'One row for each bill and GST rate, for your accountant and GST return.',
    columns: [
      text('Bill', 'bill_no', (no, row) => <a href={`#/bills/${row.bill_id}`}>{no}</a>),
      text('Date', 'bill_date', showDate), text('Customer', 'customer_name'),
      text('GSTIN', 'customer_gstin', (gstin) => gstin ?? ''), text('Type', 'supply_type'), rate,
      total('Taxable', 'taxable'), total('CGST', 'cgst'), total('SGST', 'sgst'), total('IGST', 'igst'),
    ],
  },
  'hsn-summary': {
    label: 'HSN summary',
    note: 'Quantity and tax by HSN or SAC code.',
    columns: [
      text('HSN/SAC', 'hsn_sac', (code) => code ?? 'Not set'),
      { ...text('Quantity', 'qty', (qty, row) => `${qtyText(qty)} ${row.unit}`), numeric: true }, rate,
      total('Taxable', 'taxable'), total('CGST', 'cgst'), total('SGST', 'sgst'), total('IGST', 'igst'),
    ],
  },
  payments: {
    label: 'Payments',
    note: 'Money received, by the date it came in.',
    columns: [
      text('Date', 'paid_date', showDate), text('Bill', 'bill_no'), text('Customer', 'customer_name'),
      text('Method', 'method', (method) => METHODS[method]), total('Amount', 'amount'),
    ],
  },
  stock: {
    label: 'Stock',
    note: 'Parts on the shelf now, and what came in and went out in these dates.',
    columns: [
      text('Part', 'name'), count('In stock', 'stock_qty', (qty, row) => `${qtyText(qty)} ${row.unit}`),
      count('Bought', 'bought', qtyText), count('Used', 'used', qtyText), total('Selling value', 'value'),
    ],
  },
  jobs: {
    label: 'Jobs',
    note: 'Job cards made in these dates.',
    columns: [
      text('No.', 'job_no', (no, row) => <a href={`#/jobs/${row.job_id}`}>{no}</a>),
      text('Date', 'date', showDate), text('Vehicle', 'vehicle_reg_no'), text('Customer', 'customer_name'),
      text('Status', 'status', (status) => JOB_STATUS[status]), text('Given to', 'assigned_name'),
      total('Total', 'grand_total'),
    ],
  },
  vehicles: {
    label: 'Vehicles',
    allTime: true,
    note: 'Visits and money for each vehicle, from its bills. The biggest come first.',
    columns: [
      text('Vehicle', 'vehicle_reg_no'), text('Customer', 'customer_name'), total('Visits', 'visits', String),
      text('Last visit', 'last_visit', showDate), total('Billed', 'billed'), total('Due', 'due'),
    ],
  },
  feedback: {
    label: 'Feedback',
    note: 'Ratings customers gave from their bill link.',
    columns: [
      text('Date', 'date', showDate), text('Bill', 'bill_no', (no, row) => <a href={`#/bills/${row.bill_id}`}>{no}</a>),
      text('Customer', 'customer_name'), count('Rating', 'rating', (rating) => `${rating} / 5`),
      text('Comment', 'comment'),
    ],
  },
  'gst-summary': {
    label: 'GST summary',
    note: 'Tax on issued bills by GST rate. Cancelled bills are left out.',
    columns: [
      text('Rate', 'gst_rate', (rate) => `${percentText(rate)}%`), total('Taxable', 'taxable'),
      total('CGST', 'cgst'), total('SGST', 'sgst'), total('IGST', 'igst'), total('Total tax', 'total_tax'),
    ],
  },
};

const thisMonth = () => `${istDate().slice(0, 7)}-01`;

export function Reports({ show }) {
  const [name, setName] = useState(REPORTS[show] ? show : 'daily-revenue');
  const [from, setFrom] = useState(() => (show === 'pending' || REPORTS[show]?.allTime ? '' : thisMonth()));
  const [to, setTo] = useState(istDate);
  const report = REPORTS[name];
  const state = useLoad(
    // Tagged with its report, so old rows are never drawn under new columns.
    async () => ({ ...(await api.get(`/reports/${name}`, { from, to })), name }),
    [name, from, to]
  );
  const ready = state.data && state.data.name !== name ? { ...state, data: null } : state;

  const choose = (next) => {
    setName(next);
    if (next === 'pending' || REPORTS[next].allTime) setFrom('');
    else if (!from) setFrom(thisMonth());
  };
  return (
    <Page
      title="Reports"
      actions={
        <>
          <a class="button" href={`/api/reports/tally${toQuery({ from, to })}`} download>
            <Icon name="download" />File for Tally
          </a>
          <a class="button primary" href={`/api/reports/${name}${toQuery({ from, to, format: 'csv' })}`} download>
            <Icon name="download" />Download CSV
          </a>
        </>
      }
    >
      <div class="segments" role="group" aria-label="Report">
        {Object.entries(REPORTS).map(([key, { label }]) => (
          <button key={key} aria-pressed={key === name} onClick={() => choose(key)}>{label}</button>
        ))}
      </div>
      <div class="filters dates">
        <Field label="From">
          <input type="date" value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
        </Field>
        <Field label="To">
          <input type="date" value={to} onChange={(e) => setTo(e.currentTarget.value)} />
        </Field>
      </div>
      <p class="sub">{report.note}</p>
      <Loaded state={ready}>
        {({ rows }) => rows.length
          ? <ReportTable columns={report.columns} rows={rows} />
          : <Empty icon="chart">Nothing in these dates.</Empty>}
      </Loaded>
    </Page>
  );
}

function ReportTable({ columns, rows }) {
  const className = (column) => (column.numeric ? 'num' : undefined);
  const footer = (column, i) => {
    if (column.sum) return column.show(rows.reduce((acc, row) => acc + row[column.key], 0));
    return i === 0 ? 'Total' : '';
  };
  return (
    <div class="table card report" tabIndex="0" role="region" aria-label="Report table">
      <table>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" class={className(c)}>{c.heading}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{columns.map((c) => <td key={c.key} class={className(c)}>{c.show(row[c.key], row)}</td>)}</tr>
          ))}
        </tbody>
        {columns.some((c) => c.sum) && (
          <tfoot>
            <tr>{columns.map((c, i) => <td key={c.key} class={className(c)}>{footer(c, i)}</td>)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
