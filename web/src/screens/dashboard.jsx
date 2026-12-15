import { qtyText } from '../../../shared/decimal.js';
import { BarChart } from '../components/bar-chart.jsx';
import { Icon } from '../components/icons.jsx';
import { Empty, Loaded, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { JOB_STATUS, money } from '../lib/format.js';
import { useLoad, useSession } from '../lib/hooks.js';
import { BillList } from './bills.jsx';

export function Dashboard() {
  const { garage } = useSession();
  const state = useLoad(() => api.get('/dashboard'), []);
  return (
    <Page
      title={garage.name} full
      actions={
        <>
          <a class="button" href="#/bills/new">New bill</a>
          <a class="button primary" href="#/jobs/new"><Icon name="plus" />New job card</a>
        </>
      }
    >
      <Loaded state={state}>
        {(data) => (
          <>
            <dl class="figures">
              <div class="card hero"><dt>Billed today</dt><dd>{money(data.billed_today)}</dd></div>
              <div class="card"><dt>Customers owe you</dt><dd>{money(data.pending_amount)}</dd></div>
              <div class="card"><dt>Total billed</dt><dd>{money(data.total_billed)}</dd></div>
            </dl>
            <div class="two">
              <div class="stack">
                <section class="card pad">
                  <div class="section-head"><h2>In the garage now</h2><a href="#/jobs">All jobs</a></div>
                  <div class="stages">
                    {Object.entries(data.jobs).map(([status, count]) => (
                      <a key={status} href={`#/jobs?stage=${status}`}><strong>{count}</strong>{JOB_STATUS[status]}</a>
                    ))}
                  </div>
                </section>
                <section class="card pad">
                  <h2>Billed each day</h2>
                  <BarChart rows={data.trend} />
                </section>
              </div>
              <div class="stack">
                {data.low_stock.length > 0 && (
                  <section class="card pad">
                    <div class="section-head"><h2>Low stock</h2><a href="#/items">Price book</a></div>
                    <ul class="list">
                      {data.low_stock.map((item) => (
                        <li key={item.id}>
                          <span class="grow">{item.name}</span>
                          <span class={item.stock_qty <= 0 ? 'amount bad' : 'amount'}>
                            {qtyText(item.stock_qty)} {item.unit} left
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <div class="section-head"><h2>Recent bills</h2><a href="#/bills">All bills</a></div>
                {data.recent_bills.length
                  ? <BillList bills={data.recent_bills} />
                  : <Empty>No bills yet. <a href="#/bills/new">Make the first one</a>.</Empty>}
              </div>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  );
}
