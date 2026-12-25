import { conflict, notFound } from '../../lib/errors.js';
import { now, paginate, whereContains } from '../../lib/query.js';
import { reconcileState } from '../../lib/validate.js';

const strip = ({ garage_id, deleted_at, ...row }) => row;

async function findActive(db, table, garageId, id, label) {
  const row = await db(table).where({ garage_id: garageId, id, deleted_at: null }).first();
  if (!row) throw notFound(label);
  return row;
}

const findCustomer = (db, garageId, id) => findActive(db, 'customers', garageId, id, 'Customer');
const findVehicle = (db, garageId, id) => findActive(db, 'vehicles', garageId, id, 'Vehicle');

export const getVehicle = async (db, garageId, id) => strip(await findVehicle(db, garageId, id));

/** Searches by name, phone number or registration number. */
export async function listCustomers(db, garageId, { q, ...paging }) {
  const query = db('customers').where({ garage_id: garageId, deleted_at: null, walk_in: false });
  if (q) {
    const compact = q.replace(/[\s-]/g, '');
    query.where((group) => {
      whereContains(group, ['name'], q);
      if (!compact) return;
      const matchingVehicles = db('vehicles')
        .where({ garage_id: garageId, deleted_at: null })
        .select('customer_id');
      group
        .orWhere((inner) => whereContains(inner, ['whatsapp'], compact))
        .orWhereIn('id', whereContains(matchingVehicles, ['reg_no'], compact));
    });
  }
  const { rows, ...page } = await paginate(query, paging, [{ column: 'name' }, { column: 'id' }]);
  const vehicles = await db('vehicles')
    .where({ garage_id: garageId, deleted_at: null })
    .whereIn('customer_id', rows.map((c) => c.id))
    .orderBy('id');
  const billing = await db('bills')
    .where({ garage_id: garageId })
    .whereIn('customer_id', rows.map((c) => c.id))
    .whereIn('status', ['pending', 'partially_paid', 'paid'])
    .groupBy('customer_id')
    .select('customer_id', db.raw('SUM(grand_total - paid_total) AS owed'), db.raw('MAX(bill_date) AS last_bill'));
  const billingOf = new Map(billing.map((row) => [row.customer_id, row]));
  const customers = rows.map((customer) => ({
    ...strip(customer),
    owed: Number(billingOf.get(customer.id)?.owed ?? 0),
    last_bill: billingOf.get(customer.id)?.last_bill ?? null,
    vehicles: vehicles.filter((v) => v.customer_id === customer.id).map(strip),
  }));
  return { customers, ...page };
}

export async function getCustomer(db, garageId, id) {
  const customer = await findCustomer(db, garageId, id);
  const vehicles = await db('vehicles')
    .where({ garage_id: garageId, customer_id: id, deleted_at: null })
    .orderBy('id');
  return { ...strip(customer), vehicles: vehicles.map(strip) };
}

export async function createCustomer(db, ctx, { vehicles, ...input }) {
  return db.transaction(async (trx) => {
    const [{ id }] = await trx('customers')
      .insert({
        ...input,
        state_code: reconcileState(input),
        garage_id: ctx.garageId,
        created_at: now(),
      })
      .returning('id');
    for (const vehicle of vehicles) await insertVehicle(trx, ctx, id, vehicle);
    return getCustomer(trx, ctx.garageId, id);
  });
}

/** The one unnamed customer behind counter sales. It has no phone number and no vehicle. */
export async function walkInCustomer(db, ctx) {
  return db.transaction(async (trx) => {
    const found = await trx('customers')
      .where({ garage_id: ctx.garageId, walk_in: true, deleted_at: null }).first('id');
    if (found) return getCustomer(trx, ctx.garageId, found.id);
    const [{ id }] = await trx('customers')
      .insert({
        garage_id: ctx.garageId, name: 'Counter sale', whatsapp: '', walk_in: true, created_at: now(),
      })
      .returning('id');
    return getCustomer(trx, ctx.garageId, id);
  });
}

export async function updateCustomer(db, ctx, id, changes) {
  return db.transaction(async (trx) => {
    const customer = await findCustomer(trx, ctx.garageId, id);
    const merged = { ...customer, ...changes };
    // A new GSTIN replaces the old state unless the request also sets one.
    if (changes.gstin && changes.state_code === undefined) merged.state_code = null;
    await trx('customers')
      .where({ garage_id: ctx.garageId, id })
      .update({ ...changes, state_code: reconcileState(merged) });
    return getCustomer(trx, ctx.garageId, id);
  });
}

export async function deleteCustomer(db, ctx, id) {
  await db.transaction(async (trx) => {
    await findCustomer(trx, ctx.garageId, id);
    const deleted_at = now();
    await trx('customers').where({ garage_id: ctx.garageId, id }).update({ deleted_at });
    await trx('vehicles')
      .where({ garage_id: ctx.garageId, customer_id: id, deleted_at: null })
      .update({ deleted_at });
  });
}

async function assertRegNoFree(trx, garageId, regNo, exceptId = 0) {
  const taken = await trx('vehicles')
    .where({ garage_id: garageId, reg_no: regNo, deleted_at: null })
    .whereNot({ id: exceptId })
    .first('id');
  if (taken) throw conflict(`Vehicle ${regNo} is already saved under a customer`);
}

async function insertVehicle(trx, ctx, customerId, input) {
  await assertRegNoFree(trx, ctx.garageId, input.reg_no);
  const [row] = await trx('vehicles')
    .insert({ ...input, garage_id: ctx.garageId, customer_id: customerId, created_at: now() })
    .returning('*');
  return strip(row);
}

export async function addVehicle(db, ctx, customerId, input) {
  return db.transaction(async (trx) => {
    await findCustomer(trx, ctx.garageId, customerId);
    return insertVehicle(trx, ctx, customerId, input);
  });
}

export async function updateVehicle(db, ctx, id, changes) {
  return db.transaction(async (trx) => {
    await findVehicle(trx, ctx.garageId, id);
    if (changes.reg_no) await assertRegNoFree(trx, ctx.garageId, changes.reg_no, id);
    if (Object.keys(changes).length) {
      await trx('vehicles').where({ garage_id: ctx.garageId, id }).update(changes);
    }
    return strip(await findVehicle(trx, ctx.garageId, id));
  });
}

export async function deleteVehicle(db, ctx, id) {
  await findVehicle(db, ctx.garageId, id);
  await db('vehicles').where({ garage_id: ctx.garageId, id }).update({ deleted_at: now() });
}

/** Issued bills for a vehicle, newest first, with what was done each time. */
export async function vehicleHistory(db, garageId, id) {
  const vehicle = strip(await findVehicle(db, garageId, id));
  const bills = await db('bills')
    .where({ garage_id: garageId, vehicle_id: id })
    .whereIn('status', ['pending', 'partially_paid', 'paid'])
    .orderBy('issued_at', 'desc')
    .select('id', 'bill_no', 'bill_date', 'status', 'grand_total');
  const lines = await db('bill_lines')
    .whereIn('bill_id', bills.map((b) => b.id))
    .orderBy('position')
    .select('bill_id', 'type', 'name', 'qty', 'unit');
  const history = bills.map((bill) => ({
    ...bill,
    lines: lines.filter((l) => l.bill_id === bill.id).map(({ bill_id, ...line }) => line),
  }));
  return { vehicle, history };
}
