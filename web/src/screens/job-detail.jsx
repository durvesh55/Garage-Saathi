import { useState } from 'preact/hooks';
import { Totals } from '../components/totals.jsx';
import { ErrorBox, FormDialog, Loaded, notify, Page, Plate, StatusTag } from '../components/ui.jsx';
import { WhatsAppButton } from '../components/whatsapp-button.jsx';
import { LineList } from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { ESTIMATE, JOB_STATUS, showDate, showPhone, showTime } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';
import { NEXT_STEP, Promised } from './jobs.jsx';

const STEPS = ['open', 'in_progress', 'ready', 'delivered'];
const EVENTS = {
  created: 'Job card made', updated: 'Job card edited', billed: 'Bill made',
  status_open: 'Moved back to waiting', status_in_progress: 'Work started', status_ready: 'Marked ready',
  status_delivered: 'Handed over', status_cancelled: 'Cancelled',
  estimate_sent: 'Estimate message opened', ready_sent: 'Ready message opened',
  staff_approved: 'Approval recorded', staff_declined: 'Refusal recorded',
  customer_approved: 'Customer approved the estimate', customer_declined: 'Customer declined the estimate',
};

export function JobDetail({ id }) {
  const { canManage } = useSession();
  const [cancelling, setCancelling] = useState(false);
  const state = useLoad(() => api.get(`/jobs/${id}`), [id]);
  const job = state.data?.job;

  const move = useAction(async (status) => {
    await api.post(`/jobs/${id}/status`, { status });
    state.reload();
  });
  const decide = useAction(async (decision) => {
    await api.post(`/jobs/${id}/decision`, { decision });
    notify('Answer recorded');
    state.reload();
  });
  const makeBill = useAction(async () => {
    const { bill } = await api.post(`/jobs/${id}/bill`);
    notify('Draft bill made from this job');
    navigate(`/bills/${bill.id}`);
  });
  const next = job && NEXT_STEP[job.status];
  const cancelled = job?.status === 'cancelled';
  const canBill = job && !job.bill && !cancelled && job.lines.length > 0 && job.estimate_status !== 'declined';

  return (
    <Page
      title={job ? `Job card ${job.job_no}` : 'Job card'} back={['/jobs', 'Jobs']} full
      actions={job && (
        <>
          <a class="button" href={`#/jobs/${id}/edit`}>Edit</a>
          {canBill && <button disabled={makeBill.busy} onClick={() => makeBill.run()}>Make bill</button>}
          {job.bill && <a class="button" href={`#/bills/${job.bill.id}`}>Open bill {job.bill.bill_no ?? '(draft)'}</a>}
          {next && <button class="primary" disabled={move.busy} onClick={() => move.run(next[0])}>{next[1]}</button>}
        </>
      )}
    >
      <ErrorBox error={move.error ?? makeBill.error} />
      <Loaded state={state}>
        {() => (
          <div class="two">
            <div class="stack">
              <section class="card pad">
                <div class="section-head">
                  <Plate regNo={job.vehicle_reg_no} large />
                  {cancelled && <StatusTag status="cancelled" labels={JOB_STATUS} />}
                </div>
                <div>
                  <a href={`#/customers/${job.customer.id}`}><strong>{job.customer.name}</strong></a>
                  <div class="sub">
                    {[showPhone(job.customer.whatsapp), [job.vehicle.make, job.vehicle.model].filter(Boolean).join(' ')]
                      .filter(Boolean).join(' · ')}
                  </div>
                </div>
                {!cancelled && <Steps status={job.status} />}
                <p class="pre">{job.complaint || 'No complaint noted.'}</p>
                <div class="sub">
                  <div>Came in {showTime(job.created_at)}</div>
                  <div>{job.assigned_name ? `Given to ${job.assigned_name}` : 'Not given to anyone yet'}</div>
                  {job.odometer !== null && <div>{job.odometer.toLocaleString('en-IN')} km</div>}
                  {job.promised_date && <div><Promised job={job} /></div>}
                </div>
                {job.notes && <p class="pre sub">Staff note: {job.notes}</p>}
              </section>
              <section class="card pad">
                <h2>Parts and labour</h2>
                {job.lines.length ? (
                  <>
                    <LineList lines={job.lines} gstApplied={job.totals.gst_applied} />
                    <Totals bill={job.totals} />
                  </>
                ) : <p class="empty">Nothing added yet. <a href={`#/jobs/${id}/edit`}>Add parts and labour</a> to make an estimate.</p>}
              </section>
            </div>
            <div class="stack">
              {job.status === 'ready' && canManage && (
                <section class="card pad">
                  <h2>Vehicle is ready</h2>
                  <WhatsAppButton path={`/jobs/${id}/whatsapp`} body={{ kind: 'ready' }} label="Tell the customer" onSent={state.reload} />
                </section>
              )}
              {job.lines.length > 0 && !cancelled && (
                <Estimate job={job} canManage={canManage} decide={decide} onSent={state.reload} />
              )}
              <section class="card pad">
                <h2>History</h2>
                <ul class="list">
                  {job.events.map((event) => (
                    <li key={event.id}>
                      <div class="grow">{EVENTS[event.action]}{event.user_name && <div class="sub">{event.user_name}</div>}</div>
                      <span class="sub">{showTime(event.created_at)}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <div class="actions">
                {['in_progress', 'ready', 'delivered'].includes(job.status) && (
                  <button disabled={move.busy} onClick={() => move.run(STEPS[STEPS.indexOf(job.status) - 1])}>Move back a step</button>
                )}
                {cancelled && <button disabled={move.busy} onClick={() => move.run('open')}>Reopen job</button>}
                {!cancelled && !job.bill && job.status !== 'delivered' && (
                  <button class="danger-text" onClick={() => setCancelling(true)}>Cancel job</button>
                )}
              </div>
            </div>
            {cancelling && (
              <CancelJob id={id} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); state.reload(); }} />
            )}
          </div>
        )}
      </Loaded>
    </Page>
  );
}

const Steps = ({ status }) => (
  <ol class="steps" aria-label="Progress">
    {STEPS.map((step, i) => (
      <li key={step} class={i <= STEPS.indexOf(status) ? 'done' : ''} aria-current={step === status ? 'step' : undefined}>
        {JOB_STATUS[step]}
      </li>
    ))}
  </ol>
);

function Estimate({ job, canManage, decide, onSent }) {
  const open = !job.bill;
  return (
    <section class="card pad">
      <div class="section-head">
        <h2>Estimate</h2>
        <StatusTag status={job.estimate_status} labels={ESTIMATE} />
      </div>
      <p class="sub">
        {job.estimate_status === 'approved' ? 'The customer agreed to these parts and prices.'
          : job.estimate_status === 'declined' ? 'Change the estimate and send it again, or record their approval.'
          : 'Send it to the customer, and record their answer here if they tell you directly.'}
      </p>
      {canManage && open && job.estimate_status !== 'approved' && (
        <>
          <WhatsAppButton
            path={`/jobs/${job.id}/whatsapp`} body={{ kind: 'estimate' }} label="Send estimate" onSent={onSent}
          />
          <div class="actions">
            <button disabled={decide.busy} onClick={() => decide.run('approved')}>They approved</button>
            <button disabled={decide.busy} onClick={() => decide.run('declined')}>They declined</button>
          </div>
        </>
      )}
      <ErrorBox error={decide.error} />
    </section>
  );
}

function CancelJob({ id, onClose, onDone }) {
  const action = useAction(async () => { await api.post(`/jobs/${id}/status`, { status: 'cancelled' }); onDone(); });
  return (
    <FormDialog title="Cancel this job?" submit="Cancel job" danger action={action} onClose={onClose}>
      <p>It leaves the board and the customer’s estimate link stops working. You can reopen it later.</p>
    </FormDialog>
  );
}
