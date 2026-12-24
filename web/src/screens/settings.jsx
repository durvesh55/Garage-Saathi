import { useState } from 'preact/hooks';
import { parseQty, parseRupees, percentText, qtyText, rupeesText } from '../../../shared/decimal.js';
import { StateSelect } from '../components/customer-form.jsx';
import { ActionForm, bind, ErrorBox, Field, FormDialog, Loaded, notify, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { METHODS, money, ROLES, showTime } from '../lib/format.js';
import { needNumber, useAction, useLoad, useSession } from '../lib/hooks.js';

export const Settings = () => (
  <Page title="Settings">
    <GarageForm />
    <Staff />
    <SignIns />
  </Page>
);

const toForm = (garage) => ({ ...garage, low: qtyText(garage.low_stock_default) });

function GarageForm() {
  const { garage, gstRates, reloadGarage } = useSession();
  const [form, setForm] = useState(() => toForm(garage));
  const action = useAction(async () => {
    const { low, ...body } = form;
    const { settings } = await api.put('/settings', {
      ...body,
      low_stock_default: needNumber(parseQty, low, 'low_stock_default', 'Enter a number such as 5'),
    });
    setForm(toForm(settings));
    await reloadGarage();
    notify('Settings saved');
  });
  const { error } = action;
  // The state follows the GSTIN, so drop the old one when the number changes.
  const onGstin = (event) => {
    const gstin = event.currentTarget.value;
    setForm((old) => ({ ...old, gstin, state_code: '' }));
  };
  const onRate = (event) => {
    const default_gst_rate = Number(event.currentTarget.value);
    setForm((old) => ({ ...old, default_gst_rate }));
  };
  return (
    <ActionForm class="card pad" action={action}>
      <h2>Garage</h2>
      <Field label="Garage name" name="name" error={error}><input {...bind(form, setForm, 'name')} /></Field>
      <Field label="Address" name="address" error={error}>
        <textarea rows="2" {...bind(form, setForm, 'address')} />
      </Field>
      <div class="row">
        <Field label="Phone" name="phone" error={error}><input type="tel" {...bind(form, setForm, 'phone')} /></Field>
        <Field label="Bill numbers start with" name="bill_prefix" error={error} hint="Up to 4 letters or digits">
          <input {...bind(form, setForm, 'bill_prefix')} maxLength="4" autocapitalize="characters" />
        </Field>
      </div>
      <div class="row">
        <Field label="GSTIN" name="gstin" error={error} hint="Without a GSTIN, bills charge no GST.">
          <input value={form.gstin ?? ''} onInput={onGstin} autocapitalize="characters" />
        </Field>
        <Field label="State" name="state_code" error={error}>
          <StateSelect blank={form.gstin ? 'From the GSTIN' : 'Not set'} {...bind(form, setForm, 'state_code')} />
        </Field>
      </div>
      <div class="row">
        <Field label="Usual GST rate" name="default_gst_rate" error={error}>
          <select value={form.default_gst_rate} onChange={onRate}>
            {gstRates.map((rate) => <option key={rate} value={rate}>{percentText(rate)}%</option>)}
          </select>
        </Field>
        <Field label="Low stock alert below" name="low_stock_default" error={error}>
          <input {...bind(form, setForm, 'low')} inputmode="decimal" />
        </Field>
      </div>
      <Field
        label="UPI ID for payments" name="upi_id" error={error}
        hint="Bills show a QR code that pays this ID. Scan one yourself first to check it is right."
      >
        <input {...bind(form, setForm, 'upi_id')} placeholder="yourgarage@okaxis" autocapitalize="none" spellcheck={false} />
      </Field>
      <ErrorBox error={error} />
      <button class="primary" disabled={action.busy}>{action.busy ? 'Saving…' : 'Save settings'}</button>
    </ActionForm>
  );
}

const SIGN_IN_EVENTS = {
  login_ok: 'Signed in',
  login_failed: 'Wrong password or code',
  locked: 'Locked after too many wrong tries',
  password_reset: 'Password changed with a reset link',
  password_reset_code: 'Password changed with a WhatsApp code',
  phone_linked: 'WhatsApp number linked',
  phone_removed: 'WhatsApp number removed',
};

/** Lets the owner notice someone guessing a staff member's password. */
function SignIns() {
  const state = useLoad(() => api.get('/users/sign-ins'), []);
  return (
    <details class="card pad">
      <summary>Recent sign-ins</summary>
      <Loaded state={state}>
        {({ sign_ins }) => sign_ins.length ? (
          <ul class="list">
            {sign_ins.map((entry) => (
              <li key={entry.id}>
                <div class="grow">
                  {entry.name}
                  <div class={entry.event === 'login_ok' ? 'sub' : 'sub bad'}>{SIGN_IN_EVENTS[entry.event]}{entry.ip && ` · ${entry.ip}`}</div>
                </div>
                <span class="sub">{showTime(entry.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <p class="sub">Nothing yet.</p>}
      </Loaded>
    </details>
  );
}

function Staff() {
  const { user } = useSession();
  const state = useLoad(() => api.get('/users'), []);
  const [editing, setEditing] = useState(null); // a member, or {} for a new one
  const [paying, setPaying] = useState(null);
  return (
    <>
      <div class="section-head">
        <h2>Staff</h2>
        <button onClick={() => setEditing({})}>Add staff</button>
      </div>
      <Loaded state={state}>
        {({ users }) => (
          <ul class="list card">
            {users.map((member) => (
              <li key={member.id}>
                <div class="grow">
                  <strong>{member.name}</strong>
                  {!member.active && <span class="tag cancelled">Inactive</span>}
                  <div class="sub">{ROLES[member.role]} · {member.email}</div>
                  {(member.salary > 0 || member.paid_this_month > 0) && (
                    <div class="sub">
                      {member.salary > 0 && `Salary ${money(member.salary)} · `}
                      Paid {money(member.paid_this_month)} this month
                    </div>
                  )}
                </div>
                <button aria-label={`Pay ${member.name}`} onClick={() => setPaying(member)}>Pay</button>
                <button aria-label={`Edit ${member.name}`} onClick={() => setEditing(member)}>Edit</button>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {paying && (
        <PayDialog
          member={paying} onClose={() => setPaying(null)}
          onSaved={() => { setPaying(null); notify('Payment added to the cash book'); state.reload(); }}
        />
      )}
      {editing && (
        <StaffDialog
          member={editing.id ? editing : null} isSelf={editing.id === user.id}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); notify('Staff saved'); state.reload(); }}
        />
      )}
    </>
  );
}

function PayDialog({ member, onClose, onSaved }) {
  const due = Math.max(0, member.salary - member.paid_this_month);
  const [form, setForm] = useState({ amount: due ? rupeesText(due) : '', method: 'cash' });
  const action = useAction(async () => {
    const amount = needNumber(parseRupees, form.amount, 'amount', 'Enter an amount such as 5000');
    await api.post(`/users/${member.id}/salary`, { amount, method: form.method });
    onSaved();
  });
  const { error } = action;
  return (
    <FormDialog title={`Pay ${member.name}`} submit="Record payment" action={action} onClose={onClose}>
      <Field label="Amount (₹)" name="amount" error={error} hint="Full salary or an advance">
        <input {...bind(form, setForm, 'amount')} inputmode="decimal" />
      </Field>
      <Field label="Paid by" name="method" error={error}>
        <select {...bind(form, setForm, 'method')}>
          {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
    </FormDialog>
  );
}

function StaffDialog({ member, isSelf, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: '', email: '', role: 'technician', active: true, ...member, password: '',
    pay: member?.salary ? rupeesText(member.salary) : '',
  });
  const action = useAction(async () => {
    const { name, email, role, active, password } = form;
    if (member) {
      const salary = form.pay.trim()
        ? needNumber(parseRupees, form.pay, 'salary', 'Enter an amount such as 15000') : 0;
      await api.patch(`/users/${member.id}`, {
        name, salary, ...(!isSelf && { role, active }), ...(password && { password }),
      });
    } else {
      await api.post('/users', { name, email, role, password });
    }
    onSaved();
  });
  const { error } = action;
  const onActive = (event) => {
    const active = event.currentTarget.checked;
    setForm((old) => ({ ...old, active }));
  };
  return (
    <FormDialog title={member ? 'Edit staff' : 'Add staff'} submit="Save" action={action} onClose={onClose}>
      <Field label="Name" name="name" error={error}><input {...bind(form, setForm, 'name')} /></Field>
      {!member && (
        <Field label="Email" name="email" error={error}>
          <input type="email" autocomplete="off" {...bind(form, setForm, 'email')} />
        </Field>
      )}
      {!isSelf && (
        <Field
          label="Role" name="role" error={error}
          hint="Managers bill, take payments and see reports. Technicians add customers and draft bills."
        >
          <select {...bind(form, setForm, 'role')}>
            {Object.entries(ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
      )}
      <Field
        label={member ? 'New password (optional)' : 'Password'} name="password" error={error}
        hint={member ? 'Changing it signs this person out everywhere.' : 'At least 10 characters'}
      >
        <input type="password" autocomplete="new-password" {...bind(form, setForm, 'password')} />
      </Field>
      {member && (
        <Field label="Monthly salary (₹, optional)" name="salary" error={error}>
          <input {...bind(form, setForm, 'pay')} inputmode="decimal" />
        </Field>
      )}
      {member && !isSelf && (
        <label class="check"><input type="checkbox" checked={form.active} onChange={onActive} />Can sign in</label>
      )}
    </FormDialog>
  );
}
