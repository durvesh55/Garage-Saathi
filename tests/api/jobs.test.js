import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import request from 'supertest';
import { issue, newCustomer, newGarage, newItem, newStaff, startApp } from './helpers.js';

const BASE = 'https://bills.example.com';
const { app, db } = await startApp({ publicBaseUrl: BASE });
after(() => db.destroy());

async function newJob(agent, fields = {}) {
  const customer = fields.customer ?? (await newCustomer(agent));
  const { customer: _c, ...rest } = fields;
  const res = await agent.post('/api/jobs').send({
    customer_id: customer.id, vehicle_id: customer.vehicles[0].id, complaint: 'Brake noise', ...rest,
  }).expect(201);
  return res.body.job;
}

const body = (job, changes = {}) => ({
  customer_id: job.customer_id, vehicle_id: job.vehicle_id, complaint: job.complaint,
  lines: job.lines.map(({ item_id, type, name, qty, unit_price, gst_rate, hsn_sac, unit }) => ({
    item_id, type, name, qty, unit_price, gst_rate, hsn_sac, unit,
  })),
  ...changes,
});

async function sendEstimate(agent, job) {
  const res = await agent.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(200);
  const message = new URL(res.body.url).searchParams.get('text');
  return message.match(/#\/estimate\/([\w-]+)/)[1];
}

test('a job goes from complaint to approved estimate to issued bill', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner, { track_stock: true, stock_qty: 5000 });
  const job = await newJob(owner, { lines: [{ item_id: item.id, qty: 2000 }] });
  assert.equal(job.job_no, 1);
  assert.equal(job.grand_total, 23600); // 2 x 100.00 + 18%

  const token = await sendEstimate(owner, job);
  const { body: shown } = await request(app).get(`/api/public/estimates/${token}`).expect(200);
  assert.equal(shown.estimate.totals.grand_total, 23600);
  assert.equal(JSON.stringify(shown).includes('98765'), false, 'no phone number on a public page');

  await request(app).post(`/api/public/estimates/${token}`)
    .send({ decision: 'approved', version: shown.estimate.version }).expect(200);
  const { body: after } = await owner.get(`/api/jobs/${job.id}`).expect(200);
  assert.equal(after.job.estimate_status, 'approved');
  assert.equal(after.job.events.at(-1).action, 'customer_approved');
  assert.equal(after.job.events.at(-1).user_name, null);

  const { body: { bill } } = await owner.post(`/api/jobs/${job.id}/bill`).expect(201);
  assert.equal(bill.status, 'draft');
  assert.equal(bill.grand_total, 23600);
  await owner.post(`/api/jobs/${job.id}/bill`).expect(409);
  await issue(owner, bill.id);
  const stock = await owner.get(`/api/items/${item.id}`).expect(200);
  assert.equal(stock.body.item.stock_qty, 3000, 'stock moves once, when the bill is issued');
});

test('changing the price cancels an approval and blocks a stale one', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const job = await newJob(owner, { lines: [{ item_id: item.id, qty: 1000 }] });
  const token = await sendEstimate(owner, job);

  const dearer = body(job);
  dearer.lines[0].unit_price = 99900;
  const { body: { job: changed } } = await owner.put(`/api/jobs/${job.id}`).send(dearer).expect(200);
  assert.equal(changed.estimate_status, 'none');
  await request(app).get(`/api/public/estimates/${token}`).expect(409);

  await sendEstimate(owner, job);
  await request(app).post(`/api/public/estimates/${token}`)
    .send({ decision: 'approved', version: 1 }).expect(409);
  await request(app).post(`/api/public/estimates/${token}`)
    .send({ decision: 'declined', version: 2 }).expect(200);
  await request(app).post(`/api/public/estimates/${token}`)
    .send({ decision: 'approved', version: 2 }).expect(409);
  await owner.post(`/api/jobs/${job.id}/bill`).expect(409);

  // Notes are not part of what the customer agreed to.
  await owner.post(`/api/jobs/${job.id}/decision`).send({ decision: 'approved' }).expect(200);
  const { body: { job: noted } } = await owner.put(`/api/jobs/${job.id}`)
    .send({ ...dearer, notes: 'Keys in drawer' }).expect(200);
  assert.equal(noted.estimate_status, 'approved');
});

test('a billed job keeps its lines, and deleting the draft bill frees it', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const job = await newJob(owner, { lines: [{ item_id: item.id, qty: 1000 }] });
  await owner.patch(`/api/items/${item.id}`).send({ active: false }).expect(200);
  const { body: { bill } } = await owner.post(`/api/jobs/${job.id}/bill`).expect(201);

  const more = body(job);
  more.lines[0].qty = 2000;
  await owner.put(`/api/jobs/${job.id}`).send(more).expect(409);
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'cancelled' }).expect(409);
  await owner.delete(`/api/bills/${bill.id}`).expect(204);
  await owner.put(`/api/jobs/${job.id}`).send(more).expect(200);
});

test('technicians can work on jobs but not answer for the customer', async () => {
  const owner = await newGarage(app);
  const tech = await newStaff(app, owner, 'technician');
  const job = await newJob(tech, { assigned_to: tech.userId });
  assert.equal(job.assigned_name, 'technician');
  await tech.post(`/api/jobs/${job.id}/status`).send({ status: 'in_progress' }).expect(200);
  await tech.post(`/api/jobs/${job.id}/decision`).send({ decision: 'approved' }).expect(403);
  await tech.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(403);

  const { body: list } = await owner.get(`/api/jobs?status=active&assigned_to=${tech.userId}`).expect(200);
  assert.equal(list.jobs.length, 1);
  assert.deepEqual(list.counts, { open: 0, in_progress: 1, ready: 0 });
});

test('jobs reject bad input and stay inside their garage', async () => {
  const owner = await newGarage(app);
  const rival = await newGarage(app);
  const rivalStaff = await newStaff(app, rival, 'technician');
  const job = await newJob(owner);
  const other = await newCustomer(owner);

  await owner.put(`/api/jobs/${job.id}`).send(body(job, { vehicle_id: other.vehicles[0].id })).expect(400);
  await owner.put(`/api/jobs/${job.id}`).send(body(job, { assigned_to: rivalStaff.userId })).expect(400);
  await owner.post(`/api/jobs/${job.id}/bill`).expect(400);
  await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'ready' }).expect(409);
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'lost' }).expect(400);
  await rival.get(`/api/jobs/${job.id}`).expect(404);
  await rival.put(`/api/jobs/${job.id}`).send(body(job)).expect(404);
  await rival.post(`/api/jobs/${job.id}/bill`).expect(404);
  await request(app).get('/api/jobs').expect(401);
  await request(app).get('/api/public/estimates/nope').expect(404);

  // A link exists from the start, but shows nothing until staff send it.
  const { public_token } = await db('jobs').where({ id: job.id }).first();
  await request(app).get(`/api/public/estimates/${public_token}`).expect(409);
});

test('the ready message has payment options once the bill is issued, but not for a draft', async () => {
  const owner = await newGarage(app, { upi_id: 'garage@okaxis' });
  const item = await newItem(owner);
  const job = await newJob(owner, { lines: [{ item_id: item.id, qty: 1000 }] });
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'ready' }).expect(200);
  const { body: { bill } } = await owner.post(`/api/jobs/${job.id}/bill`).expect(201);
  const ready = async () => {
    const res = await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'ready' }).expect(200);
    return new URL(res.body.url).searchParams.get('text');
  };
  assert.ok(!(await ready()).includes('Ways to pay'));
  await issue(owner, bill.id);
  const text = await ready();
  for (const part of ['*Ways to pay ₹118.00*', 'UPI ID: garage@okaxis', `${BASE}/#/bill/`]) assert.ok(text.includes(part), part);
  const token = text.split('/#/bill/')[1];
  await request(app).get(`/api/public/bills/${token}`).expect(200);
});

test('the ready message leaves the bill out if the job was moved to another customer', async () => {
  const owner = await newGarage(app, { upi_id: 'garage@okaxis' });
  const item = await newItem(owner);
  const job = await newJob(owner, { lines: [{ item_id: item.id, qty: 1000 }] });
  const { body: { bill } } = await owner.post(`/api/jobs/${job.id}/bill`).expect(201);
  await issue(owner, bill.id);
  const other = await newCustomer(owner, { name: 'Bina', whatsapp: '98765 00000' });
  await owner.put(`/api/jobs/${job.id}`)
    .send(body(job, { customer_id: other.id, vehicle_id: other.vehicles[0].id })).expect(200);
  await owner.post(`/api/jobs/${job.id}/status`).send({ status: 'ready' }).expect(200);
  const res = await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'ready' }).expect(200);
  const text = new URL(res.body.url).searchParams.get('text');
  assert.ok(text.includes('Bina') && !text.includes('/#/bill/') && !text.includes('Total'), text);
});
