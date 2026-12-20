import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { issue, newCustomer, newDraft, newGarage, newItem, newStaff, PASSWORD, startApp } from './helpers.js';

let app, db, owner;
before(async () => {
  ({ app, db } = await startApp());
  owner = await newGarage(app);
});
after(() => db.destroy());

test('every data endpoint needs a sign-in', async () => {
  for (const path of ['users', 'settings', 'items', 'customers', 'bills', 'dashboard', 'reports/pending']) {
    await request(app).get(`/api/${path}`).expect(401);
  }
});

test('stores hashed passwords and session tokens', async () => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ garage_name: 'G', name: 'N', email: 'Hash@Example.com', password: PASSWORD })
    .expect(201);
  assert.equal(res.body.user.email, 'hash@example.com');
  assert.equal(res.body.user.password_hash, undefined);
  const cookie = res.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const user = await db('users').where({ email: 'hash@example.com' }).first();
  assert.match(user.password_hash, /^\$2/);
  const token = /gs_session=([^;]+)/.exec(cookie)[1];
  assert.equal(await db('sessions').where({ token_hash: token }).first(), undefined);
});

test('rejects bad logins, duplicate emails and weak passwords', async () => {
  const login = (body) => request(app).post('/api/auth/login').send(body);
  await login({ email: 'hash@example.com', password: 'wrong-password' }).expect(401);
  await login({ email: 'nobody@example.com', password: PASSWORD }).expect(401);
  const register = (body) =>
    request(app).post('/api/auth/register').send({ garage_name: 'G', name: 'N', ...body });
  await register({ email: 'hash@example.com', password: PASSWORD }).expect(409);
  const weak = await register({ email: 'bad', password: 'short' }).expect(400);
  assert.deepEqual(Object.keys(weak.body.error.fields).sort(), ['email', 'password']);
});

test('logout and deactivation end access at once', async () => {
  const staff = await newStaff(app, owner, 'manager');
  await staff.post('/api/auth/logout').expect(204);
  await staff.get('/api/items').expect(401);

  const other = await newStaff(app, owner, 'manager');
  await owner.patch(`/api/users/${other.userId}`).send({ active: false }).expect(200);
  await other.get('/api/items').expect(401);
  await request(app).post('/api/auth/login').send({ email: other.email, password: PASSWORD }).expect(401);
});

test('an owner cannot lock themselves out', async () => {
  const { id } = (await owner.get('/api/auth/me')).body.user;
  await owner.patch(`/api/users/${id}`).send({ active: false }).expect(409);
  await owner.patch(`/api/users/${id}`).send({ role: 'manager' }).expect(409);
});

test('limits repeated failed logins', async () => {
  const limited = await startApp({ loginAttemptsPer15Min: 2 });
  const attempt = () =>
    request(limited.app).post('/api/auth/login').send({ email: 'a@example.com', password: 'nope-nope' });
  await attempt().expect(401);
  await attempt().expect(401);
  await attempt().expect(429);
  await limited.db.destroy();
});

test('signup can be closed', async () => {
  const closed = await startApp({ allowSignup: false });
  await request(closed.app).post('/api/auth/register').send({}).expect(403);
  await closed.db.destroy();
});

test('technicians can draft but not issue, take money or see reports', async () => {
  const tech = await newStaff(app, owner, 'technician');
  const item = await newItem(owner);
  const customer = await newCustomer(tech);
  const bill = await newDraft(tech, customer, [{ item_id: item.id, qty: 1000 }]);

  await tech.post(`/api/bills/${bill.id}/issue`).expect(403);
  await tech.post(`/api/bills/${bill.id}/payments`).send({ amount: 1, method: 'cash' }).expect(403);
  await tech.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'x' }).expect(403);
  await tech.post('/api/items').send({}).expect(403);
  await tech.patch(`/api/items/${item.id}`).send({ unit_price: 1 }).expect(403);
  await tech.post(`/api/items/${item.id}/stock`).send({ change: 1 }).expect(403);
  await tech.delete(`/api/customers/${customer.id}`).expect(403);
  await tech.get('/api/dashboard').expect(403);
  await tech.get('/api/dashboard/counts').expect(403);
  await tech.get('/api/reports/pending').expect(403);
  await tech.get('/api/users').expect(403);
});

test('managers run billing but not settings or staff', async () => {
  const manager = await newStaff(app, owner, 'manager');
  const item = await newItem(manager);
  const bill = await newDraft(manager, await newCustomer(manager), [{ item_id: item.id, qty: 1000 }]);
  await issue(manager, bill.id);
  await manager.get('/api/dashboard').expect(200);
  const { body: counts } = await manager.get('/api/dashboard/counts').expect(200);
  assert.deepEqual(Object.keys(counts).sort(), ['jobs', 'reminders']); // counts only, no money
  await manager.put('/api/settings').send({}).expect(403);
  await manager.get('/api/users').expect(403);
});

test('one garage cannot see or use another garage’s records', async () => {
  const item = await newItem(owner);
  const customer = await newCustomer(owner);
  const bill = await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }]);
  const vehicle = customer.vehicles[0].id;
  const rival = await newGarage(app);

  await rival.get(`/api/items/${item.id}`).expect(404);
  await rival.patch(`/api/items/${item.id}`).send({ name: 'x' }).expect(404);
  await rival.get(`/api/customers/${customer.id}`).expect(404);
  await rival.delete(`/api/customers/${customer.id}`).expect(404);
  await rival.patch(`/api/vehicles/${vehicle}`).send({ make: 'x' }).expect(404);
  await rival.get(`/api/vehicles/${vehicle}/history`).expect(404);
  await rival.get(`/api/bills/${bill.id}`).expect(404);
  await rival.post(`/api/bills/${bill.id}/issue`).expect(404);
  await rival.get(`/api/bills/${bill.id}/audit`).expect(404);
  assert.equal((await rival.get('/api/bills')).body.total, 0);

  const own = await newCustomer(rival);
  const line = { item_id: item.id, qty: 1000 };
  await rival.post('/api/bills').send({ customer_id: customer.id, lines: [] }).expect(400);
  await rival.post('/api/bills').send({ customer_id: own.id, lines: [line] }).expect(400);
  await rival.post('/api/bills').send({ customer_id: own.id, vehicle_id: vehicle, lines: [] }).expect(400);
});

test('bad JSON and unknown endpoints give clear errors', async () => {
  const bad = await owner.post('/api/items').type('json').send('{oops').expect(400);
  assert.equal(bad.body.error.code, 'invalid_json');
  await owner.get('/api/nothing').expect(404);
});
