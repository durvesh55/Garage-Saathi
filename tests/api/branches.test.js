import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { GSTIN, issue, newCustomer, newDraft, newGarage, newItem, newStaff, startApp } from './helpers.js';

const { app, db } = await startApp();
after(() => db.destroy());

async function addBranch(owner, fields = {}) {
  const res = await owner.post('/api/branches')
    .send({ name: 'Second shop', bill_prefix: 'G2', ...fields }).expect(201);
  return res.body.branches.at(-1);
}
const switchTo = (agent, branch_id) => agent.post('/api/branches/switch').send({ branch_id });

test('a new branch copies settings and prices but not stock', async () => {
  const owner = await newGarage(app);
  await newItem(owner, { track_stock: true, stock_qty: 5000 });
  const branch = await addBranch(owner);
  await switchTo(owner, branch.id).expect(200);

  const { settings } = (await owner.get('/api/settings').expect(200)).body;
  assert.equal(settings.name, 'Second shop');
  assert.equal(settings.gstin, GSTIN);
  const { items } = (await owner.get('/api/items').expect(200)).body;
  assert.equal(items.length, 1);
  assert.equal(items[0].stock_qty, 0);
  assert.equal((await owner.get('/api/auth/me').expect(200)).body.user.role, 'owner');
});

test('each branch has its own records and bill numbers, with totals side by side', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const first = (await owner.get('/api/branches').expect(200)).body.branches[0];
  await issue(owner, (await newDraft(owner, await newCustomer(owner), [{ item_id: item.id, qty: 1000 }])).id);
  const branch = await addBranch(owner);

  await switchTo(owner, branch.id).expect(200);
  assert.equal((await owner.get('/api/bills').expect(200)).body.bills.length, 0);
  const [copied] = (await owner.get('/api/items').expect(200)).body.items;
  const draft = await newDraft(owner, await newCustomer(owner), [{ item_id: copied.id, qty: 2000 }]);
  await issue(owner, draft.id);
  assert.match((await owner.get(`/api/bills/${draft.id}`)).body.bill.bill_no, /^G2\/.*0001$/);

  const { branches } = (await owner.get('/api/branches').expect(200)).body;
  assert.deepEqual(branches.map((b) => b.billed_this_month), [11800, 23600]);
  assert.deepEqual(branches.map((b) => b.current), [false, true]);
  await switchTo(owner, first.id).expect(200);
  assert.equal((await owner.get('/api/bills').expect(200)).body.bills.length, 1);
});

test('branches cannot share a bill prefix', async () => {
  const owner = await newGarage(app);
  await owner.post('/api/branches').send({ name: 'Copy', bill_prefix: 'GS' }).expect(400);
  const branch = await addBranch(owner);
  await switchTo(owner, branch.id).expect(200);
  const { settings } = (await owner.get('/api/settings')).body;
  await owner.put('/api/settings').send({ ...settings, bill_prefix: 'GS' }).expect(400);
});

test('only owners of the same business can switch', async () => {
  const owner = await newGarage(app);
  const rival = await newGarage(app);
  const manager = await newStaff(app, owner, 'manager');
  const branch = await addBranch(owner);
  await switchTo(rival, branch.id).expect(404);
  await switchTo(manager, branch.id).expect(403);
  await manager.get('/api/branches').expect(403);

  // An owner who is demoted while visiting a branch goes back to their own garage.
  const partner = await newStaff(app, owner, 'owner');
  await switchTo(partner, branch.id).expect(200);
  assert.equal((await partner.get('/api/settings')).body.settings.name, 'Second shop');
  await owner.patch(`/api/users/${partner.userId}`).send({ role: 'manager' }).expect(200);
  assert.equal((await partner.get('/api/settings')).body.settings.name, 'Test Garage');
});

test('a session pointing at another business is ignored', async () => {
  const owner = await newGarage(app);
  const rival = await newGarage(app, { name: 'Rival' });
  const rivalId = (await rival.get('/api/branches')).body.branches[0].id;
  await db('sessions').update({ garage_id: rivalId });
  assert.equal((await owner.get('/api/settings')).body.settings.name, 'Test Garage');
});
