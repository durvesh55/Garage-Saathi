import { useContext } from 'preact/hooks';
import { qtyText } from '../../../shared/decimal.js';
import { DailyChart, RankBars, Spark, SplitBar } from '../components/charts.jsx';
import { Icon } from '../components/icons.jsx';
import { Empty, Loaded, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { JOB_STATUS, METHODS, money } from '../lib/format.js';
import { Session, useLoad } from '../lib/hooks.js';
import { BillTable } from './bills.jsx';

// A method or stage keeps its colour whatever its size.
const METHOD_COLOUR = { upi: 1, cash: 2, card: 3, bank: 4, other: 5 };
const STAGE_COLOUR = { open: 4, in_progress: 1, ready: 3 };

const STAGES = [['open', 'Waiting'], ['in_progress', 'In progress'], ['ready', 'Ready']];

// link, icon, tint, name, what it is for, who may see it
const FEATURES = [
  ['#/jobs', 'wrench', '', 'Jobs', 'Job cards and their stage'],
  ['#/bills', 'bill', 'good', 'Bills', 'GST bills and estimates'],
  ['#/customers', 'people', 'warm', 'Customers', 'Customers and their vehicles'],
  ['#/items', 'part', 'good', 'Price book', 'Labour, spares and stock'],
  ['#/appointments', 'calendar', '', 'Appointments', 'Bookings from customers'],
  ['#/reminders', 'bell', 'warm', 'Reminders', 'Service due and unpaid bills'],
  ['#/money', 'wallet', 'good', 'Cash book', 'Money in and out each day'],
  ['#/reports', 'table', '', 'Reports', 'GST, pending and sales reports'],
  ['#/dashboard?show=figures', 'chart', 'warm', 'Business figures', 'Billing and collection trends'],
  ['#/settings', 'gear', '', 'Settings', 'Garage details and staff', 'isOwner'],
];

export function Dashboard({ show }) {
  if (show === 'figures') return <BusinessFigures />;
  return <Home />;
}

function Home() {
  const session = useContext(Session);
  const state = useLoad(() => api.get('/dashboard/counts'), []);
  return (
    <Page title={`Namaste, ${session.user.name.split(' ')[0]}`}>
      <Loaded state={state}>{(counts) => <Work counts={counts} garage={session.garage.name} />}</Loaded>
      <nav class="quick" aria-label="Shortcuts">
        <a href="#/jobs/new"><span class="tile"><Icon name="plus" /></span>New job card</a>
        <a href="#/bills/new"><span class="tile"><Icon name="bill" /></span>New bill</a>
      </nav>
      <h2 class="features-head">What are you looking for?</h2>
      <nav class="features" aria-label="What are you looking for?">
        {FEATURES.filter(([, , , , , need]) => !need || session[need]).map(([href, icon, tint, name, about]) => (
          <a key={href} href={href}>
            <span class={`tile ${tint}`}><Icon name={icon} /></span>
            <strong>{name}</strong>
            <small>{about}</small>
          </a>
        ))}
      </nav>
    </Page>
  );
}

/** How much work is in the garage: counts only, no money. */
function Work({ counts: { jobs, reminders }, garage }) {
  const total = Object.values(jobs).reduce((sum, n) => sum + n, 0);
  return (
    <>
      <section class="work card">
        <div class="work-head">
          <strong>{garage}</strong>
          <a href="#/jobs">{total} in the garage</a>
        </div>
        <div class="stages">
          {STAGES.map(([status, label]) => (
            <a key={status} href={`#/jobs?status=${status}`}>
              <span class="count">{jobs[status] ?? 0}</span>{label}
            </a>
          ))}
        </div>
      </section>
      <div class="due">
        <a class="card" href="#/reminders">
          <span class="tile warm"><Icon name="bell" /></span>
          <span><strong>{reminders.service}</strong>Service due</span>
        </a>
        <a class="card" href="#/reminders?show=unpaid">
          <span class="tile good"><Icon name="wallet" /></span>
          <span><strong>{reminders.unpaid}</strong>Unpaid bills</span>
        </a>
      </div>
    </>
  );
}

function BusinessFigures() {
  const state = useLoad(() => api.get('/dashboard'), []);
  return (
    <Page title="Business figures" back={['/dashboard', 'Home']}>
      <Loaded state={state}>{(data) => <Figures data={data} />}</Loaded>
    </Page>
  );
}

const Kpi = ({ label, icon, colour, value, children }) => (
  <div class="card kpi" style={{ '--tone': `var(--c${colour})` }}>
    <dt><Icon name={icon} />{label}</dt>
    <dd>{money(value)}</dd>
    {children}
  </div>
);

function Change({ now, before }) {
  if (!before) return <dd class="sub">Nothing billed this time last month</dd>;
  const percent = Math.round(((now - before) / before) * 100);
  return (
    <dd class="sub">
      <span class={percent < 0 ? 'bad' : undefined}>{percent < 0 ? '▼' : '▲'} {Math.abs(percent)}%</span> compared with the same days last month
    </dd>
  );
}

function Reminders({ counts: { service, unpaid } }) {
  if (!service && !unpaid) return null;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return (
    <section class="card pad">
      <div class="section-head"><h2>Reminders</h2><a href="#/reminders">See all</a></div>
      <ul class="list">
        {service > 0 && (
          <li><a class="grow" href="#/reminders">{plural(service, 'vehicle is', 'vehicles are')} due for service</a></li>
        )}
        {unpaid > 0 && (
          <li><a class="grow" href="#/reminders?show=unpaid">{plural(unpaid, 'bill is', 'bills are')} still unpaid</a></li>
        )}
      </ul>
    </section>
  );
}

function Figures({ data }) {
  const days = data.trend;
  const paid = Object.fromEntries(data.payment_methods.map(({ method, amount }) => [method, amount]));
  const jobs = Object.values(data.jobs).reduce((sum, n) => sum + n, 0);
  return (
    <>
      <dl class="kpis">
        <Kpi label="Billed today" icon="bill" colour={1} value={data.billed_today}>
          <dd><Spark values={days.map((d) => d.billed)} /></dd>
        </Kpi>
        <Kpi label="Collected today" icon="wallet" colour={2} value={days.at(-1).collected}>
          <dd><Spark values={days.map((d) => d.collected)} /></dd>
        </Kpi>
        <Kpi label="Billed this month" icon="calendar" colour={3} value={data.billed_this_month}>
          <Change now={data.billed_this_month} before={data.billed_last_month} />
        </Kpi>
        <Kpi label="Customers owe you" icon="people" colour={4} value={data.pending_amount}>
          <dd class="sub"><a href="#/reports?show=pending">See who owes</a></dd>
        </Kpi>
      </dl>
      <div class="two roomy">
        <div class="stack">
          <section class="card pad">
            <h2>Last 14 days</h2>
            <DailyChart rows={days} />
          </section>
          <div class="section-head"><h2>Recent bills</h2><a href="#/bills">All bills</a></div>
          {data.recent_bills.length
            ? <BillTable bills={data.recent_bills} />
            : <Empty icon="bill">No bills yet. <a href="#/bills/new">Make the first one</a>.</Empty>}
        </div>
        <div class="stack">
          <section class="card pad">
            <div class="section-head"><h2>{jobs} in the garage</h2><a href="#/jobs">All jobs</a></div>
            <SplitBar
              parts={Object.entries(data.jobs).map(([status, count]) => ({
                label: JOB_STATUS[status], value: count, text: count, colour: STAGE_COLOUR[status],
                href: `#/jobs?status=${status}`,
              }))}
            />
          </section>
          <section class="card pad">
            <h2>How customers paid this month</h2>
            {data.payment_methods.length ? (
              <SplitBar
                parts={Object.keys(METHOD_COLOUR).filter((method) => paid[method]).map((method) => ({
                  label: METHODS[method], value: paid[method], text: money(paid[method]), colour: METHOD_COLOUR[method],
                }))}
              />
            ) : <p class="sub">No payments yet this month.</p>}
          </section>
          <section class="card pad">
            <h2>Top parts this month</h2>
            {data.top_parts.length ? <RankBars rows={data.top_parts} /> : <p class="sub">No parts billed yet this month.</p>}
          </section>
          <Reminders counts={data.reminders} />
          {data.low_stock.length > 0 && (
            <section class="card pad">
              <div class="section-head"><h2>Low stock</h2><a href="#/items">Price book</a></div>
              <ul class="list">
                {data.low_stock.map((item) => (
                  <li key={item.id}>
                    <span class="grow">{item.name}</span>
                    <span class={item.stock_qty <= 0 ? 'amount bad' : 'amount'}>{qtyText(item.stock_qty)} {item.unit} left</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
