import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { financialYear, istDate } from '../../shared/dates.js';
import { issue, newCustomer, newDraft, newGarage, newItem, startApp } from './helpers.js';

let app, db, owner, customer, item;
before(async () => ({ app, db } = await startApp()));
after(() => db.destroy());
beforeEach(async () => {
  owner = await newGarage(app);
  customer = await newCustomer(owner);
  item = await newItem(owner, { track_stock: true, stock_qty: 10000 });
});

const line = (qty = 1000, fields = {}) => ({ item_id: item.id, qty, ...fields });
const getBill = async (id) => (await owner.get(`/api/bills/${id}`).expect(200)).body.bill;
const stock = async () => (await owner.get(`/api/items/${item.id}`)).body.item.stock_qty;
const pay = (id, amount, fields = {}) =>
  owner.post(`/api/bills/${id}/payments`).send({ amount, method: 'upi', ...fields });
const number = (n) => `GS/${financialYear(istDate())}/${String(n).padStart(4, '0')}`;

test('draft to paid: totals, number, stock and payments', async () => {
  const draft = await newDraft(
    owner, customer,
    [line(2500), { type: 'labour', name: 'Fitting', unit_price: 5000, qty: 1000 }],
    { discount_type: 'amount', discount_value: 3000 }
  );
  assert.equal(draft.status, 'draft');
  assert.equal(draft.bill_no, null);
  assert.equal(draft.subtotal, 30000);
  assert.equal(draft.taxable, 27000);
  assert.equal(draft.cgst, 2430);
  assert.equal(draft.grand_total, 31900);
  assert.equal(draft.round_off, 40);
  assert.equal(await stock(), 10000);

  const { bill } = await issue(owner, draft.id);
  assert.equal(bill.status, 'pending');
  assert.equal(bill.bill_no, number(1));
  assert.equal(bill.bill_date, istDate());
  assert.equal(await stock(), 7500);

  const part = (await pay(bill.id, 10000).expect(201)).body.bill;
  assert.deepEqual([part.status, part.balance], ['partially_paid', 21900]);
  await pay(bill.id, 21901).expect(400);
  await pay(bill.id, 21900, { paid_date: '2099-01-01' }).expect(400);
  const paid = (await pay(bill.id, 21900).expect(201)).body.bill;
  assert.deepEqual([paid.status, paid.balance], ['paid', 0]);
  await pay(bill.id, 1).expect(409);
  assert.equal(await stock(), 7500); // paying does not deduct a second time
});

test('numbers have no gaps after deleted drafts, failures or simultaneous issues', async () => {
  const drafts = [];
  for (let i = 0; i < 6; i++) drafts.push(await newDraft(owner, customer, [line()]));
  const empty = await newDraft(owner, customer, []);

  await owner.delete(`/api/bills/${drafts[0].id}`).expect(204);
  await owner.post(`/api/bills/${empty.id}/issue`).expect(400);
  const results = await Promise.all(drafts.slice(1).map((d) => issue(owner, d.id)));
  assert.deepEqual(results.map((r) => r.bill.bill_no).sort(), [1, 2, 3, 4, 5].map(number));
});

test('a failure part-way through issuing undoes everything', async () => {
  const draft = await newDraft(owner, customer, [line()]);
  // Without its table, writing the stock movement fails after the bill has been changed.
  await db.schema.renameTable('stock_movements', 'stock_movements_away');
  const { error } = console;
  console.error = () => {};
  await owner.post(`/api/bills/${draft.id}/issue`).expect(500);
  console.error = error;
  await db.schema.renameTable('stock_movements_away', 'stock_movements');

  assert.equal((await getBill(draft.id)).status, 'draft');
  assert.equal(await stock(), 10000);
  assert.equal((await issue(owner, draft.id)).bill.bill_no, number(1));
});

test('issuing the same bill twice at once works only once', async () => {
  const draft = await newDraft(owner, customer, [line()]);
  const responses = await Promise.all(
    [1, 2].map(() => owner.post(`/api/bills/${draft.id}/issue`))
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await stock(), 9000);
});

test('later price, name and customer changes do not alter an issued bill', async () => {
  const { bill } = await issue(owner, (await newDraft(owner, customer, [line()])).id);
  await owner.patch(`/api/items/${item.id}`).send({ name: 'New', unit_price: 99900, gst_rate: 500 }).expect(200);
  await owner.patch(`/api/customers/${customer.id}`).send({ name: 'Renamed' }).expect(200);
  assert.deepEqual(await getBill(bill.id), bill);
});

test('issued bills are locked', async () => {
  const { bill } = await issue(owner, (await newDraft(owner, customer, [line()])).id);
  await owner.put(`/api/bills/${bill.id}`).send({ customer_id: customer.id, lines: [] }).expect(409);
  await owner.delete(`/api/bills/${bill.id}`).expect(409);
});

test('cancelling keeps the number, returns stock and voids payments', async () => {
  const { bill } = await issue(owner, (await newDraft(owner, customer, [line(4000)])).id);
  await pay(bill.id, 1000).expect(201);
  await owner.post(`/api/bills/${bill.id}/cancel`).send({}).expect(400);
  const { bill: cancelled } = (
    await owner.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'Wrong part' }).expect(200)
  ).body;

  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.bill_no, number(1));
  assert.equal(cancelled.balance, 0);
  assert.ok(cancelled.payments[0].voided_at);
  assert.equal(await stock(), 10000);
  await owner.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'again' }).expect(409);
  assert.equal(await stock(), 10000);
  assert.equal((await issue(owner, (await newDraft(owner, customer, [line()])).id)).bill.bill_no, number(2));
});

test('selling more than the stock warns but does not block', async () => {
  const { warnings } = await issue(owner, (await newDraft(owner, customer, [line(12000)])).id);
  assert.equal(warnings.length, 1);
  assert.equal(await stock(), -2000);
});

test('charges IGST for another state, following a late correction or an override', async () => {
  const draft = await newDraft(owner, customer, [line()]);
  assert.deepEqual([draft.cgst, draft.sgst, draft.igst], [900, 900, 0]);

  await owner.patch(`/api/customers/${customer.id}`).send({ state_code: '29' }).expect(200);
  const { bill } = await issue(owner, draft.id);
  assert.deepEqual([bill.cgst, bill.sgst, bill.igst], [0, 0, 1800]);
  assert.equal(bill.place_of_supply, '29');

  const local = await newDraft(owner, customer, [line()], { supply_override: '27' });
  assert.equal((await issue(owner, local.id)).bill.igst, 0);
});

test('a garage without a GSTIN charges no GST', async () => {
  const unregistered = await newGarage(app, { gstin: null });
  const part = await newItem(unregistered);
  const draft = await newDraft(unregistered, await newCustomer(unregistered), [{ item_id: part.id, qty: 1000 }]);
  const { bill } = await issue(unregistered, draft.id);
  assert.equal(bill.grand_total, 10000);
  assert.equal(bill.gst_applied, false);
  assert.equal(bill.lines[0].gst_rate, 0);
});

test('logs who changed what', async () => {
  const draft = await newDraft(owner, customer, [line()]);
  await owner
    .put(`/api/bills/${draft.id}`)
    .send({ customer_id: customer.id, vehicle_id: customer.vehicles[0].id, lines: [line(2000, { unit_price: 9000 })] })
    .expect(200);
  await issue(owner, draft.id);
  await pay(draft.id, 100).expect(201);
  await owner.post(`/api/bills/${draft.id}/cancel`).send({ reason: 'Test' }).expect(200);

  const { changes } = (await owner.get(`/api/bills/${draft.id}/audit`)).body;
  assert.deepEqual(changes.map((c) => c.action), ['created', 'updated', 'issued', 'payment_added', 'cancelled']);
  assert.ok(changes.every((c) => c.user_name === 'Owner' && c.created_at));
  assert.deepEqual(changes[1].changes.grand_total, { from: 11800, to: 21200 });
  assert.equal(changes[1].changes.lines.to[0].unit_price, 9000);
});

test('rejects invalid bills with the field named', async () => {
  const post = (fields) =>
    owner.post('/api/bills').send({ customer_id: customer.id, lines: [line()], ...fields });
  const badQty = await post({ lines: [line(0)] }).expect(400);
  assert.ok(badQty.body.error.fields['lines.0.qty']);
  await post({ lines: [{ qty: 1000 }] }).expect(400);
  await post({ discount_type: 'percent', discount_value: 10001 }).expect(400);
  await post({ discount_type: 'amount', discount_value: 10001 }).expect(400);
  await post({ customer_id: 999999 }).expect(400);
  await owner.patch(`/api/items/${item.id}`).send({ active: false }).expect(200);
  await post({}).expect(400);
});

test('dashboard, reports and CSV agree with the bills', async () => {
  const bills = [];
  for (const fields of [{}, { gst_rate: 500 }, {}]) {
    bills.push((await issue(owner, (await newDraft(owner, customer, [line(1000, fields)])).id)).bill);
  }
  await pay(bills[0].id, 1800).expect(201);
  await owner.post(`/api/bills/${bills[2].id}/cancel`).send({ reason: 'x' }).expect(200);
  await newDraft(owner, customer, [line()]);

  const dashboard = (await owner.get('/api/dashboard')).body;
  assert.equal(dashboard.billed_today, 22300);
  assert.equal(dashboard.total_billed, 22300);
  assert.equal(dashboard.pending_amount, 20500);
  assert.equal(dashboard.recent_bills.length, 4);

  const report = async (path) => (await owner.get(`/api/reports/${path}`).expect(200)).body.rows;
  assert.deepEqual(await report('daily-revenue'), [
    { date: istDate(), bills: 2, taxable: 20000, tax: 2300, billed: 22300, collected: 1800 },
  ]);
  assert.deepEqual((await report('pending')).map((r) => r.balance), [10000, 10500]);
  assert.deepEqual(await report('gst-summary'), [
    { gst_rate: 500, taxable: 10000, cgst: 250, sgst: 250, igst: 0, total_tax: 500 },
    { gst_rate: 1800, taxable: 10000, cgst: 900, sgst: 900, igst: 0, total_tax: 1800 },
  ]);

  const csv = await owner.get('/api/reports/gst-summary?format=csv').expect(200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.text, /18,100\.00,9\.00,9\.00,0\.00,18\.00/);
  await owner.get('/api/reports/pending?from=2026-02-01&to=2026-01-01').expect(400);
  await owner.get('/api/reports/pending?from=2026-02-30').expect(400);
});

test('bill list filters by status and search', async () => {
  const { bill } = await issue(owner, (await newDraft(owner, customer, [line()])).id);
  await newDraft(owner, customer, [line()]);
  const list = async (query) => (await owner.get('/api/bills').query(query)).body;
  assert.equal((await list({})).total, 2);
  assert.deepEqual((await list({ status: 'pending' })).bills.map((b) => b.id), [bill.id]);
  assert.deepEqual((await list({ q: bill.bill_no.toLowerCase() })).bills.map((b) => b.id), [bill.id]);
  await owner.get('/api/bills?status=nonsense').expect(400);
});
