import { useState } from 'preact/hooks';
import { istDate } from '../../../shared/dates.js';
import { parseQty, parseRupees, qtyText, rupeesText } from '../../../shared/decimal.js';
import { Icon } from '../components/icons.jsx';
import { bind, Empty, ErrorBox, Field, FormDialog, Loaded, notify, Page } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { METHODS, money, showDate } from '../lib/format.js';
import { needNumber, useAction, useLoad } from '../lib/hooks.js';
import { t } from '../lib/i18n.js';
import { navigate } from '../lib/router.js';

const OUT_CATEGORIES = ['Tea and food', 'Salary', 'Rent', 'Electricity', 'Supplier payment', 'Tools', 'Transport', 'Other expense'];
const IN_CATEGORIES = ['Scrap sold', 'Counter sale', 'Money added', 'Other income'];
const amountOf = (text, field = 'amount') => needNumber(parseRupees, text, field, 'Enter an amount such as 500 or 500.50');

const Method = ({ form, setForm, error }) => (
  <Field label="Paid by" name="method" error={error}>
    <select {...bind(form, setForm, 'method')}>
      {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </Field>
);

function EntryDialog({ direction, date, suppliers, onClose, onSaved }) {
  const categories = direction === 'out' ? OUT_CATEGORIES : IN_CATEGORIES;
  const [form, setForm] = useState({ amount: '', method: 'cash', category: categories[0], note: '', supplier_id: '' });
  const paysSupplier = form.category === 'Supplier payment';
  const action = useAction(async () => {
    await api.post('/cashbook', {
      direction, entry_date: date, amount: amountOf(form.amount), method: form.method,
      category: form.category, note: form.note,
      supplier_id: paysSupplier && form.supplier_id ? Number(form.supplier_id) : null,
    });
    onSaved();
  });
  const { error } = action;
  return (
    <FormDialog title={direction === 'out' ? 'Money paid out' : 'Money received'} submit="Save" action={action} onClose={onClose}>
      <Field label="Amount (₹)" name="amount" error={error}>
        <input {...bind(form, setForm, 'amount')} inputmode="decimal" autofocus />
      </Field>
      <div class="row">
        <Field label="For" name="category" error={error}>
          <select {...bind(form, setForm, 'category')}>
            {categories.map((name) => <option key={name}>{name}</option>)}
          </select>
        </Field>
        <Method form={form} setForm={setForm} error={error} />
      </div>
      {paysSupplier && (
        <Field label="Supplier" name="supplier_id" error={error}>
          <select {...bind(form, setForm, 'supplier_id')}>
            <option value="">Not listed</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Note (optional)" name="note" error={error}><input {...bind(form, setForm, 'note')} /></Field>
      {direction === 'in' && <p class="sub">Bill payments and advances appear by themselves. Add only other money here.</p>}
    </FormDialog>
  );
}

function DayBook() {
  const today = istDate();
  const [date, setDate] = useState(today);
  const [adding, setAdding] = useState(null);
  const state = useLoad(() => api.get('/cashbook', { date }), [date]);
  const suppliers = useLoad(() => api.get('/suppliers'), []);
  const remove = useAction(async (id) => {
    await api.post(`/cashbook/${id}/void`);
    notify('Entry removed');
    state.reload();
  });
  const share = useAction(async (tab) => {
    const { url } = await api.get('/dashboard/day-summary').catch((error) => { tab?.close(); throw error; });
    (tab ?? window).location.href = url;
  });

  return (
    <>
      <div class="toolbar">
        <Field label="Day" class="date-field">
          <input type="date" max={today} value={date} onInput={(e) => setDate(e.currentTarget.value || today)} />
        </Field>
        <div class="actions">
          <button class="money-out" onClick={() => setAdding('out')}>Money out</button>
          <button class="money-in" onClick={() => setAdding('in')}>Money in</button>
          {date === today && (
            <button class="whatsapp" disabled={share.busy} onClick={() => share.run(window.open('', '_blank'))}>
              <Icon name="send" />Send today’s summary
            </button>
          )}
        </div>
      </div>
      <ErrorBox error={share.error ?? remove.error} />
      <Loaded state={state}>
        {(data) => (
          <>
            <dl class="kpis">
              {[
                ['Received', data.received, `${money(data.month.received)} this month`],
                ['Paid out', data.spent, `${money(data.month.spent)} this month`],
                ['Left over', data.received - data.spent, `${money(data.month.received - data.month.spent)} this month`],
                ['Cash in hand', data.cash_in_hand, 'Cash only, from this day'],
              ].map(([label, value, note]) => (
                <div class="card kpi" key={label}><dt>{label}</dt><dd>{money(value)}</dd><dd class="sub">{note}</dd></div>
              ))}
            </dl>
            {data.entries.length ? (
              <ul class="list card">
                {data.entries.map((entry) => (
                  <li key={`${entry.kind}-${entry.id}`}>
                    <div class="grow">
                      {entry.link ? <a href={`#${entry.link}`}>{entry.label}</a> : <strong>{entry.label}</strong>}
                      <div class="sub">{[entry.detail, METHODS[entry.method]].filter(Boolean).join(' · ')}</div>
                    </div>
                    <span class={entry.direction === 'in' ? 'amount good' : 'amount bad'}>
                      {entry.direction === 'in' ? '+' : '−'} {money(entry.amount)}
                    </span>
                    {entry.kind === 'entry' && !entry.locked && (
                      <button class="danger-text" disabled={remove.busy} aria-label={`Remove ${entry.label}`} onClick={() => window.confirm(t('Remove this entry?')) && remove.run(entry.id)}>Remove</button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <Empty icon="wallet">No money in or out on {showDate(date)}.</Empty>}
          </>
        )}
      </Loaded>
      {adding && (
        <EntryDialog
          direction={adding} date={date} suppliers={suppliers.data?.suppliers ?? []} onClose={() => setAdding(null)}
          onSaved={() => { setAdding(null); notify('Saved'); state.reload(); }}
        />
      )}
    </>
  );
}

const blankLine = { item_id: '', qty: '1', cost: '' };
const KINDS = {
  purchase: ['Parts bought', 'Save purchase'],
  order: ['New purchase order', 'Save order'],
  receive: ['Parts received', 'Add to stock'],
};

/** One form for buying parts, ordering them, and receiving an order. */
function PurchaseDialog({ kind, order, parts, suppliers, onClose, onSaved }) {
  const ordering = kind === 'order';
  const [form, setForm] = useState({
    supplier_id: String(order?.supplier_id ?? ''), paid: '', method: 'cash', note: order?.note ?? '',
  });
  const [lines, setLines] = useState(() => order
    ? order.lines.map((l) => ({ item_id: String(l.item_id), qty: qtyText(l.qty), cost: l.cost ? rupeesText(l.cost) : '' }))
    : [{ ...blankLine }]);
  const change = (i, key) => (event) => {
    const { value } = event.currentTarget;
    setLines((old) => old.map((line, n) => (n === i ? { ...line, [key]: value } : line)));
  };
  const total = lines.reduce((sum, l) => sum + Math.round(((parseQty(l.qty) ?? 0) * (parseRupees(l.cost) ?? 0)) / 1000), 0);
  const action = useAction(async () => {
    const chosen = lines.filter((l) => l.item_id);
    if (!chosen.length) throw new Error('Choose at least one part');
    if (ordering && !form.supplier_id) throw new Error('Choose a supplier, or add one in the Suppliers tab');
    const body = {
      lines: chosen.map((l) => ({
        item_id: Number(l.item_id),
        qty: needNumber(parseQty, l.qty, 'qty', 'Enter a quantity such as 2 or 1.5'),
        // An order can go out before the price is known.
        cost: ordering && !l.cost.trim() ? 0 : amountOf(l.cost, 'cost'),
      })),
      note: form.note,
    };
    const supplier_id = form.supplier_id ? Number(form.supplier_id) : null;
    const payment = { paid: form.paid.trim() ? amountOf(form.paid, 'paid') : total, method: form.method };
    if (ordering) await api.post('/orders', { ...body, supplier_id });
    else if (kind === 'receive') await api.post(`/orders/${order.id}/receive`, { ...body, ...payment });
    else await api.post('/purchases', { ...body, ...payment, supplier_id });
    onSaved();
  });
  const { error } = action;
  return (
    <FormDialog title={KINDS[kind][0]} submit={KINDS[kind][1]} action={action} onClose={onClose}>
      <Field label="Supplier" name="supplier_id" error={error} hint={ordering ? undefined : 'Needed if some money is still to be paid'}>
        <select {...bind(form, setForm, 'supplier_id')} disabled={kind === 'receive'}>
          <option value="">Not listed</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      {lines.map((line, i) => (
        <div class="purchase-line" key={i}>
          <Field label="Part">
            <select value={line.item_id} onChange={change(i, 'item_id')}>
              <option value="">Choose a part</option>
              {parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({qtyText(p.stock_qty)} {p.unit} now)</option>)}
            </select>
          </Field>
          <Field label="Quantity"><input value={line.qty} inputmode="decimal" onInput={change(i, 'qty')} /></Field>
          <Field label="Price each (₹)"><input value={line.cost} inputmode="decimal" onInput={change(i, 'cost')} /></Field>
        </div>
      ))}
      <button type="button" onClick={() => setLines((old) => [...old, { ...blankLine }])}><Icon name="plus" />Another part</button>
      <p><strong>Total {money(total)}</strong></p>
      {!ordering && (
        <div class="row">
          <Field label="Paid now (₹)" name="paid" error={error} hint="Leave empty if paid in full">
            <input {...bind(form, setForm, 'paid')} inputmode="decimal" placeholder={rupeesText(total)} />
          </Field>
          <Method form={form} setForm={setForm} error={error} />
        </div>
      )}
      <Field label="Note (optional)" name="note" error={error}><input {...bind(form, setForm, 'note')} /></Field>
    </FormDialog>
  );
}

function Purchases() {
  const [adding, setAdding] = useState(false);
  const state = useLoad(() => api.get('/purchases'), []);
  const parts = useLoad(() => api.get('/items', { type: 'part', limit: 200, sort: 'name' }), []);
  const suppliers = useLoad(() => api.get('/suppliers'), []);
  const cancel = useAction(async (id) => {
    await api.post(`/purchases/${id}/void`);
    notify('Purchase cancelled and stock taken back');
    state.reload();
    parts.reload();
  });
  return (
    <>
      <div class="actions"><button class="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add purchase</button></div>
      <ErrorBox error={cancel.error} />
      <Loaded state={state}>
        {({ purchases }) => purchases.length ? (
          <ul class="list card">
            {purchases.map((p) => (
              <li key={p.id} class={p.voided_at ? 'voided' : ''}>
                <div class="grow">
                  <strong>{p.supplier_name ?? 'Supplier not listed'}</strong>
                  <div class="sub">{showDate(p.purchase_date)} · {p.lines.map((l) => `${l.name} × ${qtyText(l.qty)}`).join(', ')}</div>
                </div>
                <span class="amount">{money(p.total)}</span>
                {!p.voided_at && (
                  <button class="danger-text" disabled={cancel.busy} onClick={() => window.confirm(t('Cancel this purchase? The stock is taken back out.')) && cancel.run(p.id)}>Cancel</button>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty icon="part">No purchases yet. Adding one also adds the parts to your stock.</Empty>}
      </Loaded>
      {adding && (
        <PurchaseDialog
          kind="purchase" parts={parts.data?.items ?? []} suppliers={suppliers.data?.suppliers ?? []}
          onClose={() => setAdding(false)}
          onSaved={() => { setAdding(false); notify('Purchase saved and stock updated'); state.reload(); parts.reload(); }}
        />
      )}
    </>
  );
}

function Suppliers() {
  const state = useLoad(() => api.get('/suppliers'), []);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '' });
  const action = useAction(async () => {
    await api.post('/suppliers', form);
    setAdding(false);
    setForm({ name: '', phone: '' });
    notify('Supplier saved');
    state.reload();
  });
  return (
    <>
      <div class="actions"><button class="primary" onClick={() => setAdding(true)}><Icon name="plus" />Add supplier</button></div>
      <Loaded state={state}>
        {({ suppliers }) => suppliers.length ? (
          <ul class="list card">
            {suppliers.map((s) => (
              <li key={s.id}>
                <div class="grow"><strong>{s.name}</strong><div class="sub">{s.phone}</div></div>
                <span class={s.balance > 0 ? 'amount bad' : 'amount'}>
                  {s.balance > 0 ? `You owe ${money(s.balance)}` : s.balance < 0 ? `Paid ahead ${money(-s.balance)}` : 'Settled'}
                </span>
              </li>
            ))}
          </ul>
        ) : <Empty icon="people">No suppliers yet.</Empty>}
      </Loaded>
      {adding && (
        <FormDialog title="Add supplier" submit="Save supplier" action={action} onClose={() => setAdding(false)}>
          <Field label="Name" name="name" error={action.error}><input {...bind(form, setForm, 'name')} /></Field>
          <Field label="Phone (optional)" name="phone" error={action.error}><input {...bind(form, setForm, 'phone')} inputmode="tel" /></Field>
        </FormDialog>
      )}
    </>
  );
}

const ORDER_STATUS = { open: ['pending', 'Ordered'], received: ['paid', 'Received'], cancelled: ['cancelled', 'Cancelled'] };

function Orders() {
  const [dialog, setDialog] = useState(null); // { kind, order }
  const state = useLoad(() => api.get('/orders'), []);
  const parts = useLoad(() => api.get('/items', { type: 'part', limit: 200, sort: 'name' }), []);
  const suppliers = useLoad(() => api.get('/suppliers'), []);
  const cancel = useAction(async (id) => {
    await api.post(`/orders/${id}/cancel`);
    notify('Order cancelled');
    state.reload();
  });
  return (
    <>
      <div class="actions"><button class="primary" onClick={() => setDialog({ kind: 'order' })}><Icon name="plus" />New order</button></div>
      <ErrorBox error={cancel.error} />
      <Loaded state={state}>
        {({ orders }) => orders.length ? (
          <ul class="list card">
            {orders.map((order) => (
              <li key={order.id} class="wraps">
                <div class="grow">
                  <strong>{order.supplier_name}</strong>{' '}
                  <span class={`tag ${ORDER_STATUS[order.status][0]}`}>{ORDER_STATUS[order.status][1]}</span>
                  <div class="sub">
                    {showDate(order.created_at)} · {order.lines.map((l) => `${l.name} × ${qtyText(l.qty)}`).join(', ')}
                  </div>
                </div>
                {order.status === 'open' && (
                  <div class="actions">
                    <a class="button whatsapp" href={order.share_url} target="_blank" rel="noopener"><Icon name="send" />Send</a>
                    <button onClick={() => setDialog({ kind: 'receive', order })}>Received</button>
                    <button class="danger-text" disabled={cancel.busy} onClick={() => window.confirm(t('Cancel this order?')) && cancel.run(order.id)}>Cancel</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty icon="part">No orders yet. Make one and send it to your supplier on WhatsApp.</Empty>}
      </Loaded>
      {dialog && (
        <PurchaseDialog
          {...dialog} parts={parts.data?.items ?? []} suppliers={suppliers.data?.suppliers ?? []}
          onClose={() => setDialog(null)}
          onSaved={() => {
            notify(dialog.kind === 'receive' ? 'Stock updated' : 'Order saved');
            setDialog(null);
            state.reload();
            parts.reload();
          }}
        />
      )}
    </>
  );
}

const TABS = [['day', 'Day book'], ['purchases', 'Purchases'], ['orders', 'Orders'], ['suppliers', 'Suppliers']];

export function CashBook({ show }) {
  const tab = TABS.some(([key]) => key === show) ? show : 'day';
  return (
    <Page title="Cash book">
      <div class="segments" role="group" aria-label="Cash book section">
        {TABS.map(([key, label]) => (
          <button key={key} aria-pressed={tab === key} onClick={() => navigate(key === 'day' ? '/money' : `/money?show=${key}`)}>{label}</button>
        ))}
      </div>
      {tab === 'day' ? <DayBook /> : tab === 'purchases' ? <Purchases /> : tab === 'orders' ? <Orders /> : <Suppliers />}
    </Page>
  );
}
