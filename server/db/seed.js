// Loads a demo garage through the same services the API uses.
import 'dotenv/config';
import { gstinCheckDigit } from '../../shared/gstin.js';
import { loadConfig } from '../config.js';
import { registerGarage } from '../modules/auth/service.js';
import { createBill, issueBill } from '../modules/bills/service.js';
import { createCustomer } from '../modules/customers/service.js';
import { createItem } from '../modules/items/service.js';
import { createUser } from '../modules/users/service.js';
import { createDb } from './index.js';

const PASSWORD = 'demo-garage-1';
const DEMO_GSTIN = '27AAAAA0000A1Z'; // made up; the check digit is added below

const part = (name, category, hsn_sac, unit_price, stock, unit = 'pc') => ({
  type: 'part', name, category, hsn_sac, unit, unit_price, gst_rate: 1800,
  track_stock: true, stock_qty: stock * 1000, low_stock_threshold: null,
});
const labour = (name, unit_price) => ({
  type: 'labour', name, category: 'Labour', hsn_sac: '998714', unit: 'job', unit_price,
  gst_rate: 1800, track_stock: false, stock_qty: 0, low_stock_threshold: null,
});
const ITEMS = [
  part('Engine oil 10W-30', 'Oils', '27101980', 42000, 40, 'litre'),
  part('Oil filter', 'Filters', '84212300', 18000, 25),
  part('Air filter', 'Filters', '84213100', 32000, 12),
  part('Brake pad set (front)', 'Brakes', '87083000', 145000, 8),
  part('Spark plug', 'Engine', '85111000', 15000, 30),
  part('Wiper blade pair', 'Body', '85129000', 45000, 3),
  labour('General service', 80000),
  labour('Brake pad replacement', 35000),
];

const config = loadConfig();
if (config.production) throw new Error('Refusing to load demo accounts in production');

const db = createDb(config.databaseUrl);
try {
  await db.migrate.latest();
  if (await db('users').where({ email: 'owner@example.com' }).first()) {
    console.log('Demo data is already loaded');
  } else {
    await seed();
    console.log(`Demo garage loaded. Password for every account: ${PASSWORD}`);
    console.log('  owner@example.com  manager@example.com  technician@example.com');
  }
} finally {
  await db.destroy();
}

async function seed() {
  const owner = await registerGarage(db, config, {
    garage_name: 'Demo Motors', name: 'Demo Owner', email: 'owner@example.com', password: PASSWORD,
  });
  const ctx = { garageId: owner.garage_id, userId: owner.id, role: 'owner' };
  await db('garages').where({ id: ctx.garageId }).update({
    address: '12 Station Road, Pune 411001',
    phone: '020 0000 0000',
    gstin: DEMO_GSTIN + gstinCheckDigit(DEMO_GSTIN),
    state_code: '27',
  });
  for (const role of ['manager', 'technician']) {
    await createUser(db, config, ctx, {
      name: `Demo ${role}`, email: `${role}@example.com`, password: PASSWORD, role,
    });
  }

  const items = [];
  for (const item of ITEMS) items.push(await createItem(db, ctx, item));
  const idOf = (name) => items.find((item) => item.name === name).id;

  const customer = await createCustomer(db, ctx, {
    name: 'Sample Customer', whatsapp: '919999999999', gstin: null, state_code: null,
    vehicles: [{ reg_no: 'MH12AB1234', make: 'Maruti Suzuki', model: 'Swift' }],
  });
  const bill = await createBill(db, ctx, {
    customer_id: customer.id,
    vehicle_id: customer.vehicles[0].id,
    supply_override: null,
    discount_type: 'percent',
    discount_value: 500,
    notes: 'Next service due in 6 months',
    lines: [
      { item_id: idOf('Engine oil 10W-30'), qty: 3500 },
      { item_id: idOf('Oil filter'), qty: 1000 },
      { item_id: idOf('General service'), qty: 1000 },
    ],
  });
  await issueBill(db, ctx, bill.id);
}
