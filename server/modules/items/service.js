import { invalid, invalidField, notFound } from '../../lib/errors.js';
import { now, orderFrom, paginate, whereContains } from '../../lib/query.js';
import { lowStockQuery, moveStock } from '../stock/service.js';

const toItem = ({ garage_id, ...row }) => ({
  ...row,
  track_stock: Boolean(row.track_stock),
  active: Boolean(row.active),
});

export async function listItems(db, garageId, { q, type, category, include_inactive, sort, ...paging }) {
  const query = db('items').where({ garage_id: garageId });
  if (!include_inactive) query.where({ active: true });
  if (type) query.where({ type });
  if (category) query.where({ category });
  whereContains(query, ['name'], q);
  const { rows, ...page } = await paginate(
    query, paging, orderFrom(sort, [{ column: 'name' }, { column: 'id' }])
  );
  return { items: rows.map(toItem), ...page };
}

export async function getItem(db, garageId, id) {
  const row = await db('items').where({ garage_id: garageId, id }).first();
  if (!row) throw notFound('Item');
  return toItem(row);
}

export async function listLowStock(db, garageId) {
  const rows = await lowStockQuery(db, garageId)
    .select('items.*')
    .orderBy([{ column: 'items.stock_qty' }, { column: 'items.name' }]);
  return rows.map(toItem);
}

function assertStockAllowed(type, trackStock) {
  if (type === 'labour' && trackStock) throw invalidField('track_stock', 'labour cannot have stock');
}

export async function createItem(db, ctx, { stock_qty, ...input }) {
  assertStockAllowed(input.type, input.track_stock);
  if (stock_qty && !input.track_stock) {
    throw invalidField('stock_qty', 'turn on stock tracking first');
  }
  return db.transaction(async (trx) => {
    const [{ id }] = await trx('items')
      .insert({ ...input, garage_id: ctx.garageId, created_at: now() })
      .returning('id');
    if (stock_qty) {
      await moveStock(trx, ctx, { itemId: id, change: stock_qty, reason: 'opening' });
    }
    return getItem(trx, ctx.garageId, id);
  });
}

export async function updateItem(db, ctx, id, changes) {
  return db.transaction(async (trx) => {
    const item = await getItem(trx, ctx.garageId, id);
    assertStockAllowed(item.type, changes.track_stock ?? item.track_stock);
    if (Object.keys(changes).length) {
      await trx('items').where({ garage_id: ctx.garageId, id }).update(changes);
    }
    return getItem(trx, ctx.garageId, id);
  });
}

export async function adjustStock(db, ctx, id, { change, note }) {
  return db.transaction(async (trx) => {
    const item = await getItem(trx, ctx.garageId, id);
    if (!item.track_stock) throw invalid('Stock is not tracked for this item');
    await moveStock(trx, ctx, { itemId: id, change, reason: 'adjustment', note });
    return getItem(trx, ctx.garageId, id);
  });
}
