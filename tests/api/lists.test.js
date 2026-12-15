import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { issue, newCustomer, newDraft, newGarage, newItem, startApp } from './helpers.js';

const { app, db } = await startApp();
after(() => db.destroy());

test('lists sort by the chosen column, across pages', async () => {
  const owner = await newGarage(app);
  for (const [name, unit_price] of [['Bolt', 300], ['Axle', 100], ['Clip', 200]]) {
    await newItem(owner, { name, unit_price });
  }
  const names = async (query) =>
    (await owner.get(`/api/items?${query}`).expect(200)).body.items.map((item) => item.name);
  assert.deepEqual(await names('sort=unit_price'), ['Axle', 'Clip', 'Bolt']);
  assert.deepEqual(await names('sort=-unit_price&limit=1&page=2'), ['Clip']);
  assert.deepEqual(await names(''), ['Axle', 'Bolt', 'Clip']);
  await owner.get('/api/items?sort=garage_id').expect(400);
  await owner.get('/api/bills?sort=-grand_total').expect(200);
  await owner.get('/api/jobs?sort=promised_date').expect(200);
});

test('customers show what they owe, and the dashboard breaks down the month', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const item = await newItem(owner);
  const draft = await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }]);
  await issue(owner, draft.id);
  await owner.post(`/api/bills/${draft.id}/payments`).send({ amount: 1800, method: 'cash' }).expect(201);
  await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }]); // drafts are not owed

  const [row] = (await owner.get('/api/customers').expect(200)).body.customers;
  assert.equal(row.owed, 10000);
  assert.ok(row.last_bill);
  const home = (await owner.get('/api/dashboard').expect(200)).body;
  assert.equal(home.billed_this_month, 11800);
  assert.equal(home.billed_last_month, 0);
  assert.deepEqual(home.payment_methods, [{ method: 'cash', amount: 1800 }]);
  assert.deepEqual(home.top_parts, [{ name: 'Oil filter', amount: 10000 }]);
});
