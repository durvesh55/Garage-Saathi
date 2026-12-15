import { useState } from 'preact/hooks';
import { ActionForm, bind, ErrorBox, Field } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { Pitch } from './login.jsx';

/** Opened from the one-time link in a password reset email. */
export function ResetPassword({ token, onDone }) {
  const [form, setForm] = useState({ password: '' });
  const [done, setDone] = useState(false);
  const action = useAction(async () => {
    await api.post('/auth/reset', { token, password: form.password });
    setDone(true);
  });
  if (done) {
    return (
      <Pitch>
        <h1>Password changed</h1>
        <p>You have been signed out everywhere. Sign in with your new password.</p>
        <button class="primary wide" onClick={onDone}>Sign in</button>
      </Pitch>
    );
  }
  return (
    <Pitch>
      <h1>Choose a new password</h1>
      <ActionForm class="card" action={action}>
        <Field label="New password" name="password" error={action.error} hint="At least 8 characters">
          <input {...bind(form, setForm, 'password')} type="password" autocomplete="new-password" />
        </Field>
        <ErrorBox error={action.error} />
        <button class="primary wide" disabled={action.busy}>
          {action.busy ? 'Please wait…' : 'Change password'}
        </button>
      </ActionForm>
      <button class="plain" onClick={onDone}>Back to sign in</button>
    </Pitch>
  );
}
