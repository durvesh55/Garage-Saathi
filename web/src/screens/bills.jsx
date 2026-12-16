import { useState } from 'preact/hooks';
import { DataTable, useSort } from '../components/data-table.jsx';
import { Icon } from '../components/icons.jsx';
import { Empty, ErrorBox, Loaded, Page, Pager, RegNo, StatusTag } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money, showDate, STATUS } from '../lib/format.js';
import { useAction, useDebounced, useLoad } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

const COLUMNS = [
  { key: 'no', label: 'Bill', nowrap: true, phone: 'off', show: (b) => b.bill_no ?? 'Draft' },
  { key: 'date', label: 'Date', sort: 'bill_date', descFirst: true, nowrap: true, show: (b) => showDate(b.bill_date ?? b.created_at) },
  { key: 'customer', label: 'Customer', sort: 'customer_name', phone: 'title', show: (b) => b.customer_name },
  { key: 'vehicle', label: 'Vehicle', sort: 'vehicle_reg_no', show: (b) => b.vehicle_reg_no && <RegNo regNo={b.vehicle_reg_no} /> },
  { key: 'status', label: 'Status', sort: 'status', phone: 'lead', show: (b) => <StatusTag status={b.status} /> },
  {
    key: 'due', label: 'Due', numeric: true, phone: 'off',
    show: (b) => (['pending', 'partially_paid'].includes(b.status) ? money(b.balance) : ''),
  },
  { key: 'total', label: 'Total', sort: 'grand_total', descFirst: true, numeric: true, phone: 'end', show: (b) => money(b.grand_total) },
];

export const BillTable = ({ bills, ...sorting }) => (
  <DataTable label="Bills" columns={COLUMNS} rows={bills} href={(bill) => `#/bills/${bill.id}`} {...sorting} />
);

export function Bills({ status }) {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useSort('', () => setPage(1));
  const q = useDebounced(text.trim());
  const state = useLoad(() => api.get('/bills', { q, status, page, sort }), [q, status, page, sort]);
  // Parts or a quick job sold to someone whose details are not wanted.
  const counterSale = useAction(async () => {
    const { customer } = await api.post('/customers/walk-in');
    navigate(`/bills/new?customer=${customer.id}`);
  });
  return (
    <Page
      title="Bills"
      actions={
        <>
          <button disabled={counterSale.busy} onClick={() => counterSale.run()}>Counter sale</button>
          <a class="button primary" href="#/bills/new"><Icon name="plus" />New bill</a>
        </>
      }
    >
      <ErrorBox error={counterSale.error} />
      <div class="filters">
        <input
          type="search" aria-label="Search bills" placeholder="Bill number, customer or vehicle"
          value={text} onInput={(e) => { setText(e.currentTarget.value); setPage(1); }}
        />
        <select
          aria-label="Status" value={status}
          onChange={(e) => {
            const { value } = e.currentTarget;
            setPage(1);
            navigate(value ? `/bills?status=${value}` : '/bills');
          }}
        >
          <option value="">All statuses</option>
          {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <Loaded state={state}>
        {(data) => data.bills.length
          ? <><BillTable bills={data.bills} sort={sort} onSort={setSort} /><Pager data={data} onPage={setPage} /></>
          : <Empty icon="bill">{q || status ? 'No bills match.' : 'No bills yet.'}</Empty>}
      </Loaded>
    </Page>
  );
}
