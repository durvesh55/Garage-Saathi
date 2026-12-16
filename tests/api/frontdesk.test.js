import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { istDate } from '../../shared/dates.js';
import { issue, newCustomer, newDraft, newGarage, newItem, newStaff, startApp } from './helpers.js';

let app, db;
before(async () => {
  ({ app, db } = await startApp({ publicBaseUrl: 'https://x.example.com', publicRequestsPer15Min: 1000 }));
});
after(() => db.destroy());

const today = istDate();
const inDays = (days) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const tokenOf = async (table, id) => (await db(table).where({ id }).first('public_token')).public_token;

async function jobFor(owner, item) {
  const customer = await newCustomer(owner);
  return (await owner.post('/api/jobs').send({
    customer_id: customer.id, vehicle_id: customer.vehicles[0].id, lines: [{ item_id: item.id, qty: 1000 }],
  }).expect(201)).body.job;
}

test('a counter sale uses one unnamed customer that stays out of lists and WhatsApp', async () => {
  const owner = await newGarage(app);
  const first = (await owner.post('/api/customers/walk-in').expect(200)).body.customer;
  const again = (await owner.post('/api/customers/walk-in').expect(200)).body.customer;
  assert.equal(first.id, again.id);
  assert.equal(first.whatsapp, '');
  assert.equal((await owner.get('/api/customers').expect(200)).body.total, 0);

  const part = await newItem(owner);
  const draft = await newDraft(owner, first, [{ item_id: part.id, qty: 1000 }]);
  await issue(owner, draft.id);
  await owner.post(`/api/bills/${draft.id}/whatsapp`).expect(409);
  await owner.get(`/api/bills/${draft.id}/pdf`).expect(200);

  const other = await newGarage(app);
  await other.get(`/api/customers/${first.id}`).expect(404);
});

test('a corrected phone number is used when an issued bill is sent', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const draft = await newDraft(owner, customer, [{ item_id: (await newItem(owner)).id, qty: 1000 }]);
  await issue(owner, draft.id);
  await owner.patch(`/api/customers/${customer.id}`).send({ whatsapp: '91234 56789' }).expect(200);
  const sent = (await owner.post(`/api/bills/${draft.id}/whatsapp`).expect(200)).body;
  assert.match(sent.url, /^https:\/\/wa\.me\/919123456789\?/);
});

test('salary paid goes into the cash book and counts for the month', async () => {
  const owner = await newGarage(app);
  const staff = await newStaff(app, owner, 'technician');
  await owner.patch(`/api/users/${staff.userId}`).send({ salary: 1500000 }).expect(200);
  await owner.post(`/api/users/${staff.userId}/salary`).send({ amount: 500000, method: 'cash' }).expect(204);
  const users = (await owner.get('/api/users').expect(200)).body.users;
  const member = users.find((u) => u.id === staff.userId);
  assert.deepEqual([member.salary, member.paid_this_month], [1500000, 500000]);
  assert.equal((await owner.get('/api/cashbook').expect(200)).body.spent, 500000);

  const other = await newGarage(app);
  await other.post(`/api/users/${staff.userId}/salary`).send({ amount: 100, method: 'cash' }).expect(404);
  await staff.post(`/api/users/${staff.userId}/salary`).send({ amount: 100, method: 'cash' }).expect(403);
});

test('a purchase order is sent, then received into stock once', async () => {
  const owner = await newGarage(app);
  const part = await newItem(owner, { track_stock: true, stock_qty: 1000 });
  const supplier = (await owner.post('/api/suppliers').send({ name: 'Spares', phone: '98765 43210' }).expect(201)).body.supplier;
  const lines = [{ item_id: part.id, qty: 4000 }];
  const { id } = (await owner.post('/api/orders').send({ supplier_id: supplier.id, lines }).expect(201)).body;

  let [order] = (await owner.get('/api/orders').expect(200)).body.orders;
  assert.equal(order.status, 'open');
  assert.match(order.share_url, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.match(decodeURIComponent(order.share_url), /Oil filter x 4/);

  const receive = { lines: [{ item_id: part.id, qty: 4000, cost: 5000 }], paid: 20000, method: 'upi' };
  await owner.post(`/api/orders/${id}/receive`).send(receive).expect(201);
  await owner.post(`/api/orders/${id}/receive`).send(receive).expect(409);
  await owner.post(`/api/orders/${id}/cancel`).expect(409);
  assert.equal((await owner.get(`/api/items/${part.id}`).expect(200)).body.item.stock_qty, 5000);
  [order] = (await owner.get('/api/orders').expect(200)).body.orders;
  assert.equal(order.status, 'received');

  const other = await newGarage(app);
  await other.post('/api/orders').send({ supplier_id: supplier.id, lines }).expect(400);
  await other.post(`/api/orders/${id}/cancel`).expect(404);
});

test('customers can ask for an appointment from the booking link', async () => {
  const owner = await newGarage(app);
  const { path } = (await owner.get('/api/appointments/booking-link').expect(200)).body;
  const link = `/api/public${path}`;
  const shown = (await request(app).get(link).expect(200)).body;
  assert.equal(shown.garage.name, 'Test Garage');
  assert.equal(shown.garage.id, undefined);

  const ask = { name: 'Ravi', phone: '98765 43210', visit_date: inDays(2), visit_time: '10:30' };
  await request(app).post(link).send(ask).expect(204);
  await request(app).post(link).send({ ...ask, visit_date: inDays(-1) }).expect(400);
  await request(app).post(link).send({ ...ask, visit_date: inDays(90) }).expect(400);
  await request(app).post(link).send({ ...ask, status: 'booked' }).expect(400);
  await request(app).post('/api/public/book/nothing').send(ask).expect(404);

  const [visit] = (await owner.get('/api/appointments').expect(200)).body.appointments;
  assert.deepEqual([visit.name, visit.status, visit.phone], ['Ravi', 'requested', '919876543210']);
  const other = await newGarage(app);
  assert.equal((await other.get('/api/appointments').expect(200)).body.appointments.length, 0);
  await other.post(`/api/appointments/${visit.id}/status`).send({ status: 'booked' }).expect(404);
  await owner.post(`/api/appointments/${visit.id}/status`).send({ status: 'cancelled' }).expect(200);
});

test('a bill link takes one rating, which shows in the feedback report', async () => {
  const owner = await newGarage(app);
  const part = await newItem(owner);
  const draft = await newDraft(owner, await newCustomer(owner), [{ item_id: part.id, qty: 1000 }]);
  await issue(owner, draft.id);
  const link = `/api/public/bills/${await tokenOf('bills', draft.id)}`;
  assert.equal((await request(app).get(link).expect(200)).body.rating, null);
  await request(app).post(`${link}/feedback`).send({ rating: 6 }).expect(400);
  await request(app).post(`${link}/feedback`).send({ rating: 4, comment: 'Quick work' }).expect(204);
  await request(app).post(`${link}/feedback`).send({ rating: 1 }).expect(409);
  assert.equal((await request(app).get(link).expect(200)).body.rating, 4);
  const { rows } = (await owner.get('/api/reports/feedback').expect(200)).body;
  assert.deepEqual([rows.length, rows[0].rating, rows[0].comment], [1, 4, 'Quick work']);
  const other = await newGarage(app);
  assert.equal((await other.get('/api/reports/feedback').expect(200)).body.rows.length, 0);
});

test('the tracking link follows a job through its stages', async () => {
  const owner = await newGarage(app);
  const job = await jobFor(owner, await newItem(owner));
  const { path } = (await owner.get(`/api/jobs/${job.id}/track-link`).expect(200)).body;
  const track = async () => (await request(app).get(`/api/public${path}`).expect(200)).body.job;
  assert.equal((await track()).status, 'open');
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'in_progress' }).expect(200);
  const now = await track();
  assert.equal(now.status, 'in_progress');
  assert.ok(now.reached.in_progress && now.reached.open);
  assert.equal(now.customer_name, undefined);

  const sent = (await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'track' }).expect(200)).body;
  assert.match(decodeURIComponent(sent.url), /x\.example\.com\/#\/track\//);
  const other = await newGarage(app);
  await other.get(`/api/jobs/${job.id}/track-link`).expect(404);
});

test('the stock, job and vehicle reports add up', async () => {
  const owner = await newGarage(app);
  const part = await newItem(owner, { track_stock: true, stock_qty: 10000 });
  const customer = await newCustomer(owner);
  const draft = await newDraft(owner, customer, [{ item_id: part.id, qty: 2000 }]);
  await issue(owner, draft.id);
  await jobFor(owner, part);
  const rows = async (name) => (await owner.get(`/api/reports/${name}`).expect(200)).body.rows;

  const [stock] = await rows('stock');
  assert.deepEqual([stock.stock_qty, stock.used, stock.bought], [8000, 2000, 0]);
  assert.equal((await rows('jobs')).length, 1);
  const [vehicle] = await rows('vehicles');
  assert.deepEqual([vehicle.visits, vehicle.billed, vehicle.due], [1, 23600, 23600]);
  await owner.get('/api/reports/stock?format=csv').expect(200);
});
