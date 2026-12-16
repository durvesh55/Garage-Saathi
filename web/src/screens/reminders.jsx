import { useState } from 'preact/hooks';
import { DataTable } from '../components/data-table.jsx';
import { Greetings } from '../components/greetings.jsx';
import { Empty, ErrorBox, Loaded, notify, Page, RegNo } from '../components/ui.jsx';
import { WhatsAppButton } from '../components/whatsapp-button.jsx';
import { api } from '../lib/api.js';
import { money, showDate } from '../lib/format.js';
import { useAction, useLoad } from '../lib/hooks.js';

const when = (days) =>
  days === 0 ? 'Due today' : days > 0 ? `In ${days} ${days === 1 ? 'day' : 'days'}` : `${-days} ${days === -1 ? 'day' : 'days'} late`;

const BillLink = ({ row }) => <a href={`#/bills/${row.bill_id}`}>{row.bill_no}</a>;
const Reminded = ({ row }) => (row.last_reminded ? <span class="sub">Reminded {showDate(row.last_reminded)}</span> : <span class="sub">Not yet</span>);

/** Takes a vehicle off the list when its service is not wanted after all. */
function NotNeeded({ row, onDone }) {
  const action = useAction(async () => {
    await api.patch(`/bills/${row.bill_id}/next-service`, { next_service_date: null });
    notify('Reminder removed');
    onDone();
  });
  return (
    <>
      <button disabled={action.busy} onClick={() => action.run()}>Not needed</button>
      <ErrorBox error={action.error} />
    </>
  );
}

const Remind = ({ row, kind, onDone }) => (
  <WhatsAppButton
    small path="/reminders/send" body={{ kind, bill_id: row.bill_id }} label="Remind" onSent={onDone}
  />
);

const serviceColumns = (onDone) => [
  {
    key: 'vehicle', label: 'Vehicle', phone: 'title',
    show: (r) => <><RegNo regNo={r.vehicle_reg_no} />{r.vehicle_model && <span class="sub"> {r.vehicle_model}</span>}</>,
  },
  { key: 'customer', label: 'Customer', phone: 'lead', show: (r) => r.customer_name },
  {
    key: 'due', label: 'Service due', phone: 'end', nowrap: true,
    show: (r) => (
      <>
        <span class="phone-only">{when(r.days_until)}</span>
        <span class="wide-only-cell">{showDate(r.due_date)} </span>
        <span class={`tag ${r.days_until < 0 ? 'cancelled' : 'pending'} wide-only-cell`}>{when(r.days_until)}</span>
      </>
    ),
  },
  { key: 'bill', label: 'Last bill', phone: 'off', show: (r) => <BillLink row={r} /> },
  { key: 'reminded', label: 'Reminder', phone: 'foot', show: (r) => <Reminded row={r} /> },
  {
    key: 'act', label: '', phone: 'act', numeric: true,
    show: (r) => <div class="actions"><NotNeeded row={r} onDone={onDone} /><Remind row={r} kind="service" onDone={onDone} /></div>,
  },
];

const unpaidColumns = (onDone) => [
  { key: 'customer', label: 'Customer', phone: 'title', show: (r) => r.customer_name },
  { key: 'bill', label: 'Bill', phone: 'lead', show: (r) => <BillLink row={r} /> },
  { key: 'vehicle', label: 'Vehicle', phone: 'off', show: (r) => r.vehicle_reg_no && <RegNo regNo={r.vehicle_reg_no} /> },
  { key: 'date', label: 'Billed', phone: 'off', nowrap: true, show: (r) => showDate(r.bill_date) },
  {
    key: 'days', label: 'Unpaid for', phone: 'meta', nowrap: true,
    show: (r) => <span class={`tag ${r.days_pending >= 15 ? 'cancelled' : 'pending'}`}>{r.days_pending} days</span>,
  },
  { key: 'balance', label: 'Balance', numeric: true, phone: 'end', show: (r) => money(r.balance) },
  { key: 'reminded', label: 'Reminder', phone: 'foot', show: (r) => <Reminded row={r} /> },
  { key: 'act', label: '', phone: 'act', numeric: true, show: (r) => <Remind row={r} kind="unpaid" onDone={onDone} /> },
];

export function Reminders({ show }) {
  const [tab, setTab] = useState(['unpaid', 'greetings'].includes(show) ? show : 'service');
  const state = useLoad(() => api.get('/reminders'), []);
  const { data } = state;
  const rows = (list) => list.map((row) => ({ ...row, id: row.bill_id }));

  return (
    <Page title="Reminders">
      <div class="segments" role="group" aria-label="Kind of reminder">
        <button aria-pressed={tab === 'service'} onClick={() => setTab('service')}>
          Service due{data && ` (${data.service.length})`}
        </button>
        <button aria-pressed={tab === 'unpaid'} onClick={() => setTab('unpaid')}>
          Unpaid bills{data && ` (${data.unpaid.length})`}
        </button>
        <button aria-pressed={tab === 'greetings'} onClick={() => setTab('greetings')}>Wishes and offers</button>
      </div>
      {tab === 'greetings' ? <Greetings /> : <Loaded state={state}>
        {(all) => tab === 'service' ? (
          <>
            <p class="sub">
              Vehicles appear {all.upcoming_days} days before the date you set on their bill, and stay until they
              come back for a newer bill. Press Remind to open WhatsApp with the message ready.
            </p>
            {all.service.length ? (
              <DataTable label="Service due" columns={serviceColumns(state.reload)} rows={rows(all.service)} />
            ) : (
              <Empty icon="bell">Nothing is due. Set a “Next service due” date on a bill to be reminded.</Empty>
            )}
          </>
        ) : (
          <>
            <p class="sub">
              Bills that still have money due after {all.unpaid_after_days} days, oldest first. Recording a payment
              takes a bill off this list.
            </p>
            {all.unpaid.length ? (
              <DataTable label="Unpaid bills" columns={unpaidColumns(state.reload)} rows={rows(all.unpaid)} />
            ) : (
              <Empty icon="wallet">No bills are waiting for payment. Well done.</Empty>
            )}
          </>
        )}
      </Loaded>}
    </Page>
  );
}
