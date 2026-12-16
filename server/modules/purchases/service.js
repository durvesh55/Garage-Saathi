import { istDate } from '../../../shared/dates.js';
import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { now, toNumbers } from '../../lib/query.js';
import { addEntry } from '../money/cashbook.js';
import { moveStock } from '../stock/service.js';

export async function listSuppliers(db, garageId) {
  const suppliers = await db('suppliers').where({ garage_id: garageId }).orderBy('name').select('id', 'name', 'phone');
  const sums = async (table, column, where) =>
    new Map(
      (await db(table).where({ garage_id: garageId, voided_at: null, ...where })
        .whereNotNull('supplier_id').groupBy('supplier_id').select('supplier_id').sum({ total: column }))
        .map((row) => [row.supplier_id, toNumbers(row, ['total']).total])
    );
  const bought = await sums('purchases', 'total', {});
  const paid = await sums('cash_entries', 'amount', { direction: 'out' });
  return suppliers.map((s) => ({
    ...s, bought: bought.get(s.id) ?? 0, balance: (bought.get(s.id) ?? 0) - (paid.get(s.id) ?? 0),
  }));
}

export async function createSupplier(db, ctx, input) {
  const [{ id }] = await db('suppliers')
    .insert({ ...input, garage_id: ctx.garageId, created_at: now() })
    .returning('id');
  return { id, ...input };
}

export async function listPurchases(db, garageId) {
  const rows = await db('purchases')
    .leftJoin('suppliers', 'suppliers.id', 'purchases.supplier_id')
    .where({ 'purchases.garage_id': garageId })
    .orderBy('purchases.id', 'desc')
    .limit(100)
    .select('purchases.id', 'purchase_date', 'total', 'lines', 'note', 'voided_at', 'suppliers.name as supplier_name');
  return rows.map((row) => ({ ...row, lines: JSON.parse(row.lines) }));
}

/** The garage's part for each line, in the same order. */
export async function findParts(trx, garageId, lines) {
  const items = await trx('items')
    .where({ garage_id: garageId, type: 'part' })
    .whereIn('id', lines.map((l) => l.item_id));
  return lines.map((line, i) => {
    const item = items.find((row) => row.id === line.item_id);
    if (!item) throw invalidField(`lines.${i}.item_id`, 'not found');
    return item;
  });
}

export const createPurchase = (db, ctx, input) => db.transaction((trx) => recordPurchase(trx, ctx, input));

/** Records parts bought: stock goes up, and what was paid now goes into the cash book. */
export async function recordPurchase(trx, ctx, { lines, paid, method, ...input }) {
  const date = input.purchase_date ?? istDate();
  if (date > istDate()) throw invalidField('purchase_date', 'cannot be in the future');
  if (input.supplier_id) {
    const supplier = await trx('suppliers').where({ id: input.supplier_id, garage_id: ctx.garageId }).first('id');
    if (!supplier) throw invalidField('supplier_id', 'not found');
  }
  const parts = await findParts(trx, ctx.garageId, lines);
  const priced = lines.map((line, i) => ({
    ...line, name: parts[i].name, unit: parts[i].unit, track: Boolean(parts[i].track_stock),
  }));
  const total = priced.reduce((sum, l) => sum + Math.round((l.qty * l.cost) / 1000), 0);
  if (paid > total) throw invalidField('paid', 'is more than the purchase total');
  if (paid < total && !input.supplier_id) {
    throw invalidField('supplier_id', 'is needed when some money is still to be paid');
  }

  const [{ id }] = await trx('purchases')
    .insert({
      garage_id: ctx.garageId, supplier_id: input.supplier_id, purchase_date: date, total,
      note: input.note, lines: JSON.stringify(priced.map(({ track, ...line }) => line)),
      created_by: ctx.userId, created_at: now(),
    })
    .returning('id');
  for (const line of priced.filter((l) => l.track)) {
    await moveStock(trx, ctx, { itemId: line.item_id, change: line.qty, reason: 'purchase', purchaseId: id });
  }
  if (paid > 0) {
    await addEntry(trx, ctx, {
      direction: 'out', amount: paid, method, category: 'Parts purchase', note: input.note,
      supplier_id: input.supplier_id, purchase_id: id, entry_date: date,
    });
  }
  return { id, total };
}

/** Takes the stock back out and voids the money paid with the purchase. */
export async function voidPurchase(db, ctx, id) {
  await db.transaction(async (trx) => {
    const purchase = await trx('purchases').where({ id, garage_id: ctx.garageId }).first();
    if (!purchase) throw notFound('Purchase');
    if (purchase.voided_at) throw conflict('This purchase is already cancelled');
    const time = now();
    await trx('purchases').where({ id, garage_id: ctx.garageId }).update({ voided_at: time });
    await trx('cash_entries').where({ purchase_id: id, garage_id: ctx.garageId, voided_at: null }).update({ voided_at: time });
    const moved = await trx('stock_movements').where({ garage_id: ctx.garageId, purchase_id: id, reason: 'purchase' });
    for (const movement of moved) {
      await moveStock(trx, ctx, {
        itemId: movement.item_id, change: -movement.qty_change, reason: 'purchase_cancelled', purchaseId: id,
      });
    }
  });
}
