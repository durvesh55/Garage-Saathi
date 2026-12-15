import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { parsePercent, parseRupees, percentText, rupeesText } from '../../../shared/decimal.js';
import { calculateBill, taxTreatment } from '../../../shared/gst.js';
import { stateName } from '../../../shared/states.js';
import { IssueDialog } from '../components/bill-dialogs.jsx';
import { StateSelect } from '../components/customer-form.jsx';
import { MonthPresets } from '../components/month-presets.jsx';
import { Totals } from '../components/totals.jsx';
import { ErrorBox, Field, Loaded, notify, Page } from '../components/ui.jsx';
import {
  CustomerSection, LinesSection, loadCustomer, readLines, toFormLine,
} from '../components/work-form.jsx';
import { api } from '../lib/api.js';
import { money } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate, setLeaveGuard } from '../lib/router.js';

const EMPTY = {
  customer: null, vehicle_id: null, lines: [], discount_type: 'none', discount: '',
  supply_override: '', notes: '', next_service: '',
};

async function loadForm(id, customerId) {
  if (!id) {
    if (!customerId) return EMPTY;
    const { customer } = await api.get(`/customers/${customerId}`);
    return { ...EMPTY, customer, vehicle_id: customer.vehicles[0]?.id ?? null };
  }
  const { bill } = await api.get(`/bills/${id}`);
  if (bill.status !== 'draft') {
    navigate(`/bills/${id}`, { replace: true });
    return null;
  }
  return {
    customer: await loadCustomer(bill),
    vehicle_id: bill.vehicle_id,
    lines: bill.lines.map(toFormLine),
    discount_type: bill.discount_type,
    discount:
      bill.discount_type === 'percent' ? percentText(bill.discount_value)
      : bill.discount_type === 'amount' ? rupeesText(bill.discount_value)
      : '',
    supply_override: bill.supply_override ?? '',
    notes: bill.notes,
    next_service: bill.next_service_date ?? '',
  };
}

export function BillEditor({ id, customerId }) {
  const state = useLoad(() => loadForm(id, customerId), [id]);
  const title = id ? 'Edit draft' : 'New bill';
  return (
    <Page title={title} back={id ? [`/bills/${id}`, 'Draft'] : ['/bills', 'Bills']}>
      <Loaded state={state}>{(initial) => <Editor id={id} initial={initial} />}</Loaded>
    </Page>
  );
}

/** Turns typed text into API numbers, and lists what still needs fixing. */
function readForm(form) {
  const { problems, lines } = readLines(form.lines);
  const parseDiscount = form.discount_type === 'percent' ? parsePercent : parseRupees;
  let discount_value = form.discount_type === 'none' || !form.discount.trim() ? 0 : parseDiscount(form.discount);
  if (discount_value === null) {
    problems.discount = 'Enter a number';
    discount_value = 0;
  }
  return { problems, lines, discount_type: form.discount_type, discount_value };
}

function Editor({ id, initial }) {
  const { garage, canManage } = useSession();
  const [form, setForm] = useState(initial);
  const [issuing, setIssuing] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const billId = useRef(id); // set after the first save, so a retry never makes a second bill
  const set = (changes) => setForm((old) => ({ ...old, ...changes }));
  const setLines = (update) => setForm((old) => ({ ...old, lines: update(old.lines) }));

  useEffect(() => () => setLeaveGuard(null), []);

  const tax = taxTreatment({
    garage, customer: form.customer, supply_override: form.supply_override || null,
  });
  const { problems, lines, totals, discount_type, discount_value } = useMemo(() => {
    const read = readForm(form);
    try {
      return { ...read, totals: calculateBill({ ...read, ...tax }) };
    } catch (error) {
      read.problems.discount = error.message;
      return { ...read, totals: calculateBill({ ...read, ...tax, discount_type: 'none' }) };
    }
  }, [form, tax.gst_applied, tax.inter_state]);

  const save = async () => {
    const body = {
      customer_id: form.customer.id, vehicle_id: form.vehicle_id,
      supply_override: form.supply_override, notes: form.notes, discount_type, discount_value, lines,
      next_service_date: form.vehicle_id && form.next_service ? form.next_service : null,
    };
    const { bill } = billId.current
      ? await api.put(`/bills/${billId.current}`, body)
      : await api.post('/bills', body);
    billId.current = bill.id;
    return bill.id;
  };
  const check = (needsLines) => {
    setShowProblems(true);
    if (!form.customer) throw new Error('Choose a customer first');
    if (Object.keys(problems).length) throw new Error('Fix the highlighted fields first');
    if (needsLines && !lines.length) throw new Error('Add at least one part or labour line first');
  };
  const saveDraft = useAction(async () => {
    check(false);
    await save();
    notify('Draft saved');
    navigate(`/bills/${billId.current}`, { force: true });
  });
  const askToIssue = useAction(async () => {
    check(true);
    setIssuing(true);
  });

  useEffect(() => {
    saveDraft.clearError();
    askToIssue.clearError();
    setLeaveGuard(form === initial ? null : 'Leave without saving this bill?');
  }, [form]);

  return (
    <div class="editor">
      <div class="stack">
        <CustomerSection form={form} set={set} />
        <LinesSection
          lines={form.lines} setLines={setLines} amounts={totals.lines} gstApplied={tax.gst_applied}
          problem={(key) => (showProblems ? problems[key] : undefined)}
        />
      </div>
      <section class="card pad">
        <div class="row">
          <Field label="Discount">
            <select
              value={form.discount_type}
              onChange={(e) => set({ discount_type: e.currentTarget.value, discount: '' })}
            >
              <option value="none">No discount</option>
              <option value="amount">Amount (₹)</option>
              <option value="percent">Percentage (%)</option>
            </select>
          </Field>
          {form.discount_type !== 'none' && (
            <Field label={form.discount_type === 'percent' ? 'Percent off' : 'Rupees off, before GST'} error={problems.discount}>
              <input inputmode="decimal" value={form.discount} onInput={(e) => set({ discount: e.currentTarget.value })} />
            </Field>
          )}
        </div>
        <Field label="Note on the bill (optional)">
          <textarea rows="2" value={form.notes} onInput={(e) => set({ notes: e.currentTarget.value })} />
        </Field>
        {form.vehicle_id && (
          <div class="stack tight">
            <Field label="Next service due (optional)" hint="The vehicle is listed under Reminders as this date gets near.">
              <input
                type="date" min={istDate()} value={form.next_service}
                onInput={(e) => set({ next_service: e.currentTarget.value })}
              />
            </Field>
            <MonthPresets onPick={(next_service) => set({ next_service })} />
          </div>
        )}
        {tax.gst_applied && (
          <details open={Boolean(form.supply_override)}>
            <summary>Taxed in {stateName(tax.place_of_supply)} ({tax.inter_state ? 'IGST' : 'CGST + SGST'})</summary>
            <Field label="Place of supply" hint="Change this only if the automatic choice is wrong.">
              <StateSelect
                blank="Automatic" value={form.supply_override}
                onChange={(e) => set({ supply_override: e.currentTarget.value })}
              />
            </Field>
          </details>
        )}
        <Totals bill={{ ...totals, ...tax }} />
      </section>

      <footer class="bill-bar">
        <ErrorBox error={saveDraft.error ?? askToIssue.error} />
        <div class="grow"><span class="sub">Total</span><strong class="big">{money(totals.grand_total)}</strong></div>
        <button disabled={saveDraft.busy} onClick={() => saveDraft.run()}>Save draft</button>
        {canManage && <button class="primary" disabled={saveDraft.busy} onClick={() => askToIssue.run()}>Issue bill</button>}
      </footer>

      {issuing && (
        <IssueDialog
          bill={totals} save={save} onClose={() => setIssuing(false)}
          onDone={(message, savedId) => { notify(message); navigate(`/bills/${savedId}`, { force: true }); }}
        />
      )}
    </div>
  );
}
