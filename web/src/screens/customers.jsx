import { useState } from 'preact/hooks';
import { CustomerDialog } from '../components/customer-form.jsx';
import { Empty, Loaded, Page, Pager, Plate } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { showPhone } from '../lib/format.js';
import { useDebounced, useLoad } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

export function Customers() {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text.trim());
  const state = useLoad(() => api.get('/customers', { q, page }), [q, page]);
  return (
    <Page title="Customers" actions={<button class="primary" onClick={() => setAdding(true)}>Add customer</button>}>
      <div class="filters">
        <input
          type="search" aria-label="Search customers" placeholder="Name, phone or vehicle number"
          value={text} onInput={(e) => { setText(e.currentTarget.value); setPage(1); }}
        />
      </div>
      <Loaded state={state}>
        {(data) => data.customers.length ? (
          <>
            <ul class="list card">
              {data.customers.map((customer) => (
                <li key={customer.id}>
                  <a class="grow" href={`#/customers/${customer.id}`}>
                    <strong>{customer.name}</strong>
                    <div class="sub">{showPhone(customer.whatsapp)}</div>
                  </a>
                  <div class="plates">{customer.vehicles.map((v) => <Plate key={v.id} regNo={v.reg_no} />)}</div>
                </li>
              ))}
            </ul>
            <Pager data={data} onPage={setPage} />
          </>
        ) : (
          <Empty>{q ? `Nothing matches “${q}”.` : 'No customers yet.'}</Empty>
        )}
      </Loaded>
      {adding && (
        <CustomerDialog onClose={() => setAdding(false)} onSaved={(customer) => navigate(`/customers/${customer.id}`)} />
      )}
    </Page>
  );
}
