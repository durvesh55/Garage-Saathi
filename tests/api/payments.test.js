import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import request from 'supertest';
import { upiLink } from '../../shared/upi.js';
import { issue, newCustomer, newDraft, newGarage, newItem, startApp } from './helpers.js';

const { app, db } = await startApp();
after(() => db.destroy());

test('a UPI link carries the exact amount and escapes names', () => {
  const link = upiLink({ upiId: 'ravi@okaxis', name: 'Ravi & Sons', amount: 123450, note: 'Bill GS/1' });
  assert.equal(link, 'upi://pay?pa=ravi@okaxis&pn=Ravi%20%26%20Sons&am=1234.50&cu=INR&tn=Bill%20GS%2F1');
});

test('the UPI QR asks for the balance and goes away once paid', async () => {
  const owner = await newGarage(app, { upi_id: 'garage@okaxis' });
  const item = await newItem(owner);
  const draft = await newDraft(owner, await newCustomer(owner), [{ item_id: item.id, qty: 1000 }]);
  assert.equal((await owner.get(`/api/bills/${draft.id}/upi`).expect(200)).body.upi, null);

  await issue(owner, draft.id);
  await owner.post(`/api/bills/${draft.id}/payments`)
    .send({ amount: 1800, method: 'cash' }).expect(201);
  const { upi } = (await owner.get(`/api/bills/${draft.id}/upi`).expect(200)).body;
  assert.match(upi.link, /am=100\.00&/);
  assert.match(upi.qr, /^<svg/);
  await owner.get(`/api/bills/${draft.id}/pdf`).expect(200);

  const { public_token } = await db('bills').where({ id: draft.id }).first();
  const shown = await request(app).get(`/api/public/bills/${public_token}`).expect(200);
  assert.equal(shown.body.bill.balance, 10000);
  assert.equal(shown.body.upi.link, upi.link);
  assert.equal(JSON.stringify(shown.body).includes('98765'), false);

  await owner.post(`/api/bills/${draft.id}/payments`).send({ amount: 10000, method: 'upi' }).expect(201);
  const paid = await request(app).get(`/api/public/bills/${public_token}`).expect(200);
  assert.equal(paid.body.upi, null);
});

test('a bad UPI ID is refused', async () => {
  const owner = await newGarage(app);
  const { settings } = (await owner.get('/api/settings').expect(200)).body;
  const res = await owner.put('/api/settings').send({ ...settings, upi_id: 'not a upi' }).expect(400);
  assert.ok(res.body.error.fields.upi_id);
  await owner.put('/api/settings').send({ ...settings, upi_id: '' }).expect(200);
});
