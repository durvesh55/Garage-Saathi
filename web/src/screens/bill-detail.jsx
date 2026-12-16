import { useState } from 'preact/hooks';
import {
  CancelDialog, DeleteDraftDialog, IssueDialog, PaymentDialog, ServiceDateDialog,
} from '../components/bill-dialogs.jsx';
import { ChangeLog } from '../components/change-log.jsx';
import { Totals } from '../components/totals.jsx';
import { Empty, Facts, Loaded, notify, Page, RegNo, StatusTag } from '../components/ui.jsx';
import { UpiBox } from '../components/upi-box.jsx';
import { WhatsAppButton } from '../components/whatsapp-button.jsx';
import { LineList } from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { METHODS, money, showDate, showPhone } from '../lib/format.js';
import { useLoad, useSession } from '../lib/hooks.js';

const DIALOGS = { service: ServiceDateDialog, pay: PaymentDialog, issue: IssueDialog, cancel: CancelDialog, delete: DeleteDraftDialog };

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
          {canPay && <button class="primary" onClick={() => setDialog('pay')}>Record payment</button>}
        </>
      )}
    >
      <Loaded state={state}>
        {() => (
          <div class="two">
            <div class="stack">
              <BillHeader bill={bill} />
              <BillLines bill={bill} />
            </div>
            <div class="stack">
              <section class="card pad">
                <Totals bill={bill} />
                {canSend && bill.customer.whatsapp && (
                  <WhatsAppButton path={`/bills/${id}/whatsapp`} label="Send on WhatsApp" onSent={state.reload} />
                )}
              </section>
              {canPay && <Upi bill={bill} />}
              {!isDraft && <Payments bill={bill} />}
              {bill.vehicle_id && bill.status !== 'cancelled' && (
                <section class="card pad">
                  <div class="section-head">
                    <div>
                      <h2>Next service</h2>
                      <p class="sub">
                        {bill.next_service_date ? showDate(bill.next_service_date) : 'No reminder set'}
                      </p>
                    </div>
                    {canManage && !isDraft && (
                      <button onClick={() => setDialog('service')}>{bill.next_service_date ? 'Change' : 'Set date'}</button>
                    )}
                  </div>
                </section>
              )}
              {canManage && <ChangeLog id={id} version={state.data} />}
              <div class="actions">
                {isDraft && <button class="danger-text" onClick={() => setDialog('delete')}>Delete draft</button>}
                {!isDraft && canManage && bill.status !== 'cancelled' && (
                  <button class="danger-text" onClick={() => setDialog('cancel')}>Cancel bill</button>
                )}
              </div>
            </div>
            {ActiveDialog && (
              <ActiveDialog
                bill={bill} onClose={() => setDialog(null)}
                onDone={(message) => { setDialog(null); notify(message); state.reload(); }}
              />
            )}
          </div>
        )}
      </Loaded>
    </Page>
  );
}

function Upi({ bill }) {
  const { isOwner } = useSession();
  // Paying part of a bill changes the amount in the code.
  const state = useLoad(() => api.get(`/bills/${bill.id}/upi`), [bill.id, bill.balance]);
  return (
    <section class="card pad">
      <Loaded state={state}>
        {({ upi }) => upi ? (
          <>
            <UpiBox upi={upi} amount={bill.balance} />
            <p class="sub">Check the money has reached your account, then record the payment here.</p>
          </>
        ) : (
          <p class="sub">
            To show a UPI QR code here and on bills,{' '}
            {isOwner ? <a href="#/settings">add your UPI ID in Settings</a> : 'ask the owner to add a UPI ID'}.
          </p>
        )}
      </Loaded>
    </section>
  );
}

function BillHeader({ bill }) {
  const { customer, vehicle } = bill;
  return (
    <section class="card pad">
      <Facts
        items={[
          ['Customer', customer.name],
          ['WhatsApp', showPhone(customer.whatsapp)],
          ['GSTIN', customer.gstin],
          ['Vehicle', vehicle && <RegNo regNo={vehicle.reg_no} />],
          ['Model', vehicle && [vehicle.make, vehicle.model].filter(Boolean).join(' ')],
          [bill.status === 'draft' ? 'Started' : 'Date', showDate(bill.bill_date ?? bill.created_at)],
          ['Status', <StatusTag status={bill.status} />],
        ]}
      />
      {bill.cancel_reason && <p class="error-box">Cancelled: {bill.cancel_reason}</p>}
    </section>
  );
}

const BillLines = ({ bill }) => (
  <>
    {bill.lines.length
      ? <LineList lines={bill.lines} gstApplied={bill.gst_applied} />
      : <Empty icon="tag">No parts or labour added yet.</Empty>}
    {bill.notes && <p class="card pad sub">Note: {bill.notes}</p>}
  </>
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
