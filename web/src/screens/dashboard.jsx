import { qtyText } from '../../../shared/decimal.js';
import { Empty, Loaded, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money } from '../lib/format.js';
import { useLoad } from '../lib/hooks.js';
import { BillList } from './bills.jsx';

export function Dashboard() {
  const state = useLoad(() => api.get('/dashboard'), []);
  return (
    <Page title="Home" actions={<a class="button primary" href="#/bills/new">New bill</a>}>
      <Loaded state={state}>
        {(data) => (
          <>
            <dl class="figures card">
              <div><dt>Billed today</dt><dd>{money(data.billed_today)}</dd></div>
              <div><dt>Pending</dt><dd>{money(data.pending_amount)}</dd></div>
              <div><dt>Total billed</dt><dd>{money(data.total_billed)}</dd></div>
            </dl>
            {data.low_stock.length > 0 && (
              <>
                <div class="section-head"><h2>Low stock</h2><a href="#/items">Price book</a></div>
                <ul class="list card">
                  {data.low_stock.map((item) => (
                    <li key={item.id}>
                      <span class="grow">{item.name}</span>
                      <span class={item.stock_qty <= 0 ? 'amount bad' : 'amount'}>
                        {qtyText(item.stock_qty)} {item.unit} left
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div class="section-head"><h2>Recent bills</h2><a href="#/bills">All bills</a></div>
            {data.recent_bills.length
              ? <BillList bills={data.recent_bills} />
              : <Empty>No bills yet. <a href="#/bills/new">Make the first one</a>.</Empty>}
          </>
        )}
      </Loaded>
    </Page>
  );
}
