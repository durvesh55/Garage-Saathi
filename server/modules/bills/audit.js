import { now } from '../../lib/query.js';

const TRACKED = [
  'customer_name', 'vehicle_reg_no', 'place_of_supply', 'discount_type', 'discount_value',
  'notes', 'next_service_date', 'grand_total',
];
const summarise = (line) => ({
  name: line.name, qty: line.qty, unit_price: line.unit_price, gst_rate: line.gst_rate,
});

/** Lists what differs between two versions of a bill as { field: { from, to } }. */
export function diffBill(before, after) {
  const changes = {};
  for (const field of TRACKED) {
    if (before[field] !== after[field]) changes[field] = { from: before[field], to: after[field] };
  }
  const [from, to] = [before.lines.map(summarise), after.lines.map(summarise)];
  if (JSON.stringify(from) !== JSON.stringify(to)) changes.lines = { from, to };
  return changes;
}

export async function logChange(trx, ctx, billId, action, changes = {}) {
  await trx('bill_audit_log').insert({
    garage_id: ctx.garageId,
    bill_id: billId,
    user_id: ctx.userId,
    action,
    changes: JSON.stringify(changes),
    created_at: now(),
  });
}

export async function listChanges(db, garageId, billId) {
  const rows = await db('bill_audit_log')
    .join('users', 'users.id', 'bill_audit_log.user_id')
    .where({ 'bill_audit_log.garage_id': garageId, bill_id: billId })
    .orderBy('bill_audit_log.id')
    .select(
      'bill_audit_log.id', 'action', 'changes', 'bill_audit_log.created_at',
      'users.name as user_name'
    );
  return rows.map((row) => ({ ...row, changes: JSON.parse(row.changes) }));
}
