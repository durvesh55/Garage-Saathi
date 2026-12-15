import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  parsePercent, parseQty, parseRupees, percentText, qtyText, rupeesText,
} from '../../../shared/decimal.js';
import { calculateBill, taxTreatment } from '../../../shared/gst.js';
import { stateName } from '../../../shared/states.js';
import { IssueDialog } from '../components/bill-dialogs.jsx';
import { CustomerDialog, StateSelect, VehicleDialog } from '../components/customer-form.jsx';
import { SearchPicker } from '../components/search-picker.jsx';
import { Totals } from '../components/totals.jsx';
import { ErrorBox, Field, Loaded, notify, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money, showPhone } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate, setLeaveGuard } from '../lib/router.js';

let nextKey = 1;
const toFormLine = (line) => ({
  key: nextKey++,
  item_id: line.item_id ?? null,
  type: line.type,
  name: line.name,
  hsn_sac: line.hsn_sac ?? null,
  unit: line.unit,
  qty: qtyText(line.qty ?? 1000),
  price: line.unit_price === null ? '' : rupeesText(line.unit_price),
  gst_rate: line.gst_rate,
});

const EMPTY = {
  customer: null, vehicle_id: null, lines: [], discount_type: 'none', discount: '',
  supply_override: '', notes: '',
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
  // A customer deleted after the draft was made still shows from the bill's copy.
  const customer = await api.get(`/customers/${bill.customer_id}`).then(
    (res) => res.customer,
    (error) => {
      if (error.status !== 404) throw error;
      return { ...bill.customer, id: bill.customer_id, vehicles: [] };
    }
  );
  if (bill.vehicle_id && !customer.vehicles.some((v) => v.id === bill.vehicle_id)) {
    customer.vehicles.push({ ...bill.vehicle, id: bill.vehicle_id });
  }
  return {
    customer,
    vehicle_id: bill.vehicle_id,
    lines: bill.lines.map(toFormLine),
    discount_type: bill.discount_type,
    discount:
      bill.discount_type === 'percent' ? percentText(bill.discount_value)
      : bill.discount_type === 'amount' ? rupeesText(bill.discount_value)
      : '',
    supply_override: bill.supply_override ?? '',
    notes: bill.notes,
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
  const problems = {};
  const lines = form.lines.map((line) => {
    const qty = parseQty(line.qty);
    const unit_price = parseRupees(line.price);
    if (!qty) problems[`${line.key}.qty`] = 'Enter a quantity';
    if (unit_price === null) problems[`${line.key}.price`] = 'Enter a price';
    if (!line.name.trim()) problems[`${line.key}.name`] = 'Enter a name';
    return {
      item_id: line.item_id, type: line.type, name: line.name, hsn_sac: line.hsn_sac, unit: line.unit,
      qty: qty ?? 0, unit_price: unit_price ?? 0, gst_rate: line.gst_rate,
    };
  });
  const parseDiscount = form.discount_type === 'percent' ? parsePercent : parseRupees;
  let discount_value = form.discount_type === 'none' || !form.discount.trim() ? 0 : parseDiscount(form.discount);
  if (discount_value === null) {
    problems.discount = 'Enter a number';
    discount_value = 0;
  }
  return { problems, lines, discount_type: form.discount_type, discount_value };
}

function Editor({ id, initial }) {
  const { garage, gstRates, canManage } = useSession();
  const [form, setForm] = useState(initial);
  const [dialog, setDialog] = useState(null);
  const [showProblems, setShowProblems] = useState(false);
  const billId = useRef(id); // set after the first save, so a retry never makes a second bill
  const set = (changes) => setForm((old) => ({ ...old, ...changes }));
  const setLine = (key, changes) =>
    setForm((old) => ({ ...old, lines: old.lines.map((l) => (l.key === key ? { ...l, ...changes } : l)) }));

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
    setDialog({ kind: 'issue' });
  });

  useEffect(() => {
    saveDraft.clearError();
    askToIssue.clearError();
    setLeaveGuard(form === initial ? null : 'Leave without saving this bill?');
  }, [form]);

  const pickCustomer = (customer) => {
    set({ customer, vehicle_id: customer.vehicles[0]?.id ?? null });
    setDialog(null);
  };
  const addItem = (item) => {
    const same = form.lines.find((l) => l.item_id === item.id);
    const qty = same && parseQty(same.qty);
    if (qty) setLine(same.key, { qty: qtyText(qty + 1000) });
    else set({ lines: [...form.lines, toFormLine({ ...item, item_id: item.id, qty: 1000 })] });
  };
  const addOneOff = (name) =>
    set({
      lines: [...form.lines, toFormLine({
        type: 'part', name, unit: 'pc', qty: 1000, unit_price: null, gst_rate: garage.default_gst_rate,
      })],
    });
  const problem = (key) => (showProblems ? problems[key] : undefined);

  return (
    <div class="editor">
      <section class="card pad">
        <h2>Customer</h2>
        {form.customer ? (
          <>
            <div class="section-head">
              <div><strong>{form.customer.name}</strong><div class="sub">{showPhone(form.customer.whatsapp)}</div></div>
              <button onClick={() => set({ customer: null, vehicle_id: null })}>Change</button>
            </div>
            <div class="row bottom">
              <Field label="Vehicle">
                <select
                  value={form.vehicle_id ?? ''}
                  onChange={(e) => set({ vehicle_id: Number(e.currentTarget.value) || null })}
                >
                  {form.customer.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>{[v.reg_no, v.make, v.model].filter(Boolean).join(' ')}</option>
                  ))}
                  <option value="">No vehicle</option>
                </select>
              </Field>
              <button onClick={() => setDialog({ kind: 'vehicle' })}>Add vehicle</button>
            </div>
          </>
        ) : (
          <SearchPicker
            label="Find customer" placeholder="Name, phone or vehicle number"
            search={async (q) => (await api.get('/customers', { q, limit: 8 })).customers}
            option={(c) => (
              <><strong>{c.name}</strong>
                <div class="sub">{[showPhone(c.whatsapp), ...c.vehicles.map((v) => v.reg_no)].join(' · ')}</div></>
            )}
            onPick={pickCustomer}
            extra={{
              label: (text) => (text ? `+ New customer “${text}”` : '+ New customer'),
              onClick: (text) => setDialog({ kind: 'customer', text }),
            }}
          />
        )}
      </section>

      <section class="card pad">
        <h2>Parts and labour</h2>
        <SearchPicker
          label="Add from price book" placeholder="Search parts and labour"
          search={async (q) => (await api.get('/items', { q, limit: 8 })).items}
          option={(item) => (
            <div class="section-head">
              <div>
                <strong>{item.name}</strong>
                <div class="sub">{item.track_stock ? `${qtyText(item.stock_qty)} ${item.unit} in stock` : item.category}</div>
              </div>
              <span class="amount">{money(item.unit_price)}</span>
            </div>
          )}
          onPick={addItem}
          extra={{
            label: (text) => (text ? `+ Add “${text}” to this bill only` : '+ Add an item to this bill only'),
            onClick: addOneOff,
          }}
        />
        {form.lines.map((line, i) => (
          <Line
            key={line.key} line={line} amounts={totals.lines[i]} gstApplied={tax.gst_applied}
            rates={gstRates} problem={(field) => problem(`${line.key}.${field}`)}
            onChange={(changes) => setLine(line.key, changes)}
            onRemove={() => set({ lines: form.lines.filter((l) => l !== line) })}
          />
        ))}
        {!form.lines.length && <p class="empty">Nothing added yet.</p>}
      </section>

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

      {dialog?.kind === 'customer' && <CustomerDialog name={dialog.text} onClose={() => setDialog(null)} onSaved={pickCustomer} />}
      {dialog?.kind === 'vehicle' && (
        <VehicleDialog
          customerId={form.customer.id} onClose={() => setDialog(null)}
          onSaved={(vehicle) => {
            set({ vehicle_id: vehicle.id, customer: { ...form.customer, vehicles: [...form.customer.vehicles, vehicle] } });
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'issue' && (
        <IssueDialog
          bill={totals} save={save} onClose={() => setDialog(null)}
          onDone={(message, savedId) => { notify(message); navigate(`/bills/${savedId}`, { force: true }); }}
        />
      )}
    </div>
  );
}

function Line({ line, amounts, gstApplied, rates, problem, onChange, onRemove }) {
  const input = (field) => ({
    value: line[field],
    onInput: (event) => onChange({ [field]: event.currentTarget.value }),
  });
  const options = rates.includes(line.gst_rate) ? rates : [...rates, line.gst_rate];
  return (
    <div class="line" role="group" aria-label={line.name || 'New line'}>
      <div class="section-head">
        {line.item_id ? <strong>{line.name}</strong> : (
          <div class="row grow">
            <Field label="Name" error={problem('name')}><input {...input('name')} /></Field>
            <Field label="Type">
              <select value={line.type} onChange={(e) => onChange({ type: e.currentTarget.value })}>
                <option value="part">Part</option>
                <option value="labour">Labour</option>
              </select>
            </Field>
          </div>
        )}
        <button class="plain danger-text" aria-label={`Remove ${line.name || 'line'}`} onClick={onRemove}>Remove</button>
      </div>
      <div class="line-fields">
        <Field label={`Qty (${line.unit})`} error={problem('qty')}><input inputmode="decimal" {...input('qty')} /></Field>
        <Field label="Price (₹)" error={problem('price')}><input inputmode="decimal" {...input('price')} /></Field>
        {gstApplied && (
          <Field label="GST">
            <select value={line.gst_rate} onChange={(e) => onChange({ gst_rate: Number(e.currentTarget.value) })}>
              {options.map((rate) => <option key={rate} value={rate}>{percentText(rate)}%</option>)}
            </select>
          </Field>
        )}
        <div class="amount"><span class="sub">Amount</span>{money(amounts.gross)}</div>
      </div>
    </div>
  );
}
