import { useState } from 'preact/hooks';
import { Empty, Loaded, Page, Pager, StatusTag } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money, showDate, STATUS } from '../lib/format.js';
import { useDebounced, useLoad } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

export const BillList = ({ bills }) => (
  <ul class="list card">
    {bills.map((bill) => (
      <li key={bill.id}>
        <a class="grow" href={`#/bills/${bill.id}`}>
          <strong>{bill.customer_name}</strong> <StatusTag status={bill.status} />
          <div class="sub">
            {[bill.bill_no, bill.vehicle_reg_no, showDate(bill.bill_date ?? bill.created_at)].filter(Boolean).join(' · ')}
          </div>
        </a>
        <div class="amount">
          {money(bill.grand_total)}
          {bill.status === 'partially_paid' && <div class="sub">{money(bill.balance)} due</div>}
        </div>
      </li>
    ))}
  </ul>
);

export function Bills({ status }) {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(text.trim());
  const state = useLoad(() => api.get('/bills', { q, status, page }), [q, status, page]);
  return (
    <Page title="Bills" actions={<a class="button primary" href="#/bills/new">New bill</a>}>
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
          ? <><BillList bills={data.bills} /><Pager data={data} onPage={setPage} /></>
          : <Empty>{q || status ? 'No bills match.' : 'No bills yet.'}</Empty>}
      </Loaded>
    </Page>
  );
}
