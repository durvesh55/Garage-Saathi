import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { istDate } from '../../shared/dates.js';
import { issue, newCustomer, newDraft, newGarage, newItem, newStaff, startApp } from './helpers.js';

const BASE = 'https://bills.example.com';
const DAY = 86_400_000;
const inDays = (n) => istDate(new Date(Date.now() + n * DAY));

let app, db, owner, item;
before(async () => {
  ({ app, db } = await startApp({ publicBaseUrl: BASE }));
  owner = await newGarage(app);
  item = await newItem(owner);
});
after(() => db.destroy());

const lines = () => [{ item_id: item.id, qty: 1000 }];
const reminders = async (agent = owner) => (await agent.get('/api/reminders').expect(200)).body;

async function billFor(customer, fields = {}) {
  const draft = await newDraft(owner, customer, lines(), fields);
  return (await issue(owner, draft.id)).bill;
}

test('a service date near or past shows up, a far one does not', async () => {
  const soon = await newCustomer(owner, { name: 'Soon' });
  const late = await newCustomer(owner, { name: 'Late' });
  const far = await newCustomer(owner, { name: 'Far' });
  await billFor(soon, { next_service_date: inDays(5) });
  await billFor(late, { next_service_date: inDays(-20) });
  await billFor(far, { next_service_date: inDays(120) });

  const { service } = await reminders();
  const names = service.map((r) => r.customer_name);
  assert.deepEqual(names.filter((n) => ['Soon', 'Late', 'Far'].includes(n)), ['Late', 'Soon']);
  assert.equal(service.find((r) => r.customer_name === 'Late').days_until, -20);
  assert.equal(service.find((r) => r.customer_name === 'Soon').days_until, 5);
});

test('a newer bill for the same vehicle ends the service reminder', async () => {
  const customer = await newCustomer(owner, { name: 'Returning' });
  await billFor(customer, { next_service_date: inDays(-3) });
  assert.ok((await reminders()).service.some((r) => r.customer_name === 'Returning'));
  await billFor(customer);
  assert.ok(!(await reminders()).service.some((r) => r.customer_name === 'Returning'));
});

test('the date can be set, changed and cleared on an issued bill, and is logged', async () => {
  const customer = await newCustomer(owner, { name: 'Dated' });
  const bill = await billFor(customer);
  const patch = (date) => owner.patch(`/api/bills/${bill.id}/next-service`).send({ next_service_date: date });

  const set = await patch(inDays(2)).expect(200);
  assert.equal(set.body.bill.next_service_date, inDays(2));
  assert.ok((await reminders()).service.some((r) => r.customer_name === 'Dated'));

  await patch(null).expect(200);
  assert.ok(!(await reminders()).service.some((r) => r.customer_name === 'Dated'));

  const log = (await owner.get(`/api/bills/${bill.id}/audit`).expect(200)).body.changes;
  const edits = log.filter((c) => c.changes.next_service_date);
  assert.equal(edits.length, 2);
  assert.deepEqual(edits[0].changes.next_service_date, { from: null, to: inDays(2) });
});

test('the date needs a real date, a vehicle and an open bill', async () => {
  const customer = await newCustomer(owner, { name: 'Checks' });
  const bill = await billFor(customer);
  const patch = (body, id = bill.id) => owner.patch(`/api/bills/${id}/next-service`).send(body);
  const bad = await patch({ next_service_date: '2026-02-30' }).expect(400);
  assert.match(JSON.stringify(bad.body), /next_service_date/);
  await patch({ next_service_date: 'soon' }).expect(400);
  await patch({}).expect(400);
  await patch({ next_service_date: inDays(1), extra: 1 }).expect(400);

  const noVehicle = await newCustomer(owner, { name: 'Walk-in', vehicles: [] });
  const draft = await newDraft(owner, noVehicle, lines());
  await patch({ next_service_date: inDays(1) }, draft.id).expect(400);
  await owner.post('/api/bills')
    .send({ customer_id: noVehicle.id, lines: lines(), next_service_date: inDays(1) }).expect(400);

  await owner.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'Mistake' }).expect(200);
  await patch({ next_service_date: inDays(1) }).expect(409);
  await patch({ next_service_date: inDays(1) }, 999999).expect(404);
});

test('unpaid bills appear once they are a few days old', async () => {
  const customer = await newCustomer(owner, { name: 'Owes' });
  const fresh = await billFor(customer);
  const old = await billFor(await newCustomer(owner, { name: 'Owes Longer' }));
  await db('bills').where({ id: old.id }).update({ bill_date: inDays(-10) });
  await owner.post(`/api/bills/${old.id}/payments`).send({ amount: 500, method: 'cash' }).expect(201);

  const { unpaid } = await reminders();
  assert.ok(!unpaid.some((r) => r.bill_id === fresh.id));
  const row = unpaid.find((r) => r.bill_id === old.id);
  assert.equal(row.days_pending, 10);
  assert.equal(row.balance, old.grand_total - 500);
  assert.equal(row.last_reminded, null);

  await owner.post(`/api/bills/${old.id}/payments`).send({ amount: row.balance, method: 'cash' }).expect(201);
  assert.ok(!(await reminders()).unpaid.some((r) => r.bill_id === old.id));
});

test('sending opens WhatsApp with the message, and remembers it', async () => {
  const customer = await newCustomer(owner, { name: 'Chased', whatsapp: '9811122233' });
  const bill = await billFor(customer, { next_service_date: inDays(-2) });
  await db('bills').where({ id: bill.id }).update({ bill_date: inDays(-8) });

  const service = await owner.post('/api/reminders/send').send({ kind: 'service', bill_id: bill.id }).expect(200);
  assert.equal(service.body.type, 'link');
  const url = new URL(service.body.url);
  assert.equal(url.pathname, '/919811122233');
  const text = url.searchParams.get('text');
  assert.match(text, /Hello Chased,/);
  assert.match(text, /was due for its service on/);
  assert.match(text, /Test Garage/);

  const unpaid = await owner.post('/api/reminders/send').send({ kind: 'unpaid', bill_id: bill.id }).expect(200);
  const money = new URL(unpaid.body.url).searchParams.get('text');
  assert.match(money, /₹118\.00 is still pending on bill GS\//);
  assert.match(money, new RegExp(`View and pay: ${BASE}/#/bill/`));

  const body = await reminders();
  assert.ok(body.service.find((r) => r.bill_id === bill.id).last_reminded);
  assert.ok(body.unpaid.find((r) => r.bill_id === bill.id).last_reminded);
  assert.equal(await db('reminder_log').where({ bill_id: bill.id }).count({ n: '*' }).first().then((r) => Number(r.n)), 2);
});

test('sending checks the bill', async () => {
  const customer = await newCustomer(owner, { name: 'Paid up' });
  const bill = await billFor(customer);
  const send = (body) => owner.post('/api/reminders/send').send(body);
  await send({ kind: 'service', bill_id: bill.id }).expect(409); // no date
  await owner.post(`/api/bills/${bill.id}/payments`).send({ amount: bill.grand_total, method: 'upi' }).expect(201);
  await send({ kind: 'unpaid', bill_id: bill.id }).expect(409); // nothing owed
  await send({ kind: 'other', bill_id: bill.id }).expect(400);
  await send({ kind: 'unpaid', bill_id: 999999 }).expect(404);
  await send({ kind: 'unpaid' }).expect(400);
});

test('only owners and managers see reminders, and other garages never do', async () => {
  const tech = await newStaff(app, owner, 'technician');
  const manager = await newStaff(app, owner, 'manager');
  await tech.get('/api/reminders').expect(403);
  await tech.post('/api/reminders/send').send({ kind: 'unpaid', bill_id: 1 }).expect(403);
  await manager.get('/api/reminders').expect(200);

  const stranger = await newGarage(app);
  assert.deepEqual((await reminders(stranger)).service, []);
  const mine = (await reminders()).service[0];
  await stranger.post('/api/reminders/send').send({ kind: 'service', bill_id: mine.bill_id }).expect(404);
  await stranger.patch(`/api/bills/${mine.bill_id}/next-service`).send({ next_service_date: null }).expect(404);
});

test('the home screen counts reminders', async () => {
  const { service, unpaid } = await reminders();
  const home = (await owner.get('/api/dashboard').expect(200)).body;
  assert.deepEqual(home.reminders, { service: service.length, unpaid: unpaid.length });
});
