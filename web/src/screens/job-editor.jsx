import { addWords, MicButton } from '../components/mic-button.jsx';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { calculateBill, taxTreatment } from '../../../shared/gst.js';
import { Totals } from '../components/totals.jsx';
import { bind, ErrorBox, Field, Loaded, notify, Page } from '../components/ui.jsx';
import {
  CustomerSection, LinesSection, loadCustomer, readLines, toFormLine,
} from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { money } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate, setLeaveGuard } from '../lib/router.js';

const EMPTY = {
  customer: null, vehicle_id: null, complaint: '', notes: '', odometer: '', promised_date: '',
  assigned_to: '', lines: [],
};

async function loadForm(id, customerId) {
  const { staff } = await api.get('/jobs/staff');
  if (!id) {
    if (!customerId) return { staff, form: EMPTY };
    const { customer } = await api.get(`/customers/${customerId}`);
    return { staff, form: { ...EMPTY, customer, vehicle_id: customer.vehicles[0]?.id ?? null } };
  }
  const { job } = await api.get(`/jobs/${id}`);
  // Someone who has left can stay on the jobs they already had.
  if (job.assigned_to && !staff.some((s) => s.id === job.assigned_to)) {
    staff.push({ id: job.assigned_to, name: job.assigned_name });
  }
  return {
    staff,
    estimateStatus: job.estimate_status,
    form: {
      customer: await loadCustomer(job),
      vehicle_id: job.vehicle_id,
      complaint: job.complaint,
      notes: job.notes,
      odometer: job.odometer === null ? '' : String(job.odometer),
      promised_date: job.promised_date ?? '',
      assigned_to: job.assigned_to ?? '',
      lines: job.lines.map(toFormLine),
    },
  };
}

export function JobEditor({ id, customerId }) {
  const state = useLoad(() => loadForm(id, customerId), [id]);
  return (
    <Page title={id ? 'Edit job card' : 'New job card'} back={id ? [`/jobs/${id}`, 'Job card'] : ['/jobs', 'Jobs']}>
      <Loaded state={state}>{(data) => <Editor id={id} {...data} initial={data.form} />}</Loaded>
    </Page>
  );
}

function Editor({ id, initial, staff, estimateStatus }) {
  const { garage } = useSession();
  const [form, setForm] = useState(initial);
  const [showProblems, setShowProblems] = useState(false);
  const jobId = useRef(id); // set after the first save, so a retry never makes a second job
  const set = (changes) => setForm((old) => ({ ...old, ...changes }));
  const setLines = (update) => setForm((old) => ({ ...old, lines: update(old.lines) }));

  const tax = taxTreatment({ garage, customer: form.customer, supply_override: null });
  const { problems, lines, totals } = useMemo(() => {
    const read = readLines(form.lines);
    return { ...read, totals: calculateBill({ lines: read.lines, discount_type: 'none', discount_value: 0, ...tax }) };
  }, [form.lines, tax.gst_applied, tax.inter_state]);

  const save = useAction(async () => {
    setShowProblems(true);
    if (!form.customer) throw new Error('Choose a customer first');
    if (!form.vehicle_id) throw new Error('Choose or add the vehicle first');
    const odometer = form.odometer.replace(/[,\s]/g, '');
    if (!/^\d{0,7}$/.test(odometer)) {
      throw Object.assign(new Error('Fix the odometer reading first'), { fields: { odometer: 'Enter whole kilometres' } });
    }
    if (Object.keys(problems).length) throw new Error('Fix the highlighted fields first');
    const body = {
      customer_id: form.customer.id, vehicle_id: form.vehicle_id,
      complaint: form.complaint, notes: form.notes,
      odometer: odometer === '' ? null : Number(odometer),
      promised_date: form.promised_date || null,
      assigned_to: Number(form.assigned_to) || null,
      lines,
    };
    const { job } = jobId.current
      ? await api.put(`/jobs/${jobId.current}`, body)
      : await api.post('/jobs', body);
    jobId.current = job.id;
    notify('Job card saved');
    navigate(`/jobs/${job.id}`, { force: true });
  });

  useEffect(() => () => setLeaveGuard(null), []);
  useEffect(() => {
    save.clearError();
    setLeaveGuard(form === initial ? null : 'Leave without saving this job card?');
  }, [form]);
  const { error } = save;

  return (
    <div class="editor">
      <div class="stack">
        <CustomerSection form={form} set={set} needsVehicle />
        <section class="card pad">
          <h2>What needs doing</h2>
          <Field label="Customer’s complaint" name="complaint" error={error}>
            <textarea rows="3" maxLength="1000" placeholder="Noise from front brakes, service due" {...bind(form, setForm, 'complaint')} />
          </Field>
          <MicButton onText={(words) => set({ complaint: addWords(form.complaint, words) })} />
          <Field label="Notes for staff (customers never see this)" name="notes" error={error}>
            <textarea rows="2" maxLength="1000" {...bind(form, setForm, 'notes')} />
          </Field>
        </section>
        <LinesSection
          lines={form.lines} setLines={setLines} amounts={totals.lines} gstApplied={tax.gst_applied}
          problem={(key) => (showProblems ? problems[key] : undefined)}
        />
      </div>
      <div class="stack">
        <section class="card pad">
          <h2>Details</h2>
          <Field label="Odometer (km)" name="odometer" error={error}>
            <input inputmode="numeric" {...bind(form, setForm, 'odometer')} />
          </Field>
          <Field label="Promised by" name="promised_date" error={error}>
            <input type="date" {...bind(form, setForm, 'promised_date')} />
          </Field>
          <Field label="Given to" name="assigned_to" error={error}>
            <select {...bind(form, setForm, 'assigned_to')}>
              <option value="">Nobody yet</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </section>
        {lines.length > 0 && <section class="card pad"><Totals bill={{ ...totals, ...tax }} /></section>}
        {['sent', 'approved'].includes(estimateStatus) && (
          <p class="sub">The customer has this estimate. If you change parts, labour or prices, send it again for approval.</p>
        )}
      </div>
      <footer class="bill-bar">
        <ErrorBox error={error} />
        <div class="grow"><span class="sub">Estimate</span><strong class="big">{money(totals.grand_total)}</strong></div>
        <button class="primary" disabled={save.busy} onClick={() => save.run()}>{save.busy ? 'Saving…' : 'Save job card'}</button>
      </footer>
    </div>
  );
}
