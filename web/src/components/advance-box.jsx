import { useState } from 'preact/hooks';
import { parseRupees } from '../../../shared/decimal.js';
import { api } from '../lib/api.js';
import { METHODS, money, showDate } from '../lib/format.js';
import { needNumber, useAction } from '../lib/hooks.js';
import { bind, ErrorBox, Field, FormDialog, notify } from './ui.jsx';

/** Money the customer pays before the bill is made. It goes onto the bill when it is issued. */
export function AdvanceBox({ job, onChange }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ amount: '', method: 'cash' });
  const add = useAction(async () => {
    const amount = needNumber(parseRupees, form.amount, 'amount', 'Enter an amount such as 500');
    await api.post(`/jobs/${job.id}/advances`, { amount, method: form.method });
    setAdding(false);
    setForm({ amount: '', method: 'cash' });
    notify('Advance saved');
    onChange();
  });
  const remove = useAction(async (id) => {
    await api.post(`/jobs/${job.id}/advances/${id}/void`);
    notify('Advance removed');
    onChange();
  });
  const billed = job.bill && job.bill.status !== 'draft';
  return (
    <section class="card pad">
      <div class="section-head">
        <h2>Advance</h2>
        {!billed && job.status !== 'cancelled' && <button onClick={() => setAdding(true)}>Take advance</button>}
      </div>
      {job.advances.length ? (
        <>
          <ul class="list">
            {job.advances.map((a) => (
              <li key={a.id}>
                <span class="grow">{METHODS[a.method]} <span class="sub">{showDate(a.paid_date)}</span></span>
                <span class="amount">{money(a.amount)}</span>
                {!billed && <button class="danger-text" disabled={remove.busy} onClick={() => window.confirm(t('Remove this advance?')) && remove.run(a.id)}>Remove</button>}
              </li>
            ))}
          </ul>
          {job.grand_total > 0 && <p><strong>Balance after advance {money(Math.max(job.grand_total - job.advance_total, 0))}</strong></p>}
        </>
      ) : <p class="sub">No advance taken.</p>}
      <ErrorBox error={remove.error} />
      {adding && (
        <FormDialog title="Take advance" submit="Save advance" action={add} onClose={() => setAdding(false)}>
          <Field label="Amount (₹)" name="amount" error={add.error}>
            <input {...bind(form, setForm, 'amount')} inputmode="decimal" autofocus />
          </Field>
          <Field label="Paid by" name="method" error={add.error}>
            <select {...bind(form, setForm, 'method')}>
              {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
        </FormDialog>
      )}
    </section>
  );
}
