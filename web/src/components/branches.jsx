import { useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { money } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';
import { Icon } from './icons.jsx';
import { bind, Dialog, ErrorBox, Field, FormDialog, Loaded, notify } from './ui.jsx';

export function BranchDialog({ onClose }) {
  const { reloadGarage } = useSession();
  const [adding, setAdding] = useState(false);
  const state = useLoad(() => api.get('/branches'), []);
  const switchTo = useAction(async (branch) => {
    await api.post('/branches/switch', { branch_id: branch.id });
    await reloadGarage();
    navigate('/dashboard');
    notify(`Now working in ${branch.name}`);
    onClose();
  });
  if (adding) {
    return <NewBranch onClose={() => setAdding(false)} onSaved={() => { setAdding(false); state.reload(); }} />;
  }
  return (
    <Dialog title="Your branches" onClose={onClose}>
      <div class="stack">
        <Loaded state={state}>
          {({ branches }) => (
            <>
              <ul class="list">
                {branches.map((branch) => (
                  <li key={branch.id}>
                    <div class="grow">
                      <strong>{branch.name}</strong>
                      <div class="sub">
                        {money(branch.billed_this_month)} billed this month · {money(branch.pending_amount)} owed
                      </div>
                    </div>
                    {branch.current ? <span class="tag paid">Here now</span> : (
                      <button
                        aria-label={`Switch to ${branch.name}`} disabled={switchTo.busy}
                        onClick={() => switchTo.run(branch)}
                      >Switch</button>
                    )}
                  </li>
                ))}
              </ul>
              {branches.length > 1 && (
                <dl class="totals">
                  <div class="grand">
                    <dt>All branches this month</dt>
                    <dd>{money(branches.reduce((sum, b) => sum + b.billed_this_month, 0))}</dd>
                  </div>
                </dl>
              )}
            </>
          )}
        </Loaded>
        <ErrorBox error={switchTo.error} />
        <button class="wide" onClick={() => setAdding(true)}><Icon name="plus" />Add a branch</button>
      </div>
    </Dialog>
  );
}

function NewBranch({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', address: '', bill_prefix: '', copy_price_book: true });
  const action = useAction(async () => {
    await api.post('/branches', form);
    notify('Branch added');
    onSaved();
  });
  const { error } = action;
  const onCopy = (event) => {
    const copy_price_book = event.currentTarget.checked;
    setForm((old) => ({ ...old, copy_price_book }));
  };
  return (
    <FormDialog title="Add a branch" submit="Add branch" action={action} onClose={onClose}>
      <p class="sub">
        It gets its own bills, customers, staff and stock. GST details and UPI ID are copied, and you can change them in Settings.
      </p>
      <Field label="Branch name" name="name" error={error}><input {...bind(form, setForm, 'name')} /></Field>
      <Field label="Address" name="address" error={error}><textarea rows="2" {...bind(form, setForm, 'address')} /></Field>
      <Field
        label="Bill numbers start with" name="bill_prefix" error={error}
        hint="Up to 4 letters or digits, different from your other branches"
      >
        <input {...bind(form, setForm, 'bill_prefix')} maxLength="4" autocapitalize="characters" />
      </Field>
      <label class="check">
        <input type="checkbox" checked={form.copy_price_book} onChange={onCopy} />
        Copy this branch’s price book, with no stock
      </label>
    </FormDialog>
  );
}
