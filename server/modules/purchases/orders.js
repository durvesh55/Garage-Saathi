import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { purchaseOrderMessage } from '../../whatsapp/message.js';
import { findParts, recordPurchase } from './service.js';

export async function listOrders(db, garageId) {
  const garage = await db('garages').where({ id: garageId }).first('name', 'phone');
  const rows = await db('purchase_orders')
    .join('suppliers', 'suppliers.id', 'purchase_orders.supplier_id')
    .where({ 'purchase_orders.garage_id': garageId })
    .orderBy('purchase_orders.id', 'desc')
    .limit(100)
    .select(
      'purchase_orders.id', 'supplier_id', 'lines', 'note', 'status', 'purchase_orders.created_at',
      'suppliers.name as supplier_name', 'suppliers.phone as supplier_phone'
    );
  return rows.map(({ lines, supplier_phone, ...row }) => {
    const order = { ...row, lines: JSON.parse(lines) };
    // Without a usable number, WhatsApp asks who to send it to.
    const digits = supplier_phone.replace(/\D/g, '').replace(/^0/, '');
    const to = digits.length === 10 ? `91${digits}` : digits.length === 12 ? digits : '';
    const text = purchaseOrderMessage(order, garage);
    return { ...order, share_url: `https://wa.me/${to}?text=${encodeURIComponent(text)}` };
  });
}

export async function createOrder(db, ctx, { supplier_id, lines, note }) {
  return db.transaction(async (trx) => {
    const supplier = await trx('suppliers').where({ id: supplier_id, garage_id: ctx.garageId }).first('id');
    if (!supplier) throw invalidField('supplier_id', 'not found');
    const parts = await findParts(trx, ctx.garageId, lines);
    const named = lines.map((line, i) => ({ ...line, name: parts[i].name, unit: parts[i].unit }));
    const [{ id }] = await trx('purchase_orders')
      .insert({
        garage_id: ctx.garageId, supplier_id, note, lines: JSON.stringify(named),
        created_by: ctx.userId, created_at: now(),
      })
      .returning('id');
    return { id };
  });
}

async function openOrder(trx, garageId, id) {
  const order = await trx('purchase_orders').where({ id, garage_id: garageId }).first();
  if (!order) throw notFound('Order');
  if (order.status !== 'open') throw conflict(`This order is already ${order.status}`);
  return order;
}

export async function cancelOrder(db, ctx, id) {
  await db.transaction(async (trx) => {
    await openOrder(trx, ctx.garageId, id);
    await trx('purchase_orders').where({ id, garage_id: ctx.garageId }).update({ status: 'cancelled' });
  });
}

/** The parts arrived: record the purchase, with the prices actually charged. */
export async function receiveOrder(db, ctx, id, input) {
  return db.transaction(async (trx) => {
    const order = await openOrder(trx, ctx.garageId, id);
    const purchase = await recordPurchase(trx, ctx, { ...input, supplier_id: order.supplier_id });
    await trx('purchase_orders')
      .where({ id, garage_id: ctx.garageId }).update({ status: 'received', purchase_id: purchase.id });
    return purchase;
  });
}
