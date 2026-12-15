import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { Icon } from '../components/icons.jsx';
import { Empty, ErrorBox, Loaded, Page, Pager, Plate, StatusTag } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { ESTIMATE, JOB_STATUS, money, showDate } from '../lib/format.js';
import { useAction, useDebounced, useLoad } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

const STAGES = ['open', 'in_progress', 'ready'];
export const NEXT_STEP = {
  open: ['in_progress', 'Start work'],
  in_progress: ['ready', 'Mark ready'],
  ready: ['delivered', 'Hand over'],
};

export function Jobs({ view, stage }) {
  return (
    <Page
      title="Jobs" full
      actions={<a class="button primary" href="#/jobs/new"><Icon name="plus" />New job card</a>}
    >
      <div class="segments" role="group" aria-label="Show">
        <button aria-pressed={view !== 'past'} onClick={() => navigate('/jobs')}>In the garage</button>
        <button aria-pressed={view === 'past'} onClick={() => navigate('/jobs?view=past')}>All jobs</button>
      </div>
      {view === 'past' ? <PastJobs /> : <Board key={stage} first={stage} />}
    </Page>
  );
}

function Board({ first }) {
  const [stage, setStage] = useState(STAGES.includes(first) ? first : 'open'); // phones show one stage at a time
  const state = useLoad(() => api.get('/jobs', { status: 'active', limit: 200 }), []);
  return (
    <Loaded state={state}>
      {({ jobs, counts }) => (
        <>
          <div class="segments narrow-only" role="group" aria-label="Stage">
            {STAGES.map((key) => (
              <button key={key} aria-pressed={key === stage} onClick={() => setStage(key)}>
                {JOB_STATUS[key]} ({counts[key]})
              </button>
            ))}
          </div>
          <div class="board">
            {STAGES.map((key) => {
              const inStage = jobs.filter((job) => job.status === key);
              return (
                <section key={key} class="column" hidden={key !== stage} aria-label={JOB_STATUS[key]}>
                  <h2>{JOB_STATUS[key]} <span class="count">{counts[key]}</span></h2>
                  {inStage.map((job) => <Ticket key={job.id} job={job} onMoved={state.reload} />)}
                  {!inStage.length && <p class="card empty">No vehicles here.</p>}
                </section>
              );
            })}
          </div>
        </>
      )}
    </Loaded>
  );
}

export function Promised({ job }) {
  if (!job.promised_date) return null;
  const late = job.promised_date < istDate() && ['open', 'in_progress'].includes(job.status);
  return <span class={late ? 'bad' : undefined}>{late ? 'Late, was due' : 'Due'} {showDate(job.promised_date)}</span>;
}

function Ticket({ job, onMoved }) {
  const [next, label] = NEXT_STEP[job.status];
  const action = useAction(async () => {
    await api.post(`/jobs/${job.id}/status`, { status: next });
    onMoved();
  });
  return (
    <article class={`card ticket ${job.status}`}>
      <div class="section-head">
        <a class="open-link" href={`#/jobs/${job.id}`} aria-label={`Job ${job.job_no}, ${job.vehicle_reg_no}`}>
          <Plate regNo={job.vehicle_reg_no} />
        </a>
        <span class="sub">No. {job.job_no}</span>
      </div>
      <div>
        <strong>{job.customer_name}</strong>
        <p class="complaint sub">{job.complaint || 'No complaint noted'}</p>
      </div>
      <p class="sub">{[job.assigned_name, job.promised_date && <Promised job={job} />].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))}</p>
      <div class="section-head">
        {job.estimate_status === 'none'
          ? <span class="sub">{ESTIMATE.none}</span>
          : <StatusTag status={job.estimate_status} labels={ESTIMATE} />}
        <span class="amount">{job.grand_total > 0 && money(job.grand_total)}</span>
      </div>
      <button disabled={action.busy} onClick={() => action.run()}>{label}</button>
      <ErrorBox error={action.error} />
    </article>
  );
}

function PastJobs() {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(text.trim());
  const state = useLoad(() => api.get('/jobs', { q, page }), [q, page]);
  return (
    <>
      <div class="filters">
        <input
          type="search" aria-label="Search jobs" placeholder="Vehicle, customer or complaint"
          value={text} onInput={(e) => { setText(e.currentTarget.value); setPage(1); }}
        />
      </div>
      <Loaded state={state}>
        {(data) => data.jobs.length ? (
          <>
            <ul class="list card">
              {data.jobs.map((job) => (
                <li key={job.id}>
                  <a class="grow" href={`#/jobs/${job.id}`}>
                    <Plate regNo={job.vehicle_reg_no} /> <StatusTag status={job.status} labels={JOB_STATUS} />
                    <div><strong>{job.customer_name}</strong></div>
                    <div class="sub">{[`No. ${job.job_no}`, showDate(job.created_at), job.complaint].filter(Boolean).join(' · ')}</div>
                  </a>
                  <span class="amount">{money(job.grand_total)}</span>
                </li>
              ))}
            </ul>
            <Pager data={data} onPage={setPage} />
          </>
        ) : <Empty>{q ? `Nothing matches “${q}”.` : 'No job cards yet.'}</Empty>}
      </Loaded>
    </>
  );
}
