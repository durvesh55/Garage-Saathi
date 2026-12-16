import { useState } from 'preact/hooks';
import { ActionForm, ErrorBox, Loaded, RegNo } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { JOB_STATUS, showDate, showTime } from '../lib/format.js';
import { useAction, useLoad } from '../lib/hooks.js';
import { blankVisit, VisitFields } from './appointments.jsx';
import { Sheet } from './public.jsx';

// The booking page and the job tracking page, for customers without an account.

export function PublicBook({ token }) {
  const state = useLoad(() => api.get(`/public/book/${token}`), [token]);
  const [form, setForm] = useState(blankVisit);
  const [sent, setSent] = useState(false);
  const action = useAction(async () => {
    await api.post(`/public/book/${token}`, form);
    setSent(true);
  });
  return (
    <Loaded state={state}>
      {({ garage }) => (
        <Sheet title="Book a visit" garage={garage}>
          {sent ? (
            <p class="verdict good" role="status">Request sent. The garage will confirm your time.</p>
          ) : (
            <ActionForm class="card pad" action={action}>
              <h2>Book a visit</h2>
              <VisitFields form={form} setForm={setForm} error={action.error} />
              <ErrorBox error={action.error} />
              <button class="primary wide" disabled={action.busy}>{action.busy ? 'Sending…' : 'Ask for this time'}</button>
            </ActionForm>
          )}
        </Sheet>
      )}
    </Loaded>
  );
}

const STAGES = ['open', 'in_progress', 'ready', 'delivered'];
const NOTE = {
  open: 'Your vehicle is in the garage, waiting for work to start.',
  in_progress: 'Work is going on.',
  ready: 'Your vehicle is ready to collect.',
  delivered: 'Handed over. Thank you!',
  cancelled: 'This job was cancelled. Call the garage if that is a surprise.',
};

export function PublicTrack({ token }) {
  const state = useLoad(() => api.get(`/public/track/${token}`), [token]);
  return (
    <Loaded state={state}>
      {({ job }) => (
        <Sheet title="Your vehicle" garage={job.garage}>
          <section class="card pad">
            <div><RegNo regNo={job.vehicle_reg_no} large /></div>
            <p role="status"><strong>{NOTE[job.status]}</strong></p>
            {job.promised_date && ['open', 'in_progress'].includes(job.status) && (
              <p class="sub">Expected by {showDate(job.promised_date)}</p>
            )}
          </section>
          {job.status !== 'cancelled' && (
            <ol class="timeline card pad" aria-label="Progress">
              {STAGES.map((stage, i) => {
                const done = i <= STAGES.indexOf(job.status);
                return (
                  <li key={stage} class={done ? 'done' : ''} aria-current={stage === job.status ? 'step' : undefined}>
                    <strong>{JOB_STATUS[stage]}</strong>
                    <span class="sub">{done && job.reached[stage] ? showTime(job.reached[stage]) : ''}</span>
                  </li>
                );
              })}
            </ol>
          )}
          {job.estimate_waiting && <a class="button primary wide" href={`#/estimate/${token}`}>See and approve the estimate</a>}
          <button class="wide" onClick={state.reload}>Refresh</button>
        </Sheet>
      )}
    </Loaded>
  );
}
