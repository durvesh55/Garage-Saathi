import { cloneElement } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { showRegNo, STATUS } from '../lib/format.js';
import { t } from '../lib/i18n.js';
import { Icon } from './icons.jsx';

/** Label, control, hint and error, wired together for screen readers. */
export function Field({ label, hint, error, name, children, class: className = '' }) {
  const id = useId();
  const message = error?.fields?.[name] ?? (typeof error === 'string' ? error : null);
  const note = message ?? hint;
  return (
    <div class={`field ${className}`}>
      <label for={id}>{label}</label>
      {cloneElement(children, {
        id,
        'aria-invalid': message ? 'true' : undefined,
        'aria-describedby': note ? `${id}-note` : undefined,
      })}
      {note && <p id={`${id}-note`} class={message ? 'note bad' : 'note'}>{note}</p>}
    </div>
  );
}

/** Binds a text input to one key of a form state object. */
export const bind = (form, setForm, key) => ({
  value: form[key] ?? '',
  onInput: (event) => {
    const { value } = event.currentTarget;
    setForm((old) => ({ ...old, [key]: value }));
  },
});

export const ErrorBox = ({ error }) =>
  error ? <p class="error-box" role="alert">{error.message}</p> : null;

/** Shows loading and error states until there is something to render. */
export function Loaded({ state, children }) {
  if (state.error) {
    return (
      <div class="empty">
        <ErrorBox error={state.error} />
        <button onClick={state.reload}>Try again</button>
      </div>
    );
  }
  if (!state.data) return <p class="empty">Loading…</p>;
  return children(state.data);
}

export const Empty = ({ icon, children }) => (
  <div class="card empty">{icon && <Icon name={icon} />}<div>{children}</div></div>
);
export const StatusTag = ({ status, labels = STATUS }) => <span class={`tag ${status}`}>{labels[status]}</span>;
export const RegNo = ({ regNo, large }) => (
  <span class={large ? 'reg large' : 'reg'}><Icon name="car" />{showRegNo(regNo)}</span>
);
export const Avatar = ({ name }) => (
  <span class="avatar" aria-hidden="true">
    {name.split(/\s+/).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase()}
  </span>
);

/** Labelled details in a row. items: [label, value], and empty values are skipped. */
export const Facts = ({ items }) => (
  <dl class="facts">
    {items.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
);

export function Page({ title, back, actions, children }) {
  useEffect(() => { document.title = t(`${title} · Garage Saathi`); }, [title]);
  return (
    <main>
      <header class="page-head">
        <div>
          {back && <a class="back" href={`#${back[0]}`}>‹ {back[1]}</a>}
          <h1>{title}</h1>
        </div>
        {actions && <div class="actions">{actions}</div>}
      </header>
      {children}
    </main>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef();
  const titleId = useId();
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div class="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" class="plain" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      {children}
    </dialog>
  );
}

/** A form that runs `action`, and drops its old error once the user edits. */
export const ActionForm = ({ action, children, ...props }) => (
  <form
    {...props} noValidate onInput={action.clearError}
    onSubmit={(event) => { event.preventDefault(); action.run(); }}
  >
    {children}
  </form>
);

/** A dialog holding a form with a submit button and its error. */
export function FormDialog({ title, submit, action, onClose, danger, children }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <ActionForm action={action}>
        {children}
        <ErrorBox error={action.error} />
        <div class="dialog-foot">
          <button type="button" onClick={onClose}>Back</button>
          <button class={danger ? 'danger' : 'primary'} disabled={action.busy}>
            {action.busy ? 'Please wait…' : submit}
          </button>
        </div>
      </ActionForm>
    </Dialog>
  );
}

export function Pager({ data, onPage }) {
  const pages = Math.ceil(data.total / data.limit);
  if (pages <= 1) return null;
  return (
    <nav class="pager" aria-label="Pages">
      <button disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
      <span>Page {data.page} of {pages}</span>
      <button disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}>Next</button>
    </nav>
  );
}

let showToast = () => {};
export const notify = (text) => showToast({ text });
export function Toast() {
  const [toast, setToast] = useState(null); // a new object restarts the timer
  showToast = setToast;
  useEffect(() => {
    if (!toast) return undefined;
    // Stock warnings are longer, so give them time to be read.
    const timer = setTimeout(() => setToast(null), toast.text.length > 40 ? 10000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  return <div class="toast" role="status">{toast?.text}</div>;
}
