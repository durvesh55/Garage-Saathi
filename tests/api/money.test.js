import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { istDate } from '../../shared/dates.js';
import { issue, newCustomer, newGarage, newItem, newStaff, startApp } from './helpers.js';

let app, db;
before(async () => { ({ app, db } = await startApp({ publicBaseUrl: 'https://x.example.com' })); });
after(() => db.destroy());

const today = istDate();
const book = async (agent) => (await agent.get('/api/cashbook').expect(200)).body;
const stock = async (agent, item) => (await agent.get(`/api/items/${item.id}`).expect(200)).body.item.stock_qty;

async function jobFor(owner, item) {
  const customer = await newCustomer(owner);
  return (await owner.post('/api/jobs').send({
    customer_id: customer.id, vehicle_id: customer.vehicles[0].id, lines: [{ item_id: item.id, qty: 1000 }],
  }).expect(201)).body.job; // 100.00 + 18% = 118.00
}

test('money in and out is kept in the day book, and voiding takes it off', async () => {
  const owner = await newGarage(app);
  await owner.post('/api/cashbook').send({ direction: 'out', amount: 5000, method: 'cash', category: 'Tea' }).expect(201);
  const added = await owner.post('/api/cashbook').send({ direction: 'in', amount: 20000, method: 'cash', category: 'Scrap sold' }).expect(201);
  await owner.post('/api/cashbook').send({ direction: 'out', amount: 1000, method: 'upi', category: 'Courier' }).expect(201);
  let day = await book(owner);
  assert.deepEqual([day.received, day.spent, day.cash_in_hand], [20000, 6000, 15000]);
  assert.deepEqual(day.month, { received: 20000, spent: 6000 });

  await owner.post(`/api/cashbook/${added.body.id}/void`).expect(204);
  await owner.post(`/api/cashbook/${added.body.id}/void`).expect(404);
  day = await book(owner);
  assert.equal(day.received, 0);
});

test('the day book refuses bad entries', async () => {
  const owner = await newGarage(app);
  const send = (body) => owner.post('/api/cashbook').send({ direction: 'out', amount: 100, method: 'cash', category: 'x', ...body });
  await send({ amount: 0 }).expect(400);
  await send({ amount: -5 }).expect(400);
  await send({ method: 'gold' }).expect(400);
  await send({ category: '' }).expect(400);
  await send({ entry_date: '2999-01-01' }).expect(400);
  await send({ supplier_id: 9999 }).expect(400);
  await send({ direction: 'in', supplier_id: 1 }).expect(400);
  await send({ garage_id: 1 }).expect(400);
});

test('a purchase adds stock, pays from the book and leaves the rest owed', async () => {
  const owner = await newGarage(app);
  const part = await newItem(owner, { track_stock: true, stock_qty: 2000 });
  const supplier = (await owner.post('/api/suppliers').send({ name: 'Pune Spares' }).expect(201)).body.supplier;
  const lines = [{ item_id: part.id, qty: 10000, cost: 6000 }]; // 10 pieces at 60.00
  const made = (await owner.post('/api/purchases').send({ supplier_id: supplier.id, lines, paid: 25000 }).expect(201)).body;
  assert.equal(made.total, 60000);
  assert.equal(await stock(owner, part), 12000);
  assert.equal((await book(owner)).spent, 25000);
  const balance = async () => (await owner.get('/api/suppliers').expect(200)).body.suppliers[0].balance;
  assert.equal(await balance(), 35000);

  await owner.post('/api/cashbook').send({ direction: 'out', amount: 35000, method: 'upi', category: 'Supplier payment', supplier_id: supplier.id }).expect(201);
  assert.equal(await balance(), 0);

  const paidWithPurchase = (await book(owner)).entries.find((e) => e.locked);
  await owner.post(`/api/cashbook/${paidWithPurchase.id}/void`).expect(409);
  await owner.post(`/api/purchases/${made.id}/void`).expect(204);
  await owner.post(`/api/purchases/${made.id}/void`).expect(409);
  assert.equal(await stock(owner, part), 2000);
  assert.equal((await book(owner)).spent, 35000); // the separate payment stays
  assert.equal(await balance(), -35000); // so the supplier now holds that money
});

test('a purchase is checked before anything changes', async () => {
  const owner = await newGarage(app);
  const part = await newItem(owner, { track_stock: true, stock_qty: 1000 });
  const line = { item_id: part.id, qty: 1000, cost: 500 };
  const send = (body) => owner.post('/api/purchases').send({ lines: [line], paid: 500, ...body });
  await send({ lines: [] }).expect(400);
  await send({ lines: [{ ...line, item_id: 99999 }] }).expect(400);
  await send({ lines: [{ ...line, qty: 0 }] }).expect(400);
  await send({ paid: 501 }).expect(400);
  await send({ paid: 0 }).expect(400); // money owed needs a supplier
  await send({ purchase_date: '2999-01-01' }).expect(400);
  assert.equal(await stock(owner, part), 1000);
  assert.equal((await book(owner)).spent, 0);
});

test('an advance is in the book at once, and pays the bill when it is issued', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const job = await jobFor(owner, item);
  const advance = (amount) => owner.post(`/api/jobs/${job.id}/advances`).send({ amount, method: 'cash' });
  await advance(20000).expect(400); // more than the estimate
  const res = (await advance(5000).expect(201)).body.job;
  assert.equal(res.advance_total, 5000);
  assert.equal((await book(owner)).received, 5000);

  const message = (await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(200)).body.url;
  assert.match(decodeURIComponent(message), /\*Advance: Rs50\.00 \/-\*\n\*Balance: Rs68\.00 \/-\*/);

  const draft = (await owner.post(`/api/jobs/${job.id}/bill`).expect(201)).body.bill;
  const bill = (await issue(owner, draft.id)).bill;
  assert.deepEqual([bill.paid_total, bill.balance, bill.status], [5000, 6800, 'partially_paid']);
  assert.equal((await book(owner)).received, 5000); // not counted twice

  await advance(100).expect(409); // billed: take it on the bill
  await owner.post(`/api/jobs/${job.id}/advances/${res.advances[0].id}/void`).expect(409);
  await owner.post(`/api/bills/${bill.id}/payments`).send({ amount: 6800, method: 'upi' }).expect(201);
  assert.equal((await book(owner)).received, 11800);

  // cancelling the bill keeps the advance as money received, and a new bill uses it again
  await owner.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'Wrong part' }).expect(200);
  assert.equal((await book(owner)).received, 5000);
  const again = (await owner.post(`/api/jobs/${job.id}/bill`).expect(201)).body.bill;
  assert.equal((await issue(owner, again.id)).bill.paid_total, 5000);
});

test('an advance can be removed before it is used', async () => {
  const owner = await newGarage(app);
  const job = await jobFor(owner, await newItem(owner));
  const res = (await owner.post(`/api/jobs/${job.id}/advances`).send({ amount: 100, method: 'upi' }).expect(201)).body.job;
  const gone = (await owner.post(`/api/jobs/${job.id}/advances/${res.advances[0].id}/void`).expect(200)).body.job;
  assert.equal(gone.advance_total, 0);
  assert.equal((await book(owner)).received, 0);
});

test('the day summary totals today for the owner to send', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const job = await jobFor(owner, item);
  const draft = (await owner.post(`/api/jobs/${job.id}/bill`).expect(201)).body.bill;
  await issue(owner, draft.id);
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'delivered' }).expect(200);
  await owner.post('/api/cashbook').send({ direction: 'out', amount: 3000, method: 'cash', category: 'Tea' }).expect(201);
  const { text, url } = (await owner.get('/api/dashboard/day-summary').expect(200)).body;
  for (const line of ['Vehicles delivered: 1', 'Bills made: 1 (₹118.00)', 'Money paid out: ₹30.00', 'Customers still owe: ₹118.00']) {
    assert.ok(text.includes(line), `${line} missing from ${text}`);
  }
  assert.ok(url.startsWith('https://wa.me/?text='));
});

test('technicians see no money, and one garage cannot touch another’s', async () => {
  const owner = await newGarage(app);
  const tech = await newStaff(app, owner, 'technician');
  for (const path of ['/api/cashbook', '/api/suppliers', '/api/purchases', '/api/dashboard/day-summary']) {
    await tech.get(path).expect(403);
  }
  const item = await newItem(owner, { track_stock: true, stock_qty: 1000 });
  const job = await jobFor(owner, item);
  await tech.post(`/api/jobs/${job.id}/advances`).send({ amount: 100, method: 'cash' }).expect(403);
  const supplier = (await owner.post('/api/suppliers').send({ name: 'Mine' }).expect(201)).body.supplier;
  const entry = (await owner.post('/api/cashbook').send({ direction: 'in', amount: 100, method: 'cash', category: 'x' }).expect(201)).body;
  const purchase = (await owner.post('/api/purchases').send({ lines: [{ item_id: item.id, qty: 1000, cost: 100 }], paid: 100 }).expect(201)).body;
  const advanced = (await owner.post(`/api/jobs/${job.id}/advances`).send({ amount: 100, method: 'cash' }).expect(201)).body.job;

  const rival = await newGarage(app);
  await rival.post(`/api/cashbook/${entry.id}/void`).expect(404);
  await rival.post(`/api/purchases/${purchase.id}/void`).expect(404);
  await rival.post(`/api/jobs/${job.id}/advances`).send({ amount: 100, method: 'cash' }).expect(404);
  await rival.post(`/api/jobs/${job.id}/advances/${advanced.advances[0].id}/void`).expect(404);
  await rival.post('/api/cashbook').send({ direction: 'out', amount: 1, method: 'cash', category: 'x', supplier_id: supplier.id }).expect(400);
  await rival.post('/api/purchases').send({ lines: [{ item_id: item.id, qty: 1000, cost: 100 }], paid: 100 }).expect(400);
  await rival.post('/api/purchases').send({ supplier_id: supplier.id, lines: [{ item_id: item.id, qty: 1000, cost: 100 }] }).expect(400);
  assert.equal((await book(rival)).entries.length, 0);
  assert.equal((await rival.get('/api/suppliers')).body.suppliers.length, 0);
  assert.equal((await rival.get('/api/purchases')).body.purchases.length, 0);
});

// A tiny but real JPEG header is enough for the server's check.
const jpeg = (size = 100) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 1)]).toString('base64');

test('photos on a job show on the customer’s estimate, and nowhere else', async () => {
  const owner = await newGarage(app);
  const tech = await newStaff(app, owner, 'technician');
  const job = await jobFor(owner, await newItem(owner));
  const add = (body, agent = tech) => agent.post(`/api/jobs/${job.id}/photos`).send(body);
  await add({ data: Buffer.from('<script>alert(1)</script>').toString('base64') }).expect(400);
  await add({ data: jpeg(700_000) }).expect(400);
  const res = (await add({ data: jpeg(), caption: 'Worn brake pad' }).expect(201)).body.job;
  const photo = res.photos[0];

  const shown = await owner.get(`/api/jobs/${job.id}/photos/${photo.id}`).expect(200);
  assert.match(shown.headers['content-type'], /image\/jpeg/);

  const url = (await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(200)).body.url;
  const token = decodeURIComponent(url).match(/#\/estimate\/([\w-]+)/)[1];
  const seen = (await request(app).get(`/api/public/estimates/${token}`).expect(200)).body.estimate;
  assert.deepEqual(seen.photos, [{ id: photo.id, caption: 'Worn brake pad' }]);
  await request(app).get(`/api/public/estimates/${token}/photos/${photo.id}`).expect(200);
  await request(app).get(`/api/public/estimates/wrong/photos/${photo.id}`).expect(404);

  const rival = await newGarage(app);
  await rival.get(`/api/jobs/${job.id}/photos/${photo.id}`).expect(404);
  await rival.post(`/api/jobs/${job.id}/photos`).send({ data: jpeg() }).expect(404);
  await rival.post(`/api/jobs/${job.id}/photos/${photo.id}/remove`).expect(404);

  await tech.post(`/api/jobs/${job.id}/photos/${photo.id}/remove`).expect(403);
  await owner.post(`/api/jobs/${job.id}/photos/${photo.id}/remove`).expect(200);
  await request(app).get(`/api/public/estimates/${token}/photos/${photo.id}`).expect(404);
});

test('a job holds only so many photos', async () => {
  const owner = await newGarage(app);
  const job = await jobFor(owner, await newItem(owner));
  for (let i = 0; i < 8; i++) await owner.post(`/api/jobs/${job.id}/photos`).send({ data: jpeg() }).expect(201);
  await owner.post(`/api/jobs/${job.id}/photos`).send({ data: jpeg() }).expect(409);
});
