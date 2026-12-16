import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { Icon } from '../components/icons.jsx';
import { bind, Empty, ErrorBox, Field, FormDialog, Loaded, notify, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { englishDate, showDate, showPhone } from '../lib/format.js';
import { t } from '../lib/i18n.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';

const STATUS = { requested: 'Waiting for you', booked: 'Booked', done: 'Came in', cancelled: 'Cancelled' };
const TONE = { requested: 'pending', booked: 'partially_paid', done: 'paid', cancelled: 'cancelled' };

export const blankVisit = () => ({
  name: '', phone: '', vehicle: '', visit_date: istDate(), visit_time: '', note: '',
});

/** The fields for asking for a visit, shared with the customer's booking page. */
export function VisitFields({ form, setForm, error }) {
  return (
    <>
      <div class="row">
        <Field label="Name" name="name" error={error}><input {...bind(form, setForm, 'name')} autocomplete="name" /></Field>
        <Field label="Mobile number" name="phone" error={error}>
          <input {...bind(form, setForm, 'phone')} inputmode="tel" autocomplete="tel" />
        </Field>
      </div>
      <Field label="Vehicle (number or model)" name="vehicle" error={error}><input {...bind(form, setForm, 'vehicle')} /></Field>
      <div class="row">
        <Field label="Day" name="visit_date" error={error}>
          <input type="date" min={istDate()} {...bind(form, setForm, 'visit_date')} />
        </Field>
        <Field label="Time (optional)" name="visit_time" error={error}>
          <input type="time" {...bind(form, setForm, 'visit_time')} />
        </Field>
      </div>
      <Field label="What needs doing (optional)" name="note" error={error}>
        <textarea rows="2" {...bind(form, setForm, 'note')} />
      </Field>
    </>
  );
}

function AddDialog({ onClose, onSaved }) {
  const [form, setForm] = useState(blankVisit);
  const action = useAction(async () => {
    await api.post('/appointments', form);
    onSaved();
  });
  return (
    <FormDialog title="New appointment" submit="Book" action={action} onClose={onClose}>
      <VisitFields form={form} setForm={setForm} error={action.error} />
    </FormDialog>
  );
}

function BookingLink() {
  const state = useLoad(() => api.get('/appointments/booking-link'), []);
  if (!state.data) return null;
  const url = `${location.origin}/#${state.data.path}`;
  const copy = () => navigator.clipboard?.writeText(url).then(() => notify('Link copied'));
  return (
    <section class="card pad">
      <h2>Your booking page</h2>
      <p class="sub">Put this link on WhatsApp, Google or your shop board. Requests appear here for you to accept.</p>
      <p class="link-text"><a href={`#${state.data.path}`} target="_blank">{url}</a></p>
      <div class="actions"><button onClick={copy}>Copy link</button></div>
    </section>
  );
}

const confirmLink = (visit, garage) => {
  const when = `${englishDate(visit.visit_date)}${visit.visit_time && ` at ${visit.visit_time}`}`;
  const text = `Hello ${visit.name}, your visit to ${garage.name} is booked for ${when}.`;
  return `https://wa.me/${visit.phone}?text=${encodeURIComponent(text)}`;
};

export function Appointments() {
  const { garage, canManage } = useSession();
  const [adding, setAdding] = useState(false);
  const state = useLoad(() => api.get('/appointments'), []);
  const move = useAction(async (id, status) => {
    await api.post(`/appointments/${id}/status`, { status });
    state.reload();
  });
  return (
    <Page
      title="Appointments" back={['/jobs', 'Jobs']}
      actions={<button class="primary" onClick={() => setAdding(true)}><Icon name="plus" />New appointment</button>}
    >
      <ErrorBox error={move.error} />
      <Loaded state={state}>
        {({ appointments }) => appointments.length ? (
          <ul class="list card">
            {appointments.map((visit) => (
              <li key={visit.id} class="wraps">
                <div class="grow">
                  <strong>{visit.name}</strong> <span class={`tag ${TONE[visit.status]}`}>{STATUS[visit.status]}</span>
                  <div>{showDate(visit.visit_date)} {visit.visit_time}</div>
                  <div class="sub">{[showPhone(visit.phone), visit.vehicle, visit.note].filter(Boolean).join(' · ')}</div>
                </div>
                <div class="actions">
                  {visit.status === 'requested' && (
                    <button class="primary" disabled={move.busy} onClick={() => move.run(visit.id, 'booked')}>Accept</button>
                  )}
                  {visit.status === 'booked' && (
                    <>
                      <a class="button whatsapp" href={confirmLink(visit, garage)} target="_blank" rel="noopener">
                        <Icon name="send" />Confirm
                      </a>
                      <button disabled={move.busy} onClick={() => move.run(visit.id, 'done')}>Came in</button>
                    </>
                  )}
                  {visit.status !== 'done' && (
                    <button
                      class="danger-text" disabled={move.busy}
                      onClick={() => window.confirm(t(`Cancel the visit of ${visit.name}?`)) && move.run(visit.id, 'cancelled')}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty icon="calendar">No visits booked. Add one, or share your booking page.</Empty>}
      </Loaded>
      {canManage && <BookingLink />}
      {adding && (
        <AddDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); notify('Appointment booked'); state.reload(); }} />
      )}
    </Page>
  );
}
