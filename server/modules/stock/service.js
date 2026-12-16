import { now } from '../../lib/query.js';

/** Changes an item's stock and records why. Must run inside a transaction. */
export async function moveStock(trx, ctx, { itemId, billId = null, purchaseId = null, change, reason, note = '' }) {
  await trx('items')
    .where({ garage_id: ctx.garageId, id: itemId })
    .increment('stock_qty', change);
  await trx('stock_movements').insert({
    garage_id: ctx.garageId,
    item_id: itemId,
    bill_id: billId,
    purchase_id: purchaseId,
    qty_change: change,
    reason,
    note,
    user_id: ctx.userId,
    created_at: now(),
  });
}

/** Takes a bill's stock-tracked parts off the shelf. Returns stock warnings. */
export async function deductForBill(trx, ctx, billId, lines) {
  const itemIds = [...new Set(lines.map((l) => l.item_id).filter(Boolean))];
  const tracked = await trx('items')
    .where({ garage_id: ctx.garageId, track_stock: true })
    .whereIn('id', itemIds)
    .pluck('id');

  for (const line of lines) {
    if (!tracked.includes(line.item_id)) continue;
    await moveStock(trx, ctx, {
      itemId: line.item_id, billId, change: -line.qty, reason: 'bill_issued',
    });
  }

  const negative = await trx('items').whereIn('id', tracked).where('stock_qty', '<', 0).select('name');
  return negative.map((item) => `Stock for ${item.name} is below zero. Please check the count.`);
}

/** Reverses exactly what a bill deducted, even if stock tracking changed since. */
export async function returnForBill(trx, ctx, billId) {
  const movements = await trx('stock_movements').where({
    garage_id: ctx.garageId, bill_id: billId, reason: 'bill_issued',
  });
  for (const movement of movements) {
    await moveStock(trx, ctx, {
      itemId: movement.item_id, billId, change: -movement.qty_change, reason: 'bill_cancelled',
    });
  }
}

export const lowStockQuery = (db, garageId) =>
  db('items')
    .join('garages', 'garages.id', 'items.garage_id')
    .where({ 'items.garage_id': garageId, 'items.active': true, 'items.track_stock': true })
    .whereRaw('items.stock_qty < COALESCE(items.low_stock_threshold, garages.low_stock_default)');
