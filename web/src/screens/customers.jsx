import { useState } from 'preact/hooks';
import { CustomerDialog } from '../components/customer-form.jsx';
import { DataTable } from '../components/data-table.jsx';
import { Icon } from '../components/icons.jsx';
import { Avatar, Empty, Loaded, Page, Pager } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money, showDate, showPhone, showRegNo } from '../lib/format.js';
import { useDebounced, useLoad } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

const COLUMNS = [
  { key: 'name', label: 'Customer', phone: 'title', show: (c) => <span class="named"><Avatar name={c.name} />{c.name}</span> },
  { key: 'phone', label: 'WhatsApp', show: (c) => showPhone(c.whatsapp) },
  { key: 'vehicles', label: 'Vehicles', show: (c) => c.vehicles.map((v) => showRegNo(v.reg_no)).join(', ') },
  { key: 'gstin', label: 'GSTIN', phone: 'off', show: (c) => c.gstin },
  { key: 'last', label: 'Last bill', phone: 'off', show: (c) => showDate(c.last_bill) },
  { key: 'owed', label: 'Owes', numeric: true, phone: 'end', show: (c) => (c.owed > 0 ? money(c.owed) : '') },
];

export function Customers() {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text.trim());
  const state = useLoad(() => api.get('/customers', { q, page }), [q, page]);
  return (
    <Page
      title="Customers"
      actions={<button class="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add customer</button>}
    >
      <div class="filters">
        <input
          type="search" aria-label="Search customers" placeholder="Name, phone or vehicle number"
          value={text} onInput={(e) => { setText(e.currentTarget.value); setPage(1); }}
        />
      </div>
      <Loaded state={state}>
        {(data) => data.customers.length ? (
          <>
            <DataTable label="Customers" columns={COLUMNS} rows={data.customers} href={(c) => `#/customers/${c.id}`} />
            <Pager data={data} onPage={setPage} />
          </>
        ) : (
          <Empty icon="people">{q ? `Nothing matches “${q}”.` : 'No customers yet.'}</Empty>
        )}
      </Loaded>
      {adding && (
        <CustomerDialog onClose={() => setAdding(false)} onSaved={(customer) => navigate(`/customers/${customer.id}`)} />
      )}
    </Page>
  );
}
