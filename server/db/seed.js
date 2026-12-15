// Loads a demo garage through the same services the API uses. Add --history for
// six weeks of sample bills, which fills the charts.
import 'dotenv/config';
import { addMonths, istDate } from '../../shared/dates.js';
import { gstinCheckDigit } from '../../shared/gstin.js';
import { loadConfig } from '../config.js';
import { registerGarage } from '../modules/auth/service.js';
import { addPayment, createBill, issueBill } from '../modules/bills/service.js';
import { createCustomer } from '../modules/customers/service.js';
import { createItem } from '../modules/items/service.js';
import { createJob, recordDecision, setJobStatus } from '../modules/jobs/service.js';
import { moveStock } from '../modules/stock/service.js';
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
    upi_id: 'demomotors@example', // not a real UPI ID, so nobody can be paid by mistake
  });
  const staff = {};
  for (const role of ['manager', 'technician']) {
    staff[role] = await createUser(db, config, ctx, {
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
  if (process.argv.includes('--history')) await addHistory(ctx, customer, idOf);

  const bill = await createBill(db, ctx, {
    customer_id: customer.id,
    vehicle_id: customer.vehicles[0].id,
    supply_override: null,
    discount_type: 'percent',
    discount_value: 500,
    notes: 'Next service due in 6 months',
    next_service_date: addMonths(istDate(), 6),
    lines: [
      { item_id: idOf('Engine oil 10W-30'), qty: 3500 },
      { item_id: idOf('Oil filter'), qty: 1000 },
      { item_id: idOf('General service'), qty: 1000 },
    ],
  });
  await issueBill(db, ctx, bill.id);

  const part = (name, qty = 1000) => ({ item_id: idOf(name), qty });
  const addJob = async (name, whatsapp, vehicle, job, status) => {
    const owner = await createCustomer(db, ctx, {
      name, whatsapp, gstin: null, state_code: null, vehicles: [vehicle],
    });
    const { id } = await createJob(db, ctx, {
      customer_id: owner.id, vehicle_id: owner.vehicles[0].id,
      odometer: null, notes: '', promised_date: istDate(), assigned_to: staff.technician.id, lines: [], ...job,
    });
    if (status !== 'open') {
      await recordDecision(db, ctx, id, 'approved');
      await setJobStatus(db, ctx, id, status);
    }
  };
  await addJob('Sample Customer Two', '919999999998',
    { reg_no: 'MH14GH5678', make: 'Hyundai', model: 'i20' },
    { complaint: 'Squealing from the front when braking', odometer: 48210, assigned_to: null,
      lines: [part('Brake pad set (front)'), part('Brake pad replacement')] }, 'open');
  await addJob('Sample Customer Three', '919999999997',
    { reg_no: 'KA01MJ2022', make: 'Honda', model: 'City' },
    { complaint: '40,000 km service', odometer: 40115,
      lines: [part('Engine oil 10W-30', 3500), part('Oil filter'), part('Air filter'), part('General service')] },
    'in_progress');
  await addJob('Sample Customer Four', '919999999996',
    { reg_no: 'MH12KL9090', make: 'Tata', model: 'Nexon' },
    { complaint: 'Wipers leaving streaks', lines: [part('Wiper blade pair')] }, 'ready');
}

/** Customers whose service date is near or past, or whose bill is still unpaid. */
async function addReminders(ctx, idOf) {
  const day = (offset) => istDate(new Date(Date.now() + offset * 86_400_000));
  const cases = [
    // name, whatsapp, vehicle, billed days ago, service due in days, paid in full
    ['Anita Mehra', '919999999995', { reg_no: 'MH12PQ4411', make: 'Maruti', model: 'Baleno' }, 175, -4, true],
    ['Vikram Joshi', '919999999994', { reg_no: 'MH14RT2208', make: 'Hyundai', model: 'Creta' }, 85, 6, true],
    ['Farhan Qureshi', '919999999993', { reg_no: 'MH09XY7733', make: 'Honda', model: 'Activa' }, 9, 60, false],
    ['Sunita Rao', '919999999992', { reg_no: 'MH12ZZ1020', make: 'Tata', model: 'Tiago' }, 20, 11, false],
  ];
  for (const [name, whatsapp, vehicle, billedDaysAgo, dueIn, paid] of cases) {
    const owner = await createCustomer(db, ctx, { name, whatsapp, gstin: null, state_code: null, vehicles: [vehicle] });
    const { id } = await createBill(db, ctx, {
      customer_id: owner.id, vehicle_id: owner.vehicles[0].id, supply_override: null,
      discount_type: 'none', discount_value: 0, notes: '', next_service_date: day(dueIn),
      lines: [{ item_id: idOf('General service'), qty: 1000 }, { item_id: idOf('Oil filter'), qty: 1000 }],
    });
    const { bill } = await issueBill(db, ctx, id);
    if (paid) await addPayment(db, ctx, id, { amount: bill.grand_total, method: 'upi', paid_date: istDate() });
    await db('bills').where({ id }).update({ bill_date: day(-billedDaysAgo) });
    await db('payments').where({ bill_id: id }).update({ paid_date: day(-billedDaysAgo) });
  }
}

async function addHistory(ctx, customer, idOf) {
  const jobs = [
    [['Engine oil 10W-30', 3500], ['Oil filter', 1000], ['General service', 1000]],
    [['Brake pad set (front)', 1000], ['Brake pad replacement', 1000]],
    [['Spark plug', 4000], ['Air filter', 1000], ['General service', 1000]],
    [['Wiper blade pair', 1000]],
  ];
  const methods = ['upi', 'cash', 'upi', 'card', 'upi', 'bank'];
  let n = 0;
  for (let daysAgo = 45; daysAgo > 0; daysAgo--) {
    const date = istDate(new Date(Date.now() - daysAgo * 86_400_000));
    for (let i = 0; i < [2, 1, 3, 2, 4, 1, 0][daysAgo % 7]; i++, n++) {
      const { id } = await createBill(db, ctx, {
        customer_id: customer.id, vehicle_id: customer.vehicles[0].id, supply_override: null,
        discount_type: 'none', discount_value: 0, notes: '',
        lines: jobs[n % jobs.length].map(([name, qty]) => ({ item_id: idOf(name), qty })),
      });
      const { bill } = await issueBill(db, ctx, id);
      if (n % 5 !== 4) {
        await addPayment(db, ctx, id, {
          amount: bill.grand_total, method: methods[n % methods.length], paid_date: istDate(),
        });
      }
      // Bills are always issued today, so demo ones are moved back afterwards.
      await db('bills').where({ id }).update({ bill_date: date });
      await db('payments').where({ bill_id: id }).update({ paid_date: date });
    }
  }
  await addReminders(ctx, idOf);
  // All that work would leave the demo shelves empty.
  const empty = await db('items').where({ garage_id: ctx.garageId }).where('stock_qty', '<', 0);
  for (const { id, stock_qty } of empty) {
    await db.transaction((trx) =>
      moveStock(trx, ctx, { itemId: id, change: 12_000 - stock_qty, reason: 'adjustment' }));
  }
}
