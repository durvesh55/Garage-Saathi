import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { newCustomer, newGarage, startApp } from './helpers.js';

const { app, db } = await startApp();
after(() => db.destroy());
const KEY = 'entry-key-0123456789';

test('an entry sent twice is saved once, whatever it is', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const ids = { customer_id: customer.id, vehicle_id: customer.vehicles[0].id };
  const cases = [
    ['/api/customers', { name: 'Ravi', whatsapp: '98765 43211', vehicles: [{ reg_no: 'MH14XY0001' }] }, 'customer'],
    [`/api/customers/${customer.id}/vehicles`, { reg_no: 'MH14XY0002' }, 'vehicle'],
    ['/api/jobs', { ...ids, complaint: 'Noise' }, 'job'],
    ['/api/bills', { ...ids, lines: [] }, 'bill'],
  ];
  for (const [path, body, name] of cases) {
    const send = () => owner.post(path).set('x-entry-key', `${KEY}-${name}`).send(body).expect(201);
    const [first, second] = await Promise.all([send(), send()]);
    assert.equal(first.body[name].id, second.body[name].id, name);
    assert.deepEqual([first.body.repeated, second.body.repeated].sort(), [false, true], name);
  }
  assert.equal((await owner.get('/api/jobs')).body.total, 1);
  assert.equal((await owner.get('/api/bills')).body.total, 1);
});

test('a refused entry can be corrected and sent again with the same key', async () => {
  const owner = await newGarage(app);
  const { vehicles: [{ reg_no }] } = await newCustomer(owner);
  const send = (regNo) => owner.post('/api/customers').set('x-entry-key', KEY)
    .send({ name: 'Ravi', whatsapp: '98765 43211', vehicles: [{ reg_no: regNo }] });
  await send(reg_no).expect(409);
  await send('MH14XY0003').expect(201);
});

test('a key belongs to one garage, and an entry from another branch or person is refused', async () => {
  const [one, two] = [await newGarage(app), await newGarage(app)];
  const add = (agent, scope) => {
    const req = agent.post('/api/customers').set('x-entry-key', KEY);
    if (scope) req.set('x-entry-scope', scope);
    return req.send({ name: 'Ravi', whatsapp: '98765 43211' });
  };
  const first = await add(one).expect(201);
  const second = await add(two).expect(201);
  assert.notEqual(first.body.customer.id, second.body.customer.id);
  const { user } = (await one.get('/api/auth/me')).body;
  const { branch_id } = (await one.get('/api/settings')).body;
  await add(one, `${user.id}:${branch_id}`).expect(201);
  assert.equal((await add(two, `${user.id}:${branch_id}`).expect(409)).body.error.code, 'wrong_scope');
  await two.post('/api/customers').set('x-entry-key', 'short').send({ name: 'R', whatsapp: '98765 43211' }).expect(400);
});
