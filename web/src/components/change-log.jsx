import { qtyText } from '../../../shared/decimal.js';
import { api } from '../lib/api.js';
import { t } from '../lib/i18n.js';
import { METHODS, money, showDate, showTime, STATUS } from '../lib/format.js';
import { useLoad } from '../lib/hooks.js';
import { Loaded } from './ui.jsx';

const ACTIONS = {
  created: 'Created', updated: 'Edited', issued: 'Issued', payment_added: 'Payment recorded', cancelled: 'Cancelled',
  whatsapp_opened: 'WhatsApp message opened', whatsapp_sent: 'Sent on WhatsApp',
};
const DISCOUNTS = { none: 'none', amount: 'amount', percent: 'percentage' };
// field: [label, format]
const FIELDS = {
  customer_name: ['Customer'],
  vehicle_reg_no: ['Vehicle'],
  place_of_supply: ['Place of supply'],
  discount_type: ['Discount type', (value) => DISCOUNTS[value]],
  notes: ['Note'],
  next_service_date: ['Next service', showDate],
  bill_no: ['Number'],
  grand_total: ['Total', money],
  amount: ['Amount', money],
  method: ['Method', (value) => METHODS[value]],
  status: ['Status', (value) => STATUS[value]],
  reason: ['Reason'],
};
const lineText = (l) => `${l.name} × ${qtyText(l.qty)} ${t('at')} ${money(l.unit_price)}`;

function describe({ changes }) {
  const parts = [];
  for (const [field, value] of Object.entries(changes)) {
    if (!FIELDS[field]) continue;
    const [label, format = String] = FIELDS[field];
    const show = (v) => (v === null || v === '' ? t('none') : t(format(v)));
    parts.push(
      value && typeof value === 'object'
        ? `${t(label)}: ${show(value.from)} → ${show(value.to)}`
        : `${t(label)}: ${show(value)}`
    );
  }
  if (changes.lines) {
    const [from, to] = [changes.lines.from.map(lineText), changes.lines.to.map(lineText)];
    const removed = from.filter((l) => !to.includes(l));
    const added = to.filter((l) => !from.includes(l));
    if (removed.length) parts.push(t(`Removed: ${removed.join(', ')}`));
    if (added.length) parts.push(t(`Added: ${added.join(', ')}`));
  }
  return parts.join(' · ');
}

export function ChangeLog({ id, version }) {
  const state = useLoad(() => api.get(`/bills/${id}/audit`), [id, version]);
  return (
    <details class="card pad">
      <summary>Change log</summary>
      <Loaded state={state}>
        {({ changes }) => (
          <ul class="list">
            {changes.map((change) => (
              <li key={change.id}>
                <div class="grow">
                  {t(ACTIONS[change.action])} · {change.user_name}
                  <div class="sub">{describe(change)}</div>
                </div>
                <span class="sub">{showTime(change.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </details>
  );
}
