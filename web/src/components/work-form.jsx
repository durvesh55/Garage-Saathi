import { addWords, MicButton } from './mic-button.jsx';
import { useState } from 'preact/hooks';
import { parseQty, parseRupees, percentText, qtyText, rupeesText } from '../../../shared/decimal.js';
import { api } from '../lib/api.js';
import { money, showPhone } from '../lib/format.js';
import { useAction, useSession } from '../lib/hooks.js';
import { CustomerDialog, VehicleDialog } from './customer-form.jsx';
import { DataTable } from './data-table.jsx';
import { Icon } from './icons.jsx';
import { SearchPicker } from './search-picker.jsx';
import { ErrorBox, Field, notify } from './ui.jsx';

// The customer and parts sections that bills and job cards share.

let nextKey = 1;
export const toFormLine = (line) => ({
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

/** Turns typed text into API numbers, and lists what still needs fixing. */
export function readLines(formLines) {
  const problems = {};
  const lines = formLines.map((line) => {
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
  return { problems, lines };
}

/** Loads a saved record's customer, who may have been deleted since. */
export async function loadCustomer({ customer_id, customer: copy, vehicle_id, vehicle }) {
  const customer = await api.get(`/customers/${customer_id}`).then(
    (res) => res.customer,
    (error) => {
      if (error.status !== 404) throw error;
      return { ...copy, id: customer_id, vehicles: [] };
    }
  );
  if (vehicle_id && !customer.vehicles.some((v) => v.id === vehicle_id)) {
    customer.vehicles.push({ ...vehicle, id: vehicle_id });
  }
  return customer;
}

/** `set` merges changes into a form holding { customer, vehicle_id }. */
export function CustomerSection({ form, set, needsVehicle, children }) {
  const [dialog, setDialog] = useState(null);
  const pick = (customer) => {
    set({ customer, vehicle_id: customer.vehicles[0]?.id ?? null });
    setDialog(null);
  };
  return (
    <section class="card pad">
      <h2>{needsVehicle ? 'Customer and vehicle' : 'Customer'}</h2>
      {form.customer ? (
        <>
          <div class="section-head">
            <div><strong>{form.customer.name}</strong><div class="sub">{showPhone(form.customer.whatsapp)}</div></div>
            <div class="actions">
              {!form.customer.walk_in && <button onClick={() => setDialog({ kind: 'edit' })}>Edit</button>}
              <button onClick={() => set({ customer: null, vehicle_id: null })}>Change</button>
            </div>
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
                {(!needsVehicle || !form.customer.vehicles.length) && (
                  <option value="">{needsVehicle ? 'Add a vehicle first' : 'No vehicle'}</option>
                )}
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
          onPick={pick}
          extra={{
            label: (text) => (text ? `+ New customer “${text}”` : '+ New customer'),
            onClick: (text) => setDialog({ kind: 'customer', text }),
          }}
        />
      )}
      {children}
      {dialog?.kind === 'customer' && <CustomerDialog name={dialog.text} onClose={() => setDialog(null)} onSaved={pick} />}
      {dialog?.kind === 'edit' && (
        <CustomerDialog
          customer={form.customer} onClose={() => setDialog(null)}
          onSaved={(customer) => {
            // The list of vehicles stays, so the chosen vehicle stays chosen.
            set({ customer: { ...customer, vehicles: form.customer.vehicles } });
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'vehicle' && (
        <VehicleDialog
          customerId={form.customer.id} onClose={() => setDialog(null)}
          onSaved={(vehicle) => {
            set({ vehicle_id: vehicle.id, customer: { ...form.customer, vehicles: [...form.customer.vehicles, vehicle] } });
            setDialog(null);
          }}
        />
      )}
    </section>
  );
}

/** `setLines` takes a function from the old lines to the new ones. `amounts` are the priced lines. */
export function LinesSection({ lines, setLines, amounts, gstApplied, problem }) {
  const { garage, gstRates, aiHelper } = useSession();
  const addItem = (item) => setLines((old) => {
    const same = old.find((l) => l.item_id === item.id);
    const qty = same && parseQty(same.qty);
    if (qty) return old.map((l) => (l === same ? { ...l, qty: qtyText(qty + 1000) } : l));
    return [...old, toFormLine({ ...item, item_id: item.id, qty: 1000 })];
  });
  const addOneOff = (name) => setLines((old) => [...old, toFormLine({
    type: 'part', name, unit: 'pc', qty: 1000, unit_price: null, gst_rate: garage.default_gst_rate,
  })]);
  const addSuggested = (found) => setLines((old) => [
    ...old,
    ...found.map((line) => toFormLine({ ...line, gst_rate: line.gst_rate ?? garage.default_gst_rate })),
  ]);
  return (
    <section class="card pad">
      <h2>Parts and labour</h2>
      {aiHelper && <NoteHelper onLines={addSuggested} />}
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
          label: (text) => (text ? `+ Add “${text}” just this once` : '+ Add something not in the price book'),
          onClick: addOneOff,
        }}
      />
      {lines.map((line, i) => (
        <Line
          key={line.key} line={line} amounts={amounts[i]} gstApplied={gstApplied} rates={gstRates}
          problem={(field) => problem(`${line.key}.${field}`)}
          onChange={(changes) => setLines((old) => old.map((l) => (l.key === line.key ? { ...l, ...changes } : l)))}
          onRemove={() => setLines((old) => old.filter((l) => l.key !== line.key))}
        />
      ))}
      {!lines.length && <p class="empty">Nothing added yet.</p>}
    </section>
  );
}

function NoteHelper({ onLines }) {
  const [note, setNote] = useState('');
  const action = useAction(async () => {
    if (!note.trim()) throw new Error('Write what was done first');
    const { lines } = await api.post('/assistant/lines', { note });
    if (!lines.length) throw new Error('No parts or labour found in that note. Try adding more detail.');
    onLines(lines);
    setNote('');
    notify(`Added ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}. Check the quantities and prices.`);
  });
  return (
    <div class="helper">
      <Field label="Describe the work, and AI fills in the lines" hint="English, Hindi or Marathi. Check every line before billing.">
        <textarea
          rows="2" maxLength="1000" placeholder="Oil and filter badla, aage ke brake pad naye" value={note}
          onInput={(e) => { setNote(e.currentTarget.value); action.clearError(); }}
        />
      </Field>
      <MicButton onText={(words) => { setNote((old) => addWords(old, words)); action.clearError(); }} />
      <ErrorBox error={action.error} />
      <button disabled={action.busy} onClick={() => action.run()}>
        <Icon name="spark" />{action.busy ? 'Reading…' : 'Fill in lines'}
      </button>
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

/** The priced lines of a saved bill, job card or estimate. */
export const LineList = ({ lines, gstApplied }) => (
  <DataTable
    label="Parts and labour" rows={lines.map((line, i) => ({ ...line, id: i }))}
    columns={[
      {
        key: 'name', label: 'Item', phone: 'title',
        show: (l) => <span class="named"><span class={`kind ${l.type}`}><Icon name={l.type === 'part' ? 'part' : 'wrench'} /></span>{l.name}</span>,
      },
      { key: 'qty', label: 'Quantity', numeric: true, show: (l) => `${qtyText(l.qty)} ${l.unit}` },
      { key: 'price', label: 'Rate', numeric: true, show: (l) => money(l.unit_price) },
      ...(gstApplied ? [{ key: 'gst', label: 'GST', numeric: true, show: (l) => `${percentText(l.gst_rate)}%` }] : []),
      { key: 'amount', label: 'Amount', numeric: true, phone: 'end', show: (l) => money(l.gross) },
    ]}
  />
);
