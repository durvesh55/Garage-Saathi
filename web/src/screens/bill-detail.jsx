import { useState } from 'preact/hooks';
import { percentText, qtyText } from '../../../shared/decimal.js';
import {
  CancelDialog, DeleteDraftDialog, IssueDialog, PaymentDialog,
} from '../components/bill-dialogs.jsx';
import { ChangeLog } from '../components/change-log.jsx';
import { Totals } from '../components/totals.jsx';
import { ErrorBox, Loaded, notify, Page, StatusTag } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { METHODS, money, showDate, showPhone } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';

const DIALOGS = { pay: PaymentDialog, issue: IssueDialog, cancel: CancelDialog, delete: DeleteDraftDialog };

export function BillDetail({ id }) {
  const { canManage } = useSession();
  const [dialog, setDialog] = useState(null);
  const state = useLoad(() => api.get(`/bills/${id}`), [id]);
  const bill = state.data?.bill;
  const isDraft = bill?.status === 'draft';
  const canSend = canManage && bill && !isDraft && bill.status !== 'cancelled';
  const canPay = canManage && ['pending', 'partially_paid'].includes(bill?.status);
  const ActiveDialog = DIALOGS[dialog];

  return (
    <Page
      title={bill ? bill.bill_no ?? 'Draft bill' : 'Bill'} back={['/bills', 'Bills']}
      actions={bill && (
        <>
          {isDraft && <a class="button" href={`#/bills/${id}/edit`}>Edit</a>}
          {isDraft && canManage && bill.lines.length > 0 && (
            <button class="primary" onClick={() => setDialog('issue')}>Issue bill</button>
          )}
          {!isDraft && <a class="button" href={`/api/bills/${id}/pdf`} target="_blank">View PDF</a>}
          {canPay && <button onClick={() => setDialog('pay')}>Record payment</button>}
        </>
      )}
    >
      <Loaded state={state}>
        {() => (
          <>
            {canSend && <WhatsAppButton id={id} onSent={state.reload} />}
            <BillHeader bill={bill} />
            <BillLines bill={bill} />
            {!isDraft && <Payments bill={bill} />}
            {canManage && <ChangeLog id={id} version={state.data} />}
            <div class="actions">
              {isDraft && <button class="danger-text" onClick={() => setDialog('delete')}>Delete draft</button>}
              {!isDraft && canManage && bill.status !== 'cancelled' && (
                <button class="danger-text" onClick={() => setDialog('cancel')}>Cancel bill</button>
              )}
            </div>
            {ActiveDialog && (
              <ActiveDialog
                bill={bill} onClose={() => setDialog(null)}
                onDone={(message) => { setDialog(null); notify(message); state.reload(); }}
              />
            )}
          </>
        )}
      </Loaded>
    </Page>
  );
}

function WhatsAppButton({ id, onSent }) {
  const action = useAction(async (tab) => {
    try {
      const result = await api.post(`/bills/${id}/whatsapp`);
      if (result.type === 'link') (tab ?? window).location.href = result.url;
      else {
        tab?.close();
        notify('Sent on WhatsApp');
      }
    } catch (error) {
      tab?.close();
      throw error;
    }
    onSent();
  });
  return (
    <>
      {/* The tab must open during the tap itself, or phones block it as a pop-up. */}
      <button class="primary wide" disabled={action.busy} onClick={() => action.run(window.open('', '_blank'))}>
        {action.busy ? 'Opening…' : 'Send on WhatsApp'}
      </button>
      <ErrorBox error={action.error} />
    </>
  );
}

function BillHeader({ bill }) {
  const { customer, vehicle } = bill;
  const vehicleText = vehicle && [vehicle.reg_no, vehicle.make, vehicle.model].filter(Boolean).join(' ');
  return (
    <section class="card pad">
      <div class="section-head">
        <div>
          <strong>{customer.name}</strong>
          <div class="sub">{[showPhone(customer.whatsapp), vehicleText].filter(Boolean).join(' · ')}</div>
          <div class="sub">
            {bill.status === 'draft' ? `Started ${showDate(bill.created_at)}` : showDate(bill.bill_date)}
          </div>
        </div>
        <StatusTag status={bill.status} />
      </div>
      {bill.cancel_reason && <p class="error-box">Cancelled: {bill.cancel_reason}</p>}
    </section>
  );
}

const BillLines = ({ bill }) => (
  <section class="card pad">
    <h2>Parts and labour</h2>
    {!bill.lines.length && <p class="empty">Nothing added yet.</p>}
    <ul class="list">
      {bill.lines.map((line) => (
        <li key={line.id}>
          <div class="grow">
            <strong>{line.name}</strong>
            <div class="sub">
              {qtyText(line.qty)} {line.unit} × {money(line.unit_price)}
              {bill.gst_applied && ` · GST ${percentText(line.gst_rate)}%`}
            </div>
          </div>
          <span class="amount">{money(line.gross)}</span>
        </li>
      ))}
    </ul>
    <Totals bill={bill} />
    {bill.notes && <p class="sub">Note: {bill.notes}</p>}
  </section>
);

const Payments = ({ bill }) => (
  <section class="card pad">
    <h2>Payments</h2>
    {!bill.payments.length && <p class="sub">No payments yet.</p>}
    <ul class="list">
      {bill.payments.map((payment) => (
        <li key={payment.id} class={payment.voided_at ? 'voided' : ''}>
          <div class="grow">
            {METHODS[payment.method]}{' '}
            <span class="sub">{showDate(payment.paid_date)}{payment.voided_at && ' · voided'}</span>
          </div>
          <span class="amount">{money(payment.amount)}</span>
        </li>
      ))}
    </ul>
    {bill.status !== 'cancelled' && (
      <dl class="totals"><div class="grand"><dt>Balance due</dt><dd>{money(bill.balance)}</dd></div></dl>
    )}
  </section>
);
