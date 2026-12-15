import { calculateBill, taxTreatment } from '../../../shared/gst.js';
import { invalid, invalidField } from '../../lib/errors.js';

const MAX_BILL_TOTAL = 2_000_000_000; // 2 crore rupees, inside a 32-bit column

const pick = (row, fields) => Object.fromEntries(fields.map((f) => [f, row[f]]));
export const snapshotCustomer = (row) =>
  JSON.stringify(pick(row, ['name', 'whatsapp', 'gstin', 'state_code']));
export const snapshotGarage = (row) =>
  JSON.stringify(pick(row, ['name', 'address', 'phone', 'gstin', 'state_code']));
const snapshotVehicle = (row) => JSON.stringify(pick(row, ['reg_no', 'make', 'model']));

/**
 * Works out tax treatment and every amount. Used when saving a draft and again
 * when issuing it, because the garage's GST details may have changed between.
 */
export function priceBill({ garage, customer, supply_override, discount_type, discount_value, lines }) {
  const treatment = taxTreatment({ garage, customer, supply_override });

  let result;
  try {
    result = calculateBill({ lines, discount_type, discount_value, ...treatment });
  } catch (error) {
    if (error instanceof RangeError) throw invalidField('discount_value', error.message);
    throw error;
  }
  const { lines: amounts, ...totals } = result;
  if (Math.max(totals.subtotal, totals.grand_total) > MAX_BILL_TOTAL) {
    throw invalid('The bill total is too large');
  }
  return {
    totals: { ...totals, ...treatment },
    lines: lines.map((line, i) => ({ ...line, ...amounts[i] })),
  };
}

/** Loads a row by ID. Deleted rows are fine only if the bill already used them. */
export async function loadReference(trx, garageId, table, id, alreadyUsed, field) {
  const row = await trx(table).where({ garage_id: garageId, id }).first();
  if (!row || (row.deleted_at && !alreadyUsed)) throw invalidField(field, 'not found');
  return row;
}

export async function resolveLines(trx, garage, inputLines, existing) {
  const ids = inputLines.map((line) => line.item_id).filter(Boolean);
  const items = await trx('items').where({ garage_id: garage.id }).whereIn('id', ids);
  const onBill = new Set(existing?.lines.map((line) => line.item_id));

  return inputLines.map((line, i) => {
    const item = items.find((row) => row.id === line.item_id);
    if (line.item_id && !item) throw invalidField(`lines.${i}.item_id`, 'not found');
    if (item && !item.active && !onBill.has(item.id)) {
      throw invalidField(`lines.${i}.item_id`, `${item.name} is no longer active`);
    }
    const source = item ?? { hsn_sac: null, unit: 'pc', gst_rate: garage.default_gst_rate };
    return {
      item_id: item?.id ?? null,
      type: item?.type ?? line.type,
      name: line.name ?? source.name,
      hsn_sac: line.hsn_sac === undefined ? source.hsn_sac : line.hsn_sac,
      unit: line.unit ?? source.unit,
      qty: line.qty,
      unit_price: line.unit_price ?? source.unit_price,
      gst_rate: line.gst_rate ?? source.gst_rate,
    };
  });
}

/** Turns validated input into rows ready to save. `existing` is the old draft. */
export async function buildDraft(trx, garageId, input, existing) {
  const garage = await trx('garages').where({ id: garageId }).first();
  const customer = await loadReference(
    trx, garageId, 'customers', input.customer_id,
    existing?.customer_id === input.customer_id, 'customer_id'
  );
  const vehicle = input.vehicle_id
    ? await loadReference(
        trx, garageId, 'vehicles', input.vehicle_id,
        existing?.vehicle_id === input.vehicle_id, 'vehicle_id'
      )
    : null;
  if (vehicle && vehicle.customer_id !== customer.id) {
    throw invalidField('vehicle_id', 'does not belong to this customer');
  }

  const { discount_type, discount_value, supply_override, notes } = input;
  const next_service_date = input.next_service_date ?? null;
  if (next_service_date && !vehicle) {
    throw invalidField('next_service_date', 'needs a vehicle on the bill');
  }
  const priced = priceBill({
    garage, customer, supply_override, discount_type, discount_value,
    lines: await resolveLines(trx, garage, input.lines, existing),
  });
  return {
    bill: {
      customer_id: customer.id,
      vehicle_id: vehicle?.id ?? null,
      customer_name: customer.name,
      vehicle_reg_no: vehicle?.reg_no ?? null,
      customer_snapshot: snapshotCustomer(customer),
      vehicle_snapshot: vehicle && snapshotVehicle(vehicle),
      discount_type,
      discount_value,
      notes,
      next_service_date,
      supply_override,
      ...priced.totals,
    },
    lines: priced.lines,
  };
}
