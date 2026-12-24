import { useState } from 'preact/hooks';
import { InstallButton } from '../components/install-button.jsx';
import { LanguageButton } from '../components/language-button.jsx';
import { Icon } from '../components/icons.jsx';
import { Logo } from '../components/logo.jsx';
import { Browser } from '../components/screens.jsx';
import { ThemeButton } from '../components/theme-button.jsx';
import { ActionForm, bind, ErrorBox, Field } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { useAction, useLoad } from '../lib/hooks.js';
import { WhatsAppCode } from './whatsapp-code.jsx';

const MODES = {
  signin: { title: 'Welcome back', intro: 'Sign in to your garage.', submit: 'Sign in' },
  register: { title: 'Start your garage', intro: 'You can add staff and prices afterwards.', submit: 'Create garage' },
  forgot: { title: 'Forgot your password?', intro: 'We will email you a link to choose a new password.', submit: 'Send link' },
  code: { title: 'Sign in with WhatsApp' },
  'code-reset': { title: 'Reset with WhatsApp' },
};

export const Pitch = ({ children }) => (
  <div class="login">
    <div class="pitch glow">
      <a class="brand" href="#/" aria-label="Garage Saathi, home"><Logo size={46} tagline /></a>
      <ThemeButton />
      <h2>Your whole garage on one screen</h2>
      <ul class="points">
        <li><Icon name="wrench" />See every vehicle and what it is waiting for</li>
        <li><Icon name="bill" />GST bills with a UPI code, sent on WhatsApp</li>
        <li><Icon name="chart" />Know what you billed, collected and are owed</li>
      </ul>
      <Browser />
    </div>
    <main>
      <div class="actions"><LanguageButton class="plain" /><InstallButton class="plain" /></div>
      {children}
    </main>
  </div>
);

/** start: "signin" or "register" */
export function Login({ start, onSignedIn }) {
  const [mode, setMode] = useState(start);
  const [sentTo, setSentTo] = useState(null);
  const { demo, whatsapp_login: whatsapp } = useLoad(() => api.get('/health').catch(() => ({})), []).data ?? {};
  const [form, setForm] = useState({ garage_name: '', name: '', email: '', password: '' });
  const creating = mode === 'register';
  const action = useAction(async () => {
    const { email, password } = form;
    if (mode === 'forgot') {
      await api.post('/auth/forgot', { email });
      setSentTo(email);
      return;
    }
    if (creating) await api.post('/auth/register', form);
    else await api.post('/auth/login', { email, password });
    await onSignedIn();
  });
  const { error } = action;
  const switchTo = (next) => () => {
    action.clearError();
    setSentTo(null);
    setMode(next);
  };

  return (
    <Pitch>
      <h1>{MODES[mode].title}</h1>
      {mode.startsWith('code') ? (
        <WhatsAppCode
          key={mode} purpose={mode === 'code' ? 'signin' : 'reset'}
          onSignedIn={onSignedIn} onBack={switchTo('signin')}
        />
      ) : sentTo ? (
        <p role="status">
          If {sentTo} has an account, a link is on its way. It works for 60 minutes. Check your spam folder too.
        </p>
      ) : (
        <>
          <p>{MODES[mode].intro}</p>
          {demo && mode === 'signin' && (
            <div class="helper">
              <strong>This is a demo with sample data.</strong>
              <button type="button" onClick={() => setForm((old) => ({ ...old, ...demo }))}>Use the demo owner login</button>
            </div>
          )}
          <ActionForm action={action}>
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
            <Field
              label="Email" name="email" error={error}
              hint={creating ? 'Password reset links go here, so check it carefully.' : null}
            >
              <input {...bind(form, setForm, 'email')} type="email" autocomplete="username" />
            </Field>
            {mode !== 'forgot' && (
              <Field label="Password" name="password" error={error} hint={creating ? 'At least 10 characters' : null}>
                <input
                  {...bind(form, setForm, 'password')} type="password"
                  autocomplete={creating ? 'new-password' : 'current-password'}
                />
              </Field>
            )}
            <ErrorBox error={error} />
            <button class="primary wide" disabled={action.busy}>
              {action.busy ? 'Please wait…' : MODES[mode].submit}
            </button>
          </ActionForm>
        </>
      )}
      {mode === 'signin' ? (
        <>
          {whatsapp && <button class="plain" onClick={switchTo('code')}>Sign in with a WhatsApp code</button>}
          <button class="plain" onClick={switchTo('forgot')}>Forgot password?</button>
          <button class="plain" onClick={switchTo('register')}>Register a new garage</button>
        </>
      ) : (
        <>
          {whatsapp && mode === 'forgot' && (
            <button class="plain" onClick={switchTo('code-reset')}>Reset with a WhatsApp code instead</button>
          )}
          <button class="plain" onClick={switchTo('signin')}>Back to sign in</button>
        </>
      )}
    </Pitch>
  );
}
