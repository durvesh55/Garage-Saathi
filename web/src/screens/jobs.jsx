import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { DataTable, useSort } from '../components/data-table.jsx';
import { Icon } from '../components/icons.jsx';
import { Empty, ErrorBox, Loaded, Page, Pager, RegNo, StatusTag } from '../components/ui.jsx';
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

export function Promised({ job }) {
  if (!job.promised_date) return null;
  const late = job.promised_date < istDate() && ['open', 'in_progress'].includes(job.status);
  return late
    ? <span class="bad">{showDate(job.promised_date)} (late)</span>
    : <span>{showDate(job.promised_date)}</span>;
}

function NextStep({ job, onMoved }) {
  const step = NEXT_STEP[job.status];
  const action = useAction(async () => {
    await api.post(`/jobs/${job.id}/status`, { status: step[0] });
    onMoved();
  });
  if (!step) return null;
  return (
    <>
      <button aria-label={`${step[1]}: ${job.vehicle_reg_no}`} disabled={action.busy} onClick={() => action.run()}>{step[1]}</button>
      <ErrorBox error={action.error} />
    </>
  );
}

const estimate = (job) =>
  job.estimate_status === 'none'
    ? <span class="sub">Not sent</span>
    : <StatusTag status={job.estimate_status} labels={ESTIMATE} />;

const columns = (onMoved) => [
  { key: 'no', label: 'No.', sort: 'job_no', descFirst: true, phone: 'off', show: (j) => j.job_no },
  { key: 'vehicle', label: 'Vehicle', sort: 'vehicle_reg_no', phone: 'title', show: (j) => <RegNo regNo={j.vehicle_reg_no} /> },
  { key: 'customer', label: 'Customer', sort: 'customer_name', show: (j) => j.customer_name },
  { key: 'complaint', label: 'Complaint', phone: 'off', show: (j) => <span class="clamp">{j.complaint}</span> },
  { key: 'status', label: 'Status', sort: 'status', phone: 'lead', show: (j) => <StatusTag status={j.status} labels={JOB_STATUS} /> },
  { key: 'estimate', label: 'Estimate', phone: 'off', show: estimate },
  { key: 'staff', label: 'Given to', phone: 'off', show: (j) => j.assigned_name },
  {
    key: 'due', label: 'Promised', sort: 'promised_date', nowrap: true, phone: 'foot',
    show: (j) => j.promised_date && <><span class="phone-only">Promised </span><Promised job={j} /></>,
  },
  {
    key: 'total', label: 'Estimate total', sort: 'grand_total', descFirst: true, numeric: true, phone: 'end',
    show: (j) => (j.grand_total > 0 ? money(j.grand_total) : ''),
  },
  { key: 'act', label: '', numeric: true, phone: 'act', show: (j) => <NextStep job={j} onMoved={onMoved} /> },
];

/** status: one stage, "all", or empty for everything still in the garage. */
export function Jobs({ status, view }) {
  const board = view === 'board';
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useSort('', () => setPage(1));
  const q = useDebounced(text.trim());
  const state = useLoad(
    () => api.get('/jobs', {
      q, sort,
      status: board ? 'active' : { '': 'active', all: '' }[status] ?? status,
      page: board ? 1 : page,
      limit: board ? 200 : 50,
    }),
    [q, status, board, page, sort]
  );
  const counts = state.data?.counts;
  const inGarage = counts && STAGES.reduce((sum, key) => sum + counts[key], 0);
  const filters = [['', 'In the garage', inGarage], ...STAGES.map((key) => [key, JOB_STATUS[key], counts?.[key]]), ['all', 'All jobs']];

  return (
    <Page
      title="Jobs"
      actions={
        <>
          <a class="button" href="#/appointments">Appointments</a>
          <a class="button primary" href="#/jobs/new"><Icon name="plus" />New job card</a>
        </>
      }
    >
      <div class="toolbar">
        <div class="segments" role="group" aria-label="View">
          <button aria-pressed={!board} onClick={() => navigate('/jobs')}><Icon name="table" />Table</button>
          <button aria-pressed={board} onClick={() => navigate('/jobs?view=board')}><Icon name="board" />Board</button>
        </div>
        {!board && (
          <div class="segments" role="group" aria-label="Show">
            {filters.map(([key, label, count]) => (
              <button
                key={key} aria-pressed={key === status}
                onClick={() => { setPage(1); navigate(key ? `/jobs?status=${key}` : '/jobs'); }}
              >
                {label}{count !== undefined && ` (${count})`}
              </button>
            ))}
          </div>
        )}
        <div class="filters">
          <input
            type="search" aria-label="Search jobs" placeholder="Vehicle, customer or complaint"
            value={text} onInput={(e) => { setText(e.currentTarget.value); setPage(1); }}
          />
        </div>
      </div>
      <Loaded state={state}>
        {(data) => {
          if (board) return <Board jobs={data.jobs} onMoved={state.reload} />;
          if (!data.jobs.length) {
            return <Empty icon="wrench">{q ? `Nothing matches “${q}”.` : 'No job cards here. Make one when a vehicle comes in.'}</Empty>;
          }
          return (
            <>
              <DataTable
                label="Jobs" columns={columns(state.reload)} rows={data.jobs}
                href={(job) => `#/jobs/${job.id}`} sort={sort} onSort={setSort}
              />
              <Pager data={data} onPage={setPage} />
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

function Board({ jobs, onMoved }) {
  const [stage, setStage] = useState('open'); // phones show one stage at a time
  const inStage = (key) => jobs.filter((job) => job.status === key);
  return (
    <>
      <div class="segments narrow-only" role="group" aria-label="Stage">
        {STAGES.map((key) => (
          <button key={key} aria-pressed={key === stage} onClick={() => setStage(key)}>
            {JOB_STATUS[key]} ({inStage(key).length})
          </button>
        ))}
      </div>
      <div class="board">
        {STAGES.map((key) => (
          <section key={key} class={`column tone-${key}`} hidden={key !== stage} aria-label={JOB_STATUS[key]}>
            <h2>{JOB_STATUS[key]} <span class="sub">{inStage(key).length}</span></h2>
            {inStage(key).map((job) => (
              <article key={job.id} class="card ticket">
                <div class="section-head">
                  <a class="open-link" href={`#/jobs/${job.id}`}><RegNo regNo={job.vehicle_reg_no} /></a>
                  <span class="amount">{job.grand_total > 0 && money(job.grand_total)}</span>
                </div>
                <div>{job.customer_name}</div>
                {job.complaint && <p class="clamp sub">{job.complaint}</p>}
                <div class="section-head">{estimate(job)}<span class="sub"><Promised job={job} /></span></div>
                <NextStep job={job} onMoved={onMoved} />
              </article>
            ))}
            {!inStage(key).length && <p class="sub">No vehicles here.</p>}
          </section>
        ))}
      </div>
    </>
  );
}
