import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { loadConfig, loadDemoConfig } from '../../server/config.js';
import { loadDemo, PASSWORD as DEMO_PASSWORD } from '../../server/db/demo.js';
import { createDb } from '../../server/db/index.js';
import { issue, newCustomer, newDraft, newGarage, newItem, newStaff, PASSWORD, startApp } from './helpers.js';

const BASE = 'https://bills.example.com';
const DAY = 86_400_000;
const daysAgo = (n) => new Date(Date.now() - n * DAY).toISOString();
const dayOf = (n) => daysAgo(n).slice(0, 10);

const apps = [];
const boot = async (overrides) => {
  const made = await startApp(overrides);
  apps.push(made);
  return made;
};
after(async () => {
  for (const { db } of apps) await db.destroy();
});

// ---- fix 1: demo mode and real data never meet

test('the Vercel demo only runs on its temporary database', () => {
  const demo = loadDemoConfig({});
  assert.equal(demo.demo, true);
  assert.equal(demo.databaseUrl, '/tmp/garage-demo.sqlite');
  assert.equal(demo.trustProxy, 1);

  const real = loadDemoConfig({ DATABASE_URL: 'postgres://user:pw@host/db' });
  assert.equal(real.demo, false);
  assert.equal(real.databaseUrl, 'postgres://user:pw@host/db');

  assert.throws(() => loadDemoConfig({ DATABASE_URL: './data/garage.sqlite', DEMO_MODE: 'true' }), /public password/);
});

test('demo accounts are never loaded into a production or PostgreSQL system', async () => {
  const db = createDb(':memory:');
  await db.migrate.latest();
  const production = { ...loadConfig({}), production: true, demo: false };
  await assert.rejects(loadDemo(db, production), /production system/);
  await assert.rejects(loadDemo(db, { ...loadConfig({}), databaseUrl: 'postgres://x/y', demo: true }), /PostgreSQL/);
  assert.equal(await db('users').count({ n: '*' }).first().then((row) => Number(row.n)), 0);
  assert.equal(await loadDemo(db, { ...loadConfig({}), demo: true }), true); // allowed in demo mode
  assert.ok(DEMO_PASSWORD.length > 8);
  await db.destroy();
});

test('an https address needs production mode, so cookies are marked Secure', () => {
  assert.throws(() => loadConfig({ PUBLIC_BASE_URL: BASE }), /NODE_ENV=production/);
  assert.doesNotThrow(() => loadConfig({ PUBLIC_BASE_URL: BASE, NODE_ENV: 'production' }));
  assert.doesNotThrow(() => loadConfig({ PUBLIC_BASE_URL: 'http://192.168.1.5:3000' }));
});

// ---- fix 2: limits, origin and report ranges

test('requests from another website are refused, but the same site and scripts are fine', async () => {
  const { app } = await boot({ publicBaseUrl: BASE });
  const login = (headers) => {
    const req = request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'nope-nope-1' });
    for (const [key, value] of Object.entries(headers)) req.set(key, value);
    return req;
  };
  assert.equal((await login({ Origin: 'https://evil.example' }).expect(403)).body.error.code, 'bad_origin');
  await login({ Origin: 'null' }).expect(403);
  await login({ 'Sec-Fetch-Site': 'cross-site' }).expect(403);
  await login({ Host: 'app.example.com', Origin: 'https://app.example.com' }).expect(401); // reached the sign-in check
  await login({ Origin: BASE }).expect(401); // the public address is trusted
  await login({}).expect(401); // no Origin: not a browser
  await request(app).get('/api/health').set('Origin', 'https://evil.example').expect(200); // reading is not changing
});

test('the customer PDF link and the other public pages share one limit', async () => {
  const { app } = await boot({ publicRequestsPer15Min: 3 });
  await request(app).get('/b/one').expect(404);
  await request(app).get('/b/two').expect(404);
  await request(app).get('/api/public/bills/three').expect(404);
  const blocked = await request(app).get('/b/four').expect(429);
  assert.equal(blocked.body.error.code, 'too_many_requests');
  await request(app).get('/api/public/estimates/five').expect(429);
  await request(app).get('/api/health').expect(200); // other endpoints are not affected
});

test('every signed-in person has their own request limit', async () => {
  const { app } = await boot({ apiRequestsPerMinute: 5 });
  const owner = await newGarage(app); // setting up the garage is one signed-in request
  const manager = await newStaff(app, owner, 'manager'); // and adding staff is another
  for (let i = 0; i < 3; i++) await owner.get('/api/items').expect(200); // the fifth is still allowed
  await owner.get('/api/items').expect(429);
  await manager.get('/api/items').expect(200); // someone else is not slowed down
});

test('reports, exports and PDFs have a tighter limit', async () => {
  const { app } = await boot({ heavyRequestsPerMinute: 3 });
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const customer = await newCustomer(owner);
  const bill = (await issue(owner, (await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }])).id)).bill;
  await owner.get('/api/reports/daily-revenue').expect(200);
  await owner.get('/api/reports/tally').expect(200);
  await owner.get(`/api/bills/${bill.id}/pdf`).expect(200);
  await owner.get('/api/reports/payments').expect(429);
  await owner.get(`/api/bills/${bill.id}/pdf`).expect(429);
  await owner.get('/api/bills').expect(200); // ordinary pages are not counted
});

test('a report cannot ask for more than about a year', async () => {
  const { app } = await boot();
  const owner = await newGarage(app);
  const bad = await owner.get(`/api/reports/sales-register?from=${dayOf(2000)}`).expect(400);
  assert.match(bad.body.error.message, /400 days/);
  await owner.get(`/api/reports/sales-register?from=${dayOf(399)}`).expect(200);
  await owner.get(`/api/reports/tally?from=${dayOf(5000)}`).expect(400);
  await owner.get('/api/reports/pending').expect(200); // starts long ago by itself
});

// ---- fix 3: sign-in protection

test('a few wrong passwords lock the account for a while, and it is recorded', async () => {
  const { app, db } = await boot({ accountLockAfter: 3, accountLockMinutes: 15 });
  const owner = await newGarage(app);
  const { email } = (await owner.get('/api/auth/me')).body.user;
  const login = (password) => request(app).post('/api/auth/login').send({ email, password });
  await login('wrong-password-1').expect(401);
  await login('wrong-password-2').expect(401);
  await login(PASSWORD).expect(200); // a right password in between starts the count again
  await login('wrong-password-3').expect(401);
  await login('wrong-password-4').expect(401);
  await login('wrong-password-5').expect(401); // the third in a row locks it
  const locked = await login(PASSWORD).expect(429); // even the right password waits
  assert.equal(locked.body.error.code, 'account_locked');

  await db('users').where({ email }).update({ locked_until: daysAgo(0.01) }); // the wait is over
  await login(PASSWORD).expect(200);
  const row = await db('users').where({ email }).first('failed_logins', 'locked_until');
  assert.deepEqual([row.failed_logins, row.locked_until], [0, null]);

  const events = (await owner.get('/api/users/sign-ins').expect(200)).body.sign_ins.map((e) => e.event);
  assert.ok(events.includes('locked') && events.includes('login_failed') && events.includes('login_ok'));
});

test('only the owner sees sign-ins, and only their own garage’s', async () => {
  const { app } = await boot();
  const owner = await newGarage(app);
  const manager = await newStaff(app, owner, 'manager');
  await manager.get('/api/users/sign-ins').expect(403);
  const rival = await newGarage(app);
  await request(app).post('/api/auth/login').send({ email: manager.email, password: 'wrong-password-1' }).expect(401);
  const mine = (await owner.get('/api/users/sign-ins').expect(200)).body.sign_ins;
  assert.ok(mine.some((e) => e.email === manager.email && e.event === 'login_failed'));
  assert.equal(JSON.stringify((await rival.get('/api/users/sign-ins')).body).includes(manager.email), false);
  assert.equal(JSON.stringify(mine).includes('password'), false);
});

test('signing up many garages from one place is slowed down', async () => {
  const { app } = await boot({ signupsPerHour: 2 });
  const signUp = (n) => request(app).post('/api/auth/register')
    .send({ garage_name: 'G', name: 'N', email: `bulk${n}@example.com`, password: PASSWORD });
  await signUp(1).expect(201);
  await signUp(2).expect(201);
  await signUp(3).expect(429);
});

test('easy passwords are refused when choosing one', async () => {
  const { app } = await boot();
  const tryPassword = (password) => request(app).post('/api/auth/register')
    .send({ garage_name: 'G', name: 'N', email: `p${Math.random()}@example.com`, password });
  for (const weak of ['short-9ch', 'password123', 'Password1234', 'aaaaaaaaaaaa', 'abababababab', '1234567890']) {
    const res = await tryPassword(weak).expect(400);
    assert.ok(res.body.error.fields.password, weak);
  }
  await tryPassword('tractor-spanner-42').expect(201);
});

// ---- fix 4: customer links and cross-garage access

async function sentBill(app, owner, { send = true } = {}) {
  const item = await newItem(owner);
  const draft = await newDraft(owner, await newCustomer(owner), [{ item_id: item.id, qty: 1000 }]);
  const bill = (await issue(owner, draft.id)).bill;
  if (!send) return { bill };
  const res = await owner.post(`/api/bills/${bill.id}/whatsapp`).expect(200);
  const token = new URL(res.body.url).searchParams.get('text').match(/#\/bill\/([\w-]+)/)[1];
  return { bill, token };
}

test('customer links last as long as the garage allows, and sending again renews them', async () => {
  const { app, db } = await boot({ publicBaseUrl: BASE, publicLinkDays: 30 });
  const owner = await newGarage(app);
  const { bill, token } = await sentBill(app, owner);
  await request(app).get(`/api/public/bills/${token}`).expect(200);
  await request(app).get(`/b/${token}`).expect(200);

  await db('bills').where({ id: bill.id }).update({ public_token_at: daysAgo(40) });
  assert.equal((await request(app).get(`/api/public/bills/${token}`).expect(410)).body.error.code, 'link_expired');
  await request(app).get(`/b/${token}`).expect(410);

  const again = await owner.post(`/api/bills/${bill.id}/whatsapp`).expect(200);
  const fresh = new URL(again.body.url).searchParams.get('text').match(/#\/bill\/([\w-]+)/)[1];
  assert.notEqual(fresh, token);
  await request(app).get(`/api/public/bills/${fresh}`).expect(200);
  await request(app).get(`/api/public/bills/${token}`).expect(404); // the old one is gone for good

  // sending a link that is still fresh keeps the same one
  const same = await owner.post(`/api/bills/${bill.id}/whatsapp`).expect(200);
  assert.ok(decodeURIComponent(same.body.url).includes(fresh));
});

test('estimate links expire the same way, and an expired one cannot be answered', async () => {
  const { app, db } = await boot({ publicBaseUrl: BASE, publicLinkDays: 30 });
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const customer = await newCustomer(owner);
  const job = (await owner.post('/api/jobs').send({
    customer_id: customer.id, vehicle_id: customer.vehicles[0].id, complaint: 'Noise',
    lines: [{ item_id: item.id, qty: 1000 }],
  }).expect(201)).body.job;
  const sent = await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(200);
  const token = new URL(sent.body.url).searchParams.get('text').match(/#\/estimate\/([\w-]+)/)[1];
  await request(app).get(`/api/public/estimates/${token}`).expect(200);

  await db('jobs').where({ id: job.id }).update({ public_token_at: daysAgo(31) });
  await request(app).get(`/api/public/estimates/${token}`).expect(410);
  await request(app).post(`/api/public/estimates/${token}`).send({ decision: 'approved', version: 1 }).expect(410);

  const again = await owner.post(`/api/jobs/${job.id}/whatsapp`).send({ kind: 'estimate' }).expect(200);
  const fresh = new URL(again.body.url).searchParams.get('text').match(/#\/estimate\/([\w-]+)/)[1];
  assert.notEqual(fresh, token);
  await request(app).get(`/api/public/estimates/${fresh}`).expect(200);
});

test('links never expire unless the garage turns that on', async () => {
  const { app, db } = await boot({ publicBaseUrl: BASE });
  const owner = await newGarage(app);
  const { bill, token } = await sentBill(app, owner);
  await db('bills').where({ id: bill.id }).update({ public_token_at: daysAgo(900) });
  await request(app).get(`/api/public/bills/${token}`).expect(200);
});

test('no route lets one garage read or change another garage’s records', async () => {
  const { app, db } = await boot({ publicBaseUrl: BASE });
  const owner = await newGarage(app);
  const staff = await newStaff(app, owner, 'technician');
  const item = await newItem(owner, { track_stock: true, stock_qty: 5000 });
  const customer = await newCustomer(owner);
  const vehicle = customer.vehicles[0].id;
  const lines = [{ item_id: item.id, qty: 1000 }];
  const draft = await newDraft(owner, customer, lines);
  const { bill } = await sentBill(app, owner);
  const job = (await owner.post('/api/jobs').send({
    customer_id: customer.id, vehicle_id: vehicle, complaint: 'Noise', lines,
  }).expect(201)).body.job;
  const ownerGarage = (await owner.get('/api/settings')).body.branch_id;

  const rival = await newGarage(app);
  const attacks = [
    ['get', `/api/items/${item.id}`], ['patch', `/api/items/${item.id}`, { name: 'x' }],
    ['post', `/api/items/${item.id}/stock`, { change: 5000 }],
    ['get', `/api/customers/${customer.id}`], ['patch', `/api/customers/${customer.id}`, { name: 'x' }],
    ['delete', `/api/customers/${customer.id}`], ['post', `/api/customers/${customer.id}/vehicles`, { reg_no: 'MH12ZZ0001' }],
    ['patch', `/api/vehicles/${vehicle}`, { make: 'x' }], ['delete', `/api/vehicles/${vehicle}`],
    ['get', `/api/vehicles/${vehicle}/history`],
    ['get', `/api/bills/${draft.id}`], ['put', `/api/bills/${draft.id}`, { customer_id: customer.id, lines }],
    ['delete', `/api/bills/${draft.id}`], ['post', `/api/bills/${draft.id}/issue`],
    ['post', `/api/bills/${bill.id}/payments`, { amount: 100, method: 'cash' }],
    ['post', `/api/bills/${bill.id}/cancel`, { reason: 'x' }],
    ['patch', `/api/bills/${bill.id}/next-service`, { next_service_date: dayOf(-30) }],
    ['get', `/api/bills/${bill.id}/pdf`], ['get', `/api/bills/${bill.id}/upi`],
    ['post', `/api/bills/${bill.id}/whatsapp`], ['get', `/api/bills/${bill.id}/audit`],
    ['get', `/api/jobs/${job.id}`], ['put', `/api/jobs/${job.id}`, { customer_id: customer.id, vehicle_id: vehicle, complaint: 'x', lines }],
    ['post', `/api/jobs/${job.id}/status`, { status: 'in_progress' }],
    ['post', `/api/jobs/${job.id}/decision`, { decision: 'approved' }],
    ['post', `/api/jobs/${job.id}/bill`], ['post', `/api/jobs/${job.id}/whatsapp`, { kind: 'estimate' }],
    ['patch', `/api/users/${staff.userId}`, { role: 'owner' }],
    ['post', '/api/reminders/send', { kind: 'unpaid', bill_id: bill.id }],
    ['post', '/api/branches/switch', { branch_id: ownerGarage }],
  ];
  for (const [method, path, body] of attacks) {
    const res = await rival[method](path).send(body);
    assert.ok([400, 403, 404].includes(res.status), `${method.toUpperCase()} ${path} gave ${res.status}`);
    assert.equal(JSON.stringify(res.body).includes('Asha'), false, `${path} leaked a customer name`);
  }

  // nothing of the owner's changed
  const after = (await owner.get(`/api/bills/${bill.id}`).expect(200)).body.bill;
  assert.equal(after.status, 'pending');
  assert.equal(after.payments.length, 0);
  assert.equal(after.next_service_date, null);
  assert.equal((await owner.get(`/api/customers/${customer.id}`).expect(200)).body.customer.name, 'Asha');
  assert.equal((await owner.get(`/api/items/${item.id}`).expect(200)).body.item.stock_qty, 5000);
  assert.equal((await owner.get(`/api/jobs/${job.id}`).expect(200)).body.job.status, 'open');
  assert.equal((await db('users').where({ id: staff.userId }).first('role')).role, 'technician');
  assert.equal((await owner.get(`/api/bills/${draft.id}`).expect(200)).body.bill.status, 'draft');
  // and the rival's lists are empty
  for (const list of ['bills', 'customers', 'jobs']) {
    assert.equal((await rival.get(`/api/${list}`).expect(200)).body.total, 0, list);
  }
});
