import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createOffline } from '../../web/src/lib/offline.js';
import { newCustomer, newGarage, newItem, PASSWORD, startApp } from './helpers.js';

// The phone's offline layer, talking to the real server over a connection the tests can cut.

let app, db, server, base;
before(async () => {
  ({ app, db } = await startApp());
  server = app.listen(0);
  await new Promise((resolve) => { server.once('listening', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); server.closeAllConnections(); return db.destroy(); });

function memoryStore() {
  const rows = new Map();
  const at = (table, key) => `${table}/${key}`;
  const under = (table, prefix) => [...rows.keys()].filter((k) => k.startsWith(at(table, prefix))).sort();
  return {
    rows,
    read: async (table, key) => structuredClone(rows.get(at(table, key))),
    list: async (table, prefix) => under(table, prefix).map((k) => structuredClone(rows.get(k))),
    write: async (changes) => {
      for (const [table, key, value] of changes) {
        if (value === undefined) rows.delete(at(table, key));
        else rows.set(at(table, key), structuredClone(value));
      }
    },
    clear: async (table, prefix) => under(table, prefix).forEach((k) => rows.delete(k)),
  };
}

/** A phone. net.mode: "up", "down", "lose-reply" (the server gets it, the answer is lost) or "hang". */
function newPhone(store = memoryStore(), cookies = { value: '' }) {
  const net = { mode: 'up', sent: [] };
  const send = async (method, path, body, { headers = {}, signal } = {}) => {
    if (net.mode === 'down') throw new TypeError('Failed to fetch');
    if (net.mode === 'hang') {
      return new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
    }
    net.sent.push(`${method} ${path}`);
    const res = await fetch(base + path, {
      method, signal, headers: { ...headers, cookie: cookies.value, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    const cookie = res.headers.getSetCookie()[0];
    if (cookie) cookies.value = cookie.split(';')[0];
    const data = res.status === 204 ? null : await res.json();
    if (net.mode === 'lose-reply') { net.mode = 'down'; throw new TypeError('Failed to fetch'); }
    return { ok: res.ok, status: res.status, data };
  };
  const offline = createOffline({ store, send, patience: 60, uploadLimit: 2000 });
  return { offline, net, store, cookies };
}

async function signedInPhone(agent, email) {
  const phone = newPhone();
  email ??= (await agent.get('/api/auth/me')).body.user.email;
  await phone.offline.post('/auth/login', { email, password: PASSWORD });
  await phone.offline.signedIn();
  await phone.offline.loadSession();
  await until(() => phone.store.rows.size && [...phone.store.rows.keys()].some((k) => k.endsWith('/jobs/staff')));
  return phone;
}
async function until(check) {
  for (let i = 0; i < 300; i++) {
    if (await check()) return;
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  assert.fail('timed out');
}
async function reconnect({ net, offline }) {
  net.mode = 'up';
  await offline.check();
  await offline.sync();
}
const jobBody = (customer, vehicle_id, extra = {}) => ({ customer_id: customer.id, vehicle_id, complaint: 'Noise', notes: '', odometer: null, promised_date: null, assigned_to: null, lines: [], ...extra });

test('the app opens without internet and shows what it last saved', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner, { name: 'Meena' });
  const item = await newItem(owner, { name: 'Brake pad' });
  const phone = await signedInPhone(owner);
  await phone.offline.get('/dashboard');

  phone.net.mode = 'down';
  const reopened = newPhone(phone.store, phone.cookies);
  reopened.net.mode = 'down';
  assert.equal((await reopened.offline.loadSession()).user.name, 'Owner');
  assert.equal(reopened.offline.getStatus().online, false);
  const shown = await reopened.offline.get('/dashboard');
  assert.ok(reopened.offline.isSavedCopy(shown));
  // Never opened before, but in the saved lists.
  assert.equal((await reopened.offline.get('/customers', { q: 'meen', limit: 8 })).customers[0].id, customer.id);
  assert.equal((await reopened.offline.get('/customers', { q: customer.vehicles[0].reg_no.toLowerCase() })).total, 1);
  assert.equal((await reopened.offline.get(`/customers/${customer.id}`)).customer.vehicles.length, 1);
  assert.equal((await reopened.offline.get('/items', { q: 'brake' })).items[0].id, item.id);
  assert.equal((await reopened.offline.get('/jobs', { q: '', sort: '', status: 'active', page: 1, limit: 50 })).total, 0);
  assert.equal((await reopened.offline.get('/bills', { q: '', status: '', page: 1, sort: '' })).total, 0);
  await assert.rejects(reopened.offline.get('/reminders'), /not been saved on this phone/);
  await assert.rejects(reopened.offline.post('/bills/1/issue'), /No internet/);
});

test('a customer, vehicle, job card and draft bill made offline upload in order', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner);
  const phone = await signedInPhone(owner);
  const { offline, net } = phone;
  net.mode = 'down';
  const { customer } = await offline.post('/customers', { name: 'Ravi', whatsapp: '98765 43210', gstin: '', state_code: '', vehicles: [{ reg_no: 'mh 14 zz 1001', make: '', model: '' }] });
  assert.ok(customer.id < 0);
  assert.equal(customer.whatsapp, '919876543210');
  const { vehicle } = await offline.post(`/customers/${customer.id}/vehicles`, { reg_no: 'MH14ZZ1002', make: '', model: '' });
  assert.equal((await offline.get(`/customers/${customer.id}`)).customer.vehicles.length, 2);
  assert.equal((await offline.get('/customers', { q: 'ravi' })).customers[0].id, customer.id);
  const { job } = await offline.post('/jobs', jobBody(customer, vehicle.id, { lines: [{ item_id: item.id, qty: 1000 }] }));
  await offline.put(`/jobs/${job.id}`, jobBody(customer, customer.vehicles[0].id, { complaint: 'Changed' }));
  assert.equal((await offline.get(`/jobs/${job.id}`)).job.complaint, 'Changed');
  const { bill } = await offline.post('/bills', { customer_id: customer.id, vehicle_id: vehicle.id, lines: [{ item_id: item.id, qty: 1000 }] });
  await assert.rejects(offline.post(`/bills/${bill.id}/issue`), /not uploaded yet/);
  assert.equal(offline.getStatus().waiting, 4);

  let uploaded = 0;
  offline.onUploaded((n) => { uploaded += n; });
  await reconnect(phone);
  assert.equal(offline.getStatus().waiting, 0);
  assert.equal(uploaded, 4);
  const saved = (await owner.get(`/api/jobs/${await offline.realId(job.id)}`).expect(200)).body.job;
  assert.deepEqual([saved.complaint, saved.vehicle.reg_no, saved.customer.name], ['Changed', 'MH14ZZ1001', 'Ravi']);
  const draft = (await owner.get(`/api/bills/${await offline.realId(bill.id)}`).expect(200)).body.bill;
  assert.deepEqual([draft.status, draft.vehicle.reg_no, draft.grand_total], ['draft', 'MH14ZZ1002', 11800]);
  // Screens still holding the phone's number reach the real record.
  assert.equal((await offline.get(`/customers/${customer.id}`)).customer.name, 'Ravi');
});

test('a lost reply never makes a second job card, and later edits still arrive', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const phone = await signedInPhone(owner);
  phone.net.mode = 'lose-reply';
  const { job } = await phone.offline.post('/jobs', jobBody(customer, customer.vehicles[0].id));
  assert.ok(job.id < 0);
  await phone.offline.put(`/jobs/${job.id}`, jobBody(customer, customer.vehicles[0].id, { complaint: 'Edited after' }));
  await reconnect(phone);
  const { jobs, total } = (await owner.get('/api/jobs')).body;
  assert.equal(total, 1);
  assert.equal(jobs[0].complaint, 'Edited after');
});

test('a refused entry is kept with its reason, and uploads once corrected', async () => {
  const owner = await newGarage(app);
  const phone = await signedInPhone(owner);
  const { offline, net } = phone;
  net.mode = 'down';
  const { customer } = await offline.post('/customers', { name: 'Ravi', whatsapp: '9876543210', vehicles: [{ reg_no: 'MH14ZZ2001' }] });
  const { job } = await offline.post('/jobs', jobBody(customer, customer.vehicles[0].id));
  await newCustomer(owner, { vehicles: [{ reg_no: 'MH14ZZ2001' }] }); // someone else adds it first
  await reconnect(phone);
  assert.deepEqual([offline.getStatus().waiting, offline.getStatus().failed], [2, 1]);
  assert.match((await offline.listEntries())[0].error, /already saved under a customer/);
  await assert.rejects(offline.removeEntry(customer.id), /uses this one/);

  await offline.patch(`/vehicles/${customer.vehicles[0].id}`, { reg_no: 'MH14ZZ2002', make: '', model: '' });
  await until(() => offline.getStatus().waiting === 0);
  const saved = (await owner.get(`/api/jobs/${await offline.realId(job.id)}`).expect(200)).body.job;
  assert.equal(saved.vehicle.reg_no, 'MH14ZZ2002');
});

test('mistakes are caught on the phone', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const { offline, net } = await signedInPhone(owner);
  net.mode = 'down';
  const add = (fields) => offline.post('/customers', { name: 'A', whatsapp: '9876543210', ...fields });
  await assert.rejects(add({ whatsapp: '123' }), (e) => /10-digit/.test(e.fields.whatsapp));
  await assert.rejects(add({ vehicles: [{ reg_no: 'x' }] }), (e) => 'vehicles.0.reg_no' in e.fields);
  await assert.rejects(add({ vehicles: [{ reg_no: customer.vehicles[0].reg_no }] }), /already saved/);
  assert.equal(offline.getStatus().waiting, 0);
});

test('signing out offline clears the phone and ends the sign-in later', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const phone = await signedInPhone(owner);
  phone.net.mode = 'down';
  await phone.offline.post('/jobs', jobBody(customer, customer.vehicles[0].id));
  await phone.offline.signOut();
  assert.deepEqual([...phone.store.rows.keys()], ['session/current']);
  assert.ok(!JSON.stringify([...phone.store.rows.values()]).includes('Asha'));

  const again = newPhone(phone.store, phone.cookies);
  again.net.mode = 'down';
  await assert.rejects(again.offline.loadSession());
  again.net.mode = 'up';
  await assert.rejects(again.offline.loadSession(), (e) => e.status === 401);
  assert.ok(again.net.sent.includes('POST /auth/logout'));
});

test('when a sign-in ends, copies go but waiting entries stay for the same person only', async () => {
  const owner = await newGarage(app);
  const customer = await newCustomer(owner);
  const { email } = (await owner.get('/api/auth/me')).body.user;
  const phone = await signedInPhone(owner);
  phone.net.mode = 'down';
  await phone.offline.post('/jobs', jobBody(customer, customer.vehicles[0].id));
  let ended = 0;
  phone.offline.setSignedOutHandler(() => { ended += 1; });
  phone.cookies.value = '';
  await reconnect(phone);
  await until(() => ended === 1);
  assert.ok(![...phone.store.rows.keys()].some((k) => k.startsWith('copies/')));

  const rival = await newGarage(app);
  const rivalEmail = (await rival.get('/api/auth/me')).body.user.email;
  await phone.offline.post('/auth/login', { email: rivalEmail, password: PASSWORD });
  await phone.offline.loadSession();
  await phone.offline.sync();
  assert.deepEqual([phone.offline.getStatus().waiting, (await rival.get('/api/jobs')).body.total], [0, 0]);

  await phone.offline.post('/auth/login', { email, password: PASSWORD });
  await phone.offline.loadSession();
  await phone.offline.sync();
  assert.equal((await owner.get('/api/jobs')).body.total, 1);
});

test('a tab left open in another branch cannot read or save there', async () => {
  const owner = await newGarage(app);
  const phone = await signedInPhone(owner);
  await phone.offline.get('/branches');
  await owner.post('/api/branches').send({ name: 'Second', bill_prefix: 'SB' }).expect(201);
  const { branches } = await phone.offline.get('/branches');
  const second = branches.find((b) => !b.current);
  const otherTab = newPhone(memoryStore(), phone.cookies);
  await otherTab.offline.loadSession();
  await otherTab.offline.post('/branches/switch', { branch_id: second.id });
  const before = phone.store.rows.size;
  await assert.rejects(phone.offline.get('/customers', { page: 7 }), (e) => e.code === 'wrong_scope');
  await assert.rejects(phone.offline.post('/customers', { name: 'A', whatsapp: '9876543210' }), (e) => e.code === 'wrong_scope');
  assert.equal(phone.store.rows.size, before);
  assert.equal((await phone.offline.loadSession()).settings.branch_id, second.id);
  assert.equal((await phone.offline.get('/customers')).total, 0);
});

test('a connection too weak to answer falls back to the saved copy', async () => {
  const owner = await newGarage(app);
  const phone = await signedInPhone(owner);
  await phone.offline.get('/dashboard');
  let back = 0;
  phone.offline.onReconnect(() => { back += 1; });
  phone.net.mode = 'hang';
  assert.ok(phone.offline.isSavedCopy(await phone.offline.get('/dashboard')));
  phone.net.mode = 'up';
  await phone.offline.check();
  assert.equal(back, 1);
});
