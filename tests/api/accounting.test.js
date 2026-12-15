import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { GSTIN, issue, newCustomer, newDraft, newGarage, newItem, newStaff, startApp } from './helpers.js';

const { app, db } = await startApp();
after(() => db.destroy());
const owner = await newGarage(app);
const filter = await newItem(owner, { hsn_sac: '8421' });
const oil = await newItem(owner, { name: 'Oil', gst_rate: 500, unit_price: 33333, hsn_sac: '2710' });
const business = await newCustomer(owner, { name: 'Rao & Sons <Pune>', gstin: GSTIN });
const draft = await newDraft(owner, business, [{ item_id: filter.id, qty: 1000 }, { item_id: oil.id, qty: 1500 }]);
const bill = (await issue(owner, draft.id)).bill;
await owner.post(`/api/bills/${draft.id}/payments`).send({ amount: 5000, method: 'upi' }).expect(201);
const unpaid = await newDraft(owner, await newCustomer(owner), [{ item_id: filter.id, qty: 1000 }]);
await issue(owner, unpaid.id);
const cancelled = await newDraft(owner, await newCustomer(owner), [{ item_id: filter.id, qty: 1000 }]);
await issue(owner, cancelled.id);
await owner.post(`/api/bills/${cancelled.id}/cancel`).send({ reason: 'Mistake' }).expect(200);

const rows = async (name) => (await owner.get(`/api/reports/${name}`).expect(200)).body.rows;

test('the sales register has one row per bill and tax rate, without cancelled bills', async () => {
  const sales = await rows('sales-register');
  assert.deepEqual(sales.map((r) => [r.supply_type, r.gst_rate]), [['B2B', 500], ['B2B', 1800], ['B2C', 1800]]);
  const taxable = sales.filter((r) => r.bill_id === draft.id).reduce((sum, r) => sum + r.taxable, 0);
  assert.equal(taxable, bill.taxable);
  const csv = (await owner.get('/api/reports/sales-register?format=csv').expect(200)).text;
  assert.match(csv, new RegExp(GSTIN));
});

test('HSN totals and payments add up', async () => {
  const hsn = await rows('hsn-summary');
  assert.deepEqual(hsn.map((r) => [r.hsn_sac, r.qty]), [['2710', 1500], ['8421', 2000]]);
  const payments = await rows('payments');
  assert.deepEqual(payments.map((p) => [p.method, p.amount]), [['upi', 5000]]);
});

test('every Tally voucher balances to zero and names are escaped', async () => {
  const res = await owner.get('/api/reports/tally').buffer(true).parse((r, done) => {
    let text = '';
    r.on('data', (chunk) => { text += chunk; }).on('end', () => done(null, text));
  }).expect(200).expect('content-disposition', /\.xml"?$/);
  const vouchers = res.body.match(/<VOUCHER .*?<\/VOUCHER>/g);
  assert.equal(vouchers.length, 3); // two sales and one receipt
  for (const voucher of vouchers) {
    const paise = [...voucher.matchAll(/<AMOUNT>(.*?)<\/AMOUNT>/g)].map((m) => Math.round(Number(m[1]) * 100));
    assert.ok(paise.length >= 2);
    assert.equal(paise.reduce((sum, n) => sum + n, 0), 0);
  }
  assert.match(res.body, /Rao &#38; Sons &#60;Pune&#62;/);
});

test('technicians cannot download accounts', async () => {
  const tech = await newStaff(app, owner, 'technician');
  await tech.get('/api/reports/tally').expect(403);
  await tech.get('/api/reports/sales-register').expect(403);
});
