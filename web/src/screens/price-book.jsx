import { useState } from 'preact/hooks';
import { parseQty, parseRupees, percentText, qtyText, rupeesText } from '../../../shared/decimal.js';
import { DataTable, useSort } from '../components/data-table.jsx';
import { Icon } from '../components/icons.jsx';
import { bind, Empty, Field, FormDialog, Loaded, notify, Page, Pager } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money } from '../lib/format.js';
import { needNumber, useAction, useDebounced, useLoad, useSession } from '../lib/hooks.js';

export const isLow = (item, garage) =>
  item.track_stock && item.stock_qty < (item.low_stock_threshold ?? garage.low_stock_default);

const columns = ({ garage, canManage, setEditing, setStocking }) => [
  {
    key: 'name', label: 'Item', sort: 'name', phone: 'title',
    show: (item) => (
      <span class="named">
        <span class={`kind ${item.type}`}><Icon name={item.type === 'part' ? 'part' : 'wrench'} /></span>
        <span>{item.name}{!item.active && <> <span class="tag cancelled">Inactive</span></>}</span>
      </span>
    ),
  },
  { key: 'category', label: 'Category', sort: 'category', show: (item) => item.category || (item.type === 'part' ? 'Part' : 'Labour') },
  { key: 'hsn', label: 'HSN/SAC', phone: 'off', show: (item) => item.hsn_sac },
  { key: 'gst', label: 'GST', numeric: true, phone: 'off', show: (item) => `${percentText(item.gst_rate)}%` },
  {
    key: 'stock', label: 'Stock', sort: 'stock_qty', numeric: true,
    show: (item) => item.track_stock && (
      <>{isLow(item, garage) && <span class="tag pending">Low stock</span>} {qtyText(item.stock_qty)} {item.unit}</>
    ),
  },
  {
    key: 'price', label: 'Price', sort: 'unit_price', descFirst: true, numeric: true, phone: 'end',
    show: (item) => <>{money(item.unit_price)} <span class="sub">/ {item.unit}</span></>,
  },
  ...(canManage ? [{
    key: 'act', label: '', numeric: true, phone: 'act',
    show: (item) => (
      <div class="actions">
        {item.track_stock && (
          <button aria-label={`Change stock of ${item.name}`} onClick={() => setStocking(item)}>Stock</button>
        )}
        <button aria-label={`Edit ${item.name}`} onClick={() => setEditing(item)}>Edit</button>
      </div>
    ),
  }] : []),
];

export function PriceBook() {
  const { canManage, garage } = useSession();
  const [text, setText] = useState('');
  const [type, setType] = useState('');
  const [inactive, setInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // an item, or {} for a new one
  const [stocking, setStocking] = useState(null);
  const [sort, setSort] = useSort('name', () => setPage(1));
  const q = useDebounced(text.trim());
  const state = useLoad(
    () => api.get('/items', { q, type, page, sort, include_inactive: inactive || null }),
    [q, type, page, sort, inactive]
  );
  const filter = (set) => (value) => { set(value); setPage(1); };
  const saved = (message) => () => { setEditing(null); setStocking(null); notify(message); state.reload(); };

  return (
    <Page
      title="Price book"
      actions={canManage && <button class="primary" onClick={() => setEditing({})}><Icon name="plus" />Add item</button>}
    >
      <div class="filters">
        <input
          type="search" aria-label="Search by name" placeholder="Search parts and labour"
          value={text} onInput={(e) => filter(setText)(e.currentTarget.value)}
        />
        <select aria-label="Type" value={type} onChange={(e) => filter(setType)(e.currentTarget.value)}>
          <option value="">Parts and labour</option>
          <option value="part">Parts</option>
          <option value="labour">Labour</option>
        </select>
        {canManage && (
          <label class="check">
            <input type="checkbox" checked={inactive} onChange={(e) => filter(setInactive)(e.currentTarget.checked)} />
            Show inactive
          </label>
        )}
      </div>
      <Loaded state={state}>
        {(data) => data.items.length ? (
          <>
            <DataTable
              label="Price book" columns={columns({ garage, canManage, setEditing, setStocking })}
              rows={data.items} sort={sort} onSort={setSort}
            />
            <Pager data={data} onPage={setPage} />
          </>
        ) : (
          <Empty icon="tag">{q ? `Nothing matches “${q}”.` : 'No items yet. Add the parts and labour you bill most often.'}</Empty>
        )}
      </Loaded>
      {editing && <ItemDialog item={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={saved('Item saved')} />}
      {stocking && <StockDialog item={stocking} onClose={() => setStocking(null)} onSaved={saved('Stock updated')} />}
    </Page>
  );
}

function ItemDialog({ item, onClose, onSaved }) {
  const { garage, gstRates } = useSession();
  const [form, setForm] = useState(() =>
    item
      ? {
          ...item,
          price: rupeesText(item.unit_price),
          low: item.low_stock_threshold === null ? '' : qtyText(item.low_stock_threshold),
        }
      : {
          type: 'part', name: '', category: '', hsn_sac: '', unit: 'pc', price: '', stock: '', low: '',
          gst_rate: garage.default_gst_rate, track_stock: false, active: true,
        }
  );
  const set = (key) => (value) => setForm((old) => ({ ...old, [key]: value }));
  const tracking = form.type === 'part' && form.track_stock;

  const action = useAction(async () => {
    const body = {
      name: form.name,
      category: form.category,
      hsn_sac: form.hsn_sac ?? '',
      unit: form.unit,
      unit_price: needNumber(parseRupees, form.price, 'unit_price', 'Enter a price such as 420 or 420.50'),
      gst_rate: form.gst_rate,
      track_stock: tracking,
      low_stock_threshold: form.low.trim() && tracking
        ? needNumber(parseQty, form.low, 'low_stock_threshold', 'Enter a number such as 5')
        : null,
    };
    if (item) {
      await api.patch(`/items/${item.id}`, { ...body, active: form.active });
    } else {
      const stock_qty = tracking && form.stock.trim()
        ? needNumber(parseQty, form.stock, 'stock_qty', 'Enter a number such as 10')
        : 0;
      await api.post('/items', { ...body, type: form.type, stock_qty });
    }
    onSaved();
  });
  const { error } = action;
  const rates = gstRates.includes(form.gst_rate) ? gstRates : [...gstRates, form.gst_rate];

  return (
    <FormDialog title={item ? 'Edit item' : 'New item'} submit="Save item" action={action} onClose={onClose}>
      {!item && (
        <Field label="Type" name="type" error={error}>
          <select
            value={form.type}
            onChange={(e) => {
              const type = e.currentTarget.value;
              setForm((old) => ({ ...old, type, unit: type === 'labour' ? 'job' : 'pc' }));
            }}
          >
            <option value="part">Part</option>
            <option value="labour">Labour</option>
          </select>
        </Field>
      )}
      <Field label="Name" name="name" error={error}><input {...bind(form, setForm, 'name')} /></Field>
      <div class="row">
        <Field label="Price before GST (₹)" name="unit_price" error={error}>
          <input {...bind(form, setForm, 'price')} inputmode="decimal" />
        </Field>
        <Field label="GST rate" name="gst_rate" error={error}>
          <select value={form.gst_rate} onChange={(e) => set('gst_rate')(Number(e.currentTarget.value))}>
            {rates.map((rate) => <option key={rate} value={rate}>{percentText(rate)}%</option>)}
          </select>
        </Field>
      </div>
      <div class="row">
        <Field label="Category" name="category" error={error}><input {...bind(form, setForm, 'category')} /></Field>
        <Field label="Sold per" name="unit" error={error}>
          <input {...bind(form, setForm, 'unit')} placeholder="pc, litre, job" />
        </Field>
      </div>
      <Field label="HSN or SAC code (optional)" name="hsn_sac" error={error}>
        <input {...bind(form, setForm, 'hsn_sac')} inputmode="numeric" />
      </Field>
      {form.type === 'part' && (
        <label class="check">
          <input type="checkbox" checked={form.track_stock} onChange={(e) => set('track_stock')(e.currentTarget.checked)} />
          Track stock for this part
        </label>
      )}
      {tracking && (
        <div class="row">
          {!item && (
            <Field label="Stock now" name="stock_qty" error={error}>
              <input {...bind(form, setForm, 'stock')} inputmode="decimal" placeholder="0" />
            </Field>
          )}
          <Field label="Alert when below" name="low_stock_threshold" error={error}>
            <input {...bind(form, setForm, 'low')} inputmode="decimal" placeholder={qtyText(garage.low_stock_default)} />
          </Field>
        </div>
      )}
      {item && (
        <label class="check">
          <input type="checkbox" checked={form.active} onChange={(e) => set('active')(e.currentTarget.checked)} />
          Active (can be added to new bills)
        </label>
      )}
    </FormDialog>
  );
}

function StockDialog({ item, onClose, onSaved }) {
  const [form, setForm] = useState({ direction: '1', qty: '', note: '' });
  const action = useAction(async () => {
    const qty = needNumber(parseQty, form.qty, 'change', 'Enter a number such as 10');
    await api.post(`/items/${item.id}/stock`, { change: qty * Number(form.direction), note: form.note });
    onSaved();
  });
  return (
    <FormDialog title={`Stock: ${item.name}`} submit="Update stock" action={action} onClose={onClose}>
      <p>{qtyText(item.stock_qty)} {item.unit} in stock now.</p>
      <div class="row">
        <Field label="Change">
          <select {...bind(form, setForm, 'direction')}>
            <option value="1">Add</option>
            <option value="-1">Remove</option>
          </select>
        </Field>
        <Field label={`Quantity (${item.unit})`} name="change" error={action.error}>
          <input {...bind(form, setForm, 'qty')} inputmode="decimal" />
        </Field>
      </div>
      <Field label="Reason (optional)" name="note" error={action.error}>
        <input {...bind(form, setForm, 'note')} placeholder="New purchase, damaged, recount" />
      </Field>
    </FormDialog>
  );
}
