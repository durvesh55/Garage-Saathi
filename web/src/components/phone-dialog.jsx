import { useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { useAction, useSession } from '../lib/hooks.js';
import { Dialog, ErrorBox, Field, FormDialog, bind, notify } from './ui.jsx';

const shown = (phone) => `+91 ${phone.slice(2, 7)} ${phone.slice(7)}`;

/**
 * Links a WhatsApp number to the signed-in person's own account, confirmed with a code sent
 * to it, so they can sign in or reset their password with a WhatsApp code.
 */
export function PhoneDialog({ onClose }) {
  const { user, setUser } = useSession();
  const [form, setForm] = useState({ phone: '', password: '', code: '' });
  const [step, setStep] = useState(user.phone ? 'linked' : 'number');

  const remove = useAction(async () => {
    setUser((await api.delete('/auth/phone')).user);
    setStep('number');
  });
  const send = useAction(async () => {
    await api.post('/auth/phone/send', { phone: form.phone, password: form.password });
    setStep('code');
  });
  const confirm = useAction(async () => {
    setUser((await api.post('/auth/phone', form)).user);
    notify('WhatsApp number linked');
    onClose();
  });

  if (step === 'linked') {
    return (
      <Dialog title="Your WhatsApp number" onClose={onClose}>
        <p>
          <strong>{shown(user.phone)}</strong> is linked. You can sign in, or reset your password,
          with a code sent to it on WhatsApp.
        </p>
        <ErrorBox error={remove.error} />
        <div class="dialog-foot">
          <button type="button" class="danger" disabled={remove.busy} onClick={remove.run}>Remove</button>
          <button type="button" onClick={() => setStep('number')}>Change</button>
        </div>
      </Dialog>
    );
  }
  if (step === 'number') {
    return (
      <FormDialog title="Your WhatsApp number" submit="Send code" action={send} onClose={onClose}>
        <p>Add your number to sign in, or reset your password, with a code sent on WhatsApp.</p>
        <Field label="WhatsApp number" name="phone" error={send.error}>
          <input {...bind(form, setForm, 'phone')} inputmode="tel" autocomplete="tel" placeholder="98765 43210" autofocus />
        </Field>
        <Field label="Your password" name="password" error={send.error} hint="A linked number can sign in, so we check it is you.">
          <input {...bind(form, setForm, 'password')} type="password" autocomplete="current-password" />
        </Field>
      </FormDialog>
    );
  }
  return (
    <FormDialog title="Your WhatsApp number" submit="Confirm" action={confirm} onClose={onClose}>
      <p>We sent a code to {form.phone} on WhatsApp. Type it here to link the number.</p>
      <Field label="Code" name="code" error={confirm.error}>
        <input {...bind(form, setForm, 'code')} inputmode="numeric" autocomplete="one-time-code" autofocus />
      </Field>
    </FormDialog>
  );
}
