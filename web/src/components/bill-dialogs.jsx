import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { parseRupees, rupeesText } from '../../../shared/decimal.js';
import { api } from '../lib/api.js';
import { METHODS, money } from '../lib/format.js';
import { needNumber, useAction } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';
import { MonthPresets } from './month-presets.jsx';
import { bind, Field, FormDialog, notify } from './ui.jsx';

export function PaymentDialog({ bill, onClose, onDone }) {
  const [form, setForm] = useState({ amount: rupeesText(bill.balance), method: 'upi', paid_date: istDate() });
  const action = useAction(async () => {
    const amount = needNumber(parseRupees, form.amount, 'amount', 'Enter an amount such as 500 or 500.50');
    await api.post(`/bills/${bill.id}/payments`, { ...form, amount });
    onDone('Payment recorded');
  });
  const { error } = action;
  return (
    <FormDialog title="Record payment" submit="Save payment" action={action} onClose={onClose}>
      <p>{money(bill.balance)} is due.</p>
      <Field label="Amount received (₹)" name="amount" error={error}>
        <input {...bind(form, setForm, 'amount')} inputmode="decimal" />
      </Field>
      <div class="row">
        <Field label="Paid by" name="method" error={error}>
          <select {...bind(form, setForm, 'method')}>
            {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <Field label="Date" name="paid_date" error={error}>
          <input {...bind(form, setForm, 'paid_date')} type="date" max={istDate()} />
        </Field>
      </div>
    </FormDialog>
  );
}

export function ServiceDateDialog({ bill, onClose, onDone }) {
  const [date, setDate] = useState(bill.next_service_date ?? '');
  const action = useAction(async () => {
    await api.patch(`/bills/${bill.id}/next-service`, { next_service_date: date || null });
    onDone(date ? 'Reminder date saved' : 'Reminder removed');
  });
  return (
    <FormDialog
      title="Next service" submit={date ? 'Save date' : 'Remove reminder'}
      action={action} onClose={onClose}
    >
      <Field label="Service due on" name="next_service_date" error={action.error}>
        <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
      </Field>
      <MonthPresets onPick={setDate} />
      <p class="sub">
        This vehicle shows under Reminders as the date gets near, until it comes back for a newer bill.
        Clear the date to remove the reminder.
      </p>
    </FormDialog>
  );
}

/** `save` runs first when the bill is still open in the editor. Returns the bill's ID. */
export function IssueDialog({ bill, save, onClose, onDone }) {
  const action = useAction(async () => {
    const id = save ? await save() : bill.id;
    const res = await api.post(`/bills/${id}/issue`);
    onDone([`Bill ${res.bill.bill_no} issued.`, ...res.warnings].join(' '), id);
  });
  return (
    <FormDialog title={`Issue bill for ${money(bill.grand_total)}?`} submit="Issue bill" action={action} onClose={onClose}>
      <p>It gets the next bill number and stock is reduced. After this the bill can be cancelled but not edited.</p>
    </FormDialog>
  );
}

export function CancelDialog({ bill, onClose, onDone }) {
  const [form, setForm] = useState({ reason: '' });
  const action = useAction(async () => {
    await api.post(`/bills/${bill.id}/cancel`, form);
    onDone('Bill cancelled');
  });
  return (
    <FormDialog title={`Cancel ${bill.bill_no}?`} submit="Cancel bill" danger action={action} onClose={onClose}>
      <p>
        The bill keeps its number and its stock is returned. This cannot be undone.
        {bill.paid_total > 0 &&
          ` Its payments of ${money(bill.paid_total)} will be voided, so record them again on the new bill.`}
      </p>
      <Field label="Reason" name="reason" error={action.error}><input {...bind(form, setForm, 'reason')} /></Field>
    </FormDialog>
  );
}

export function DeleteDraftDialog({ bill, onClose }) {
  const action = useAction(async () => {
    await api.delete(`/bills/${bill.id}`);
    notify('Draft deleted');
    navigate('/bills');
  });
  return (
    <FormDialog title="Delete this draft?" submit="Delete draft" danger action={action} onClose={onClose}>
      <p>It has no bill number yet, so no number is skipped.</p>
    </FormDialog>
  );
}
