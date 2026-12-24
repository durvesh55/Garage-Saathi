import { useState } from 'preact/hooks';
import { ActionForm, bind, ErrorBox, Field } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';

/**
 * Signing in, or choosing a new password, with a code sent on WhatsApp to the number the
 * person linked to their account. purpose: "signin" or "reset".
 */
export function WhatsAppCode({ purpose, onSignedIn, onBack }) {
  const resetting = purpose === 'reset';
  const [form, setForm] = useState({ phone: '', code: '', password: '' });
  const [sent, setSent] = useState(false);
  const [done, setDone] = useState(false);

  const send = useAction(async () => {
    await api.post('/auth/code/send', { phone: form.phone });
    setSent(true);
  });
  const finish = useAction(async () => {
    const { phone, code, password } = form;
    if (resetting) {
      await api.post('/auth/code/reset', { phone, code, password });
      setDone(true);
    } else {
      await api.post('/auth/code/login', { phone, code });
      await onSignedIn();
    }
  });

  if (done) {
    return (
      <>
        <p role="status">Password changed. You have been signed out everywhere. Sign in with your new password.</p>
        <button class="primary wide" onClick={onBack}>Sign in</button>
      </>
    );
  }

  if (!sent) {
    return (
      <>
        <p>We will send a code to the WhatsApp number linked to your account.</p>
        <ActionForm action={send}>
          <Field label="WhatsApp number" name="phone" error={send.error}>
            <input {...bind(form, setForm, 'phone')} inputmode="tel" autocomplete="tel" placeholder="98765 43210" />
          </Field>
          <ErrorBox error={send.error} />
          <button class="primary wide" disabled={send.busy}>{send.busy ? 'Sending…' : 'Send code'}</button>
        </ActionForm>
      </>
    );
  }

  const again = () => { finish.clearError(); setForm((old) => ({ ...old, code: '' })); setSent(false); };
  return (
    <>
      <p role="status">
        If {form.phone} is linked to an account, a code is on its way on WhatsApp.
        Only numbers added under “Your WhatsApp number” after signing in get codes.
      </p>
      <ActionForm action={finish}>
        <Field label="Code" name="code" error={finish.error}>
          <input {...bind(form, setForm, 'code')} inputmode="numeric" autocomplete="one-time-code" autofocus />
        </Field>
        {resetting && (
          <Field label="New password" name="password" error={finish.error} hint="At least 10 characters">
            <input {...bind(form, setForm, 'password')} type="password" autocomplete="new-password" />
          </Field>
        )}
        <ErrorBox error={finish.error} />
        <button class="primary wide" disabled={finish.busy}>
          {finish.busy ? 'Please wait…' : resetting ? 'Change password' : 'Sign in'}
        </button>
      </ActionForm>
      <button class="plain" onClick={again}>Did not get it? Send again</button>
    </>
  );
}
