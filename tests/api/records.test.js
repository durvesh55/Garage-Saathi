import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { issue, newCustomer, newDraft, newGarage, newItem, startApp } from './helpers.js';

let app, db, owner;
before(async () => {
  ({ app, db } = await startApp());
  owner = await newGarage(app);
});
after(() => db.destroy());

test('settings take the state from the GSTIN and reject mismatches', async () => {
  const { settings, gst_rates } = (await owner.get('/api/settings')).body;
  assert.equal(settings.state_code, '27');
  assert.deepEqual(gst_rates, [0, 500, 1200, 1800, 2800]);
  await owner.put('/api/settings').send({ ...settings, state_code: '29' }).expect(400);
  await owner.put('/api/settings').send({ ...settings, gstin: '27AAPFU0939F1ZX' }).expect(400);
  await owner.put('/api/settings').send({ ...settings, default_gst_rate: 1700 }).expect(400);
  await owner.put('/api/settings').send({ ...settings, bill_prefix: 'TOOLONG' }).expect(400);
});

test('price book search, edit and deactivate', async () => {
  const pad = await newItem(owner, { name: 'Brake Pad 100%', category: 'Brakes' });
  await newItem(owner, { name: 'Brake shoe' });
  const search = async (q) => (await owner.get('/api/items').query(q)).body.items.map((i) => i.name);

  assert.deepEqual(await search({ q: 'brake' }), ['Brake Pad 100%', 'Brake shoe']);
  assert.deepEqual(await search({ q: '%' }), ['Brake Pad 100%']);
  await owner.patch(`/api/items/${pad.id}`).send({ active: false }).expect(200);
  assert.deepEqual(await search({ q: 'pad' }), []);
  assert.deepEqual(await search({ q: 'pad', include_inactive: true }), ['Brake Pad 100%']);
});

test('price book rejects bad values', async () => {
  const post = (fields) =>
    owner.post('/api/items').send({ type: 'part', name: 'X', unit_price: 100, gst_rate: 1800, ...fields });
  for (const fields of [
    { gst_rate: 1500 }, { unit_price: -1 }, { unit_price: 10.5 }, { name: ' ' }, { hsn_sac: 'abc' },
    { type: 'labour', track_stock: true }, { stock_qty: 1000 }, { surprise: 1 },
  ]) await post(fields).expect(400);
});

test('stock changes only through adjustments, and low stock is flagged', async () => {
  const item = await newItem(owner, { name: 'Coolant', track_stock: true, stock_qty: 5000 });
  const lowIds = async () => (await owner.get('/api/items/low-stock')).body.items.map((i) => i.id);

  assert.ok(!(await lowIds()).includes(item.id)); // exactly at the threshold of 5
  await owner.patch(`/api/items/${item.id}`).send({ stock_qty: 1 }).expect(400);
  const res = await owner.post(`/api/items/${item.id}/stock`).send({ change: -1, note: 'spill' }).expect(200);
  assert.equal(res.body.item.stock_qty, 4999);
  assert.ok((await lowIds()).includes(item.id));
  await owner.patch(`/api/items/${item.id}`).send({ low_stock_threshold: 0 }).expect(200);
  assert.ok(!(await lowIds()).includes(item.id));
});

test('customers are normalised and found by name, phone or vehicle', async () => {
  const customer = await newCustomer(owner, {
    name: 'Ravi Kumar', whatsapp: '+91 91234-56789', vehicles: [{ reg_no: 'ka 01-mj 7777' }],
  });
  assert.equal(customer.whatsapp, '919123456789');
  assert.equal(customer.vehicles[0].reg_no, 'KA01MJ7777');
  for (const q of ['ravi', '91234 56789', 'ka-01 mj']) {
    const { customers } = (await owner.get('/api/customers').query({ q })).body;
    assert.deepEqual(customers.map((c) => c.id), [customer.id], q);
  }
  await owner.post('/api/customers').send({ name: 'X', whatsapp: '12345' }).expect(400);
  const clash = await owner.post(`/api/customers/${customer.id}/vehicles`).send({ reg_no: 'KA01MJ7777' });
  assert.equal(clash.status, 409);
});

test('deleting a customer is soft and keeps their bills', async () => {
  const customer = await newCustomer(owner);
  const item = await newItem(owner);
  const bill = await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }]);
  await issue(owner, bill.id);
  await owner.delete(`/api/customers/${customer.id}`).expect(204);

  await owner.get(`/api/customers/${customer.id}`).expect(404);
  assert.equal((await owner.get(`/api/bills/${bill.id}`)).body.bill.customer.name, 'Asha');
  assert.ok((await db('customers').where({ id: customer.id }).first()).deleted_at);
  // The registration number is free again for the vehicle's next owner.
  await newCustomer(owner, { vehicles: [{ reg_no: customer.vehicles[0].reg_no }] });
});

test('vehicle history lists issued bills, not drafts', async () => {
  const customer = await newCustomer(owner);
  const item = await newItem(owner, { name: 'Clutch plate' });
  const lines = [{ item_id: item.id, qty: 1000 }];
  const issued = await newDraft(owner, customer, lines);
  await issue(owner, issued.id);
  await newDraft(owner, customer, lines);

  const { history } = (await owner.get(`/api/vehicles/${customer.vehicles[0].id}/history`)).body;
  assert.deepEqual(history.map((b) => b.id), [issued.id]);
  assert.equal(history[0].lines[0].name, 'Clutch plate');
});
