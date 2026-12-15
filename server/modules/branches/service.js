import { istDate } from '../../../shared/dates.js';
import { invalidField } from '../../lib/errors.js';
import { now } from '../../lib/query.js';

const orgOf = async (db, garageId) =>
  (await db('garages').where({ id: garageId }).first('org_id')).org_id;

/** Every branch of the business, with this month's sales and what is still unpaid. */
export async function listBranches(db, garageId) {
  const org_id = await orgOf(db, garageId);
  const garages = await db('garages').where({ org_id }).orderBy('id').select('id', 'name', 'address');
  const totals = async (statuses, expression, filter = {}) => {
    const rows = await db('bills')
      .whereIn('garage_id', garages.map((g) => g.id))
      .whereIn('status', statuses)
      .where(filter.from ? (q) => q.where('bill_date', '>=', filter.from) : {})
      .groupBy('garage_id')
      .select('garage_id', db.raw(`SUM(${expression}) AS total`));
    return new Map(rows.map((row) => [row.garage_id, Number(row.total)]));
  };
  const billed = await totals(
    ['pending', 'partially_paid', 'paid'], 'grand_total', { from: `${istDate().slice(0, 7)}-01` }
  );
  const pending = await totals(['pending', 'partially_paid'], 'grand_total - paid_total');
  return garages.map((garage) => ({
    ...garage,
    current: garage.id === garageId,
    billed_this_month: billed.get(garage.id) ?? 0,
    pending_amount: pending.get(garage.id) ?? 0,
  }));
}

/** Adds a branch with the same tax settings, and optionally the same price book. */
export async function createBranch(db, ctx, { name, address, bill_prefix, copy_price_book }) {
  return db.transaction(async (trx) => {
    const { id: _id, ...current } = await trx('garages').where({ id: ctx.garageId }).first();
    const clash = await trx('garages').where({ org_id: current.org_id, bill_prefix }).first('name');
    // Branches can share a GSTIN, and a bill number may be used only once per GSTIN.
    if (clash) throw invalidField('bill_prefix', `is already used by ${clash.name}`);

    const [{ id }] = await trx('garages')
      .insert({ ...current, name, address, bill_prefix, created_at: now() })
      .returning('id');
    if (copy_price_book) {
      const items = await trx('items').where({ garage_id: ctx.garageId, active: true });
      const rows = items.map(({ id: _itemId, ...item }) => ({
        ...item, garage_id: id, stock_qty: 0, created_at: now(),
      }));
      for (let i = 0; i < rows.length; i += 50) await trx('items').insert(rows.slice(i, i + 50));
    }
    return id;
  });
}

/** True when the garage belongs to the same business. */
export async function isSameOrg(db, garageId, otherId) {
  const other = await db('garages').where({ id: otherId }).first('org_id');
  return Boolean(other) && other.org_id === (await orgOf(db, garageId));
}
