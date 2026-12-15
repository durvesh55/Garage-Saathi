import { useState } from 'preact/hooks';
import { ActionForm, bind, ErrorBox, Field } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';

export function Login({ onSignedIn }) {
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ garage_name: '', name: '', email: '', password: '' });
  const action = useAction(async () => {
    const { email, password } = form;
    if (creating) await api.post('/auth/register', form);
    else await api.post('/auth/login', { email, password });
    await onSignedIn();
  });
  const { error } = action;
  return (
    <main class="login">
      <h1>Garage Saathi</h1>
      <p>{creating ? 'Set up billing for your garage.' : 'Sign in to your garage.'}</p>
      <ActionForm class="card" action={action}>
        {creating && (
          <>
            <Field label="Garage name" name="garage_name" error={error}>
              <input {...bind(form, setForm, 'garage_name')} autocomplete="organization" />
            </Field>
            <Field label="Your name" name="name" error={error}>
              <input {...bind(form, setForm, 'name')} autocomplete="name" />
            </Field>
          </>
        )}
        <Field label="Email" name="email" error={error}>
          <input {...bind(form, setForm, 'email')} type="email" autocomplete="username" />
        </Field>
        <Field label="Password" name="password" error={error} hint={creating ? 'At least 8 characters' : null}>
          <input
            {...bind(form, setForm, 'password')} type="password"
            autocomplete={creating ? 'new-password' : 'current-password'}
          />
        </Field>
        <ErrorBox error={error} />
        <button class="primary wide" disabled={action.busy}>
          {action.busy ? 'Please wait…' : creating ? 'Create garage' : 'Sign in'}
        </button>
      </ActionForm>
      <button class="plain" onClick={() => setCreating(!creating)}>
        {creating ? 'I already have an account' : 'Register a new garage'}
      </button>
    </main>
  );
}
