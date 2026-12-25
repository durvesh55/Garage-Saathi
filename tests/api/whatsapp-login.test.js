import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { loadConfig } from '../../server/config.js';
import { createOtpClient } from '../../server/whatsapp/otpClient.js';
import { newGarage, newStaff, PASSWORD, startApp } from './helpers.js';

const LOCK_AFTER = 3;

/** Stands in for the OpenWA-OTP server: remembers the last code sent to each number. */
function fakeOtp() {
  const codes = new Map();
  let next = 100000;
  return {
    sent: [],
    codes,
    async send(phone) {
      const code = String(++next);
      codes.set(phone, code);
      this.sent.push(phone);
    },
    async check(phone, code) {
      if (codes.get(phone) !== code) return false;
      codes.delete(phone);
      return true;
    },
  };
}

let app, db, otp, owner, email, phone;
let counter = 0;
before(async () => {
  otp = fakeOtp();
  ({ app, db } = await startApp({ otp, accountLockAfter: LOCK_AFTER }));
});
after(() => db.destroy());
beforeEach(async () => {
  otp.sent.length = 0;
  owner = await newGarage(app);
  email = (await owner.get('/api/auth/me')).body.user.email;
  phone = `98${String(++counter).padStart(8, '0')}`;
});

const full = (number) => `91${number}`;

/** Links `number` to the account `agent` is signed in to. */
async function link(agent, number = phone) {
  await agent.post('/api/auth/phone/send').send({ phone: number, password: PASSWORD }).expect(204);
  const code = otp.codes.get(full(number));
  const res = await agent.post('/api/auth/phone').send({ phone: number, code, password: PASSWORD }).expect(200);
  return res.body.user;
}

/** Sign-in codes go out after the reply, so wait for them. */
async function askForCode(number = phone) {
  const count = otp.sent.length;
  await request(app).post('/api/auth/code/send').send({ phone: number }).expect(202);
  for (let i = 0; i < 50 && otp.sent.length === count; i++) await sleep(10);
  return otp.codes.get(full(number));
}

const codeLogin = (code, number = phone) =>
  request(app).post('/api/auth/code/login').send({ phone: number, code });

test('the sign-in page is told WhatsApp codes are on', async () => {
  const res = await request(app).get('/api/health').expect(200);
  assert.equal(res.body.whatsapp_login, true);
});

test('a number is linked only with the code sent to it and the password', async () => {
  const send = (body) => owner.post('/api/auth/phone/send').send({ password: PASSWORD, ...body });
  await send({ phone: '12345' }).expect(400);
  await send({ phone, password: 'not-my-password' }).expect(400);
  assert.deepEqual(otp.sent, []);
  await send({ phone }).expect(204);
  assert.deepEqual(otp.sent, [full(phone)]);
  const confirm = (body) => owner.post('/api/auth/phone').send({ phone, password: PASSWORD, ...body });
  await confirm({ code: '000000' }).expect(400);
  const code = otp.codes.get(full(phone));
  await confirm({ code, password: 'not-my-password' }).expect(400);
  assert.equal((await owner.get('/api/auth/me')).body.user.phone, null);

  const res = await confirm({ phone: `+91 ${phone}`, code }).expect(200);
  assert.equal(res.body.user.phone, full(phone));
  assert.equal((await owner.get('/api/auth/me')).body.user.phone, full(phone));
  const events = (await owner.get('/api/users/sign-ins')).body.sign_ins.map((e) => e.event);
  assert.ok(events.includes('phone_linked'));
});

test('a number linked to someone else is only refused once the code proves it is theirs', async () => {
  await link(owner);
  const other = await newGarage(app);
  await other.post('/api/auth/phone/send').send({ phone, password: PASSWORD }).expect(204);
  const code = otp.codes.get(full(phone));
  await other.post('/api/auth/phone').send({ phone, code, password: 'wrong-password' }).expect(400);
  await other.post('/api/auth/phone').send({ phone, code: '000000', password: PASSWORD }).expect(400);
  await other.post('/api/auth/phone').send({ phone, code, password: PASSWORD }).expect(409);
});

test('a new password from a reset link or the owner removes the linked number', async () => {
  const staff = await newStaff(app, owner, 'technician');
  await link(staff);
  await owner.patch(`/api/users/${staff.userId}`).send({ password: 'owner-set-password' }).expect(200);
  const users = (await owner.get('/api/users')).body.users;
  assert.equal(users.find((u) => u.id === staff.userId).phone, null);
});

test('the code signs in once, and only to that account', async () => {
  await link(owner);
  const code = await askForCode();
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/code/login').send({ phone, code }).expect(200);
  assert.equal(res.body.user.email, email);
  await agent.get('/api/items').expect(200);
  await codeLogin(code).expect(401);
});

test('unknown numbers get the same reply and no code', async () => {
  const unknown = await request(app).post('/api/auth/code/send').send({ phone }).expect(202);
  await sleep(50);
  assert.deepEqual(otp.sent, []);
  await link(owner);
  otp.sent.length = 0;
  const known = await request(app).post('/api/auth/code/send').send({ phone }).expect(202);
  assert.deepEqual(unknown.body, known.body);
});

test('wrong codes lock the account, like wrong passwords', async () => {
  await link(owner);
  const code = await askForCode();
  const wrong = await codeLogin('999999').expect(401);
  for (let i = 1; i < LOCK_AFTER; i++) await codeLogin('999999').expect(401);
  // A locked account gets the same reply as a wrong code, so the reply does not show it exists.
  const locked = await codeLogin(code).expect(401);
  assert.deepEqual(locked.body, wrong.body);
  await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(429);
});

test('a code resets the password and signs out everywhere', async () => {
  await link(owner);
  const code = await askForCode();
  const reset = (password) => request(app).post('/api/auth/code/reset').send({ phone, code, password });
  await reset('short').expect(400);
  await reset('brand-new-password').expect(204);
  await owner.get('/api/items').expect(401);
  await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(401);
  await request(app).post('/api/auth/login').send({ email, password: 'brand-new-password' }).expect(200);
  await reset('another-password').expect(401);
});

test('a deactivated person gets no code and cannot sign in with one', async () => {
  const staff = await newStaff(app, owner, 'technician');
  await link(staff);
  const code = await askForCode();
  await owner.patch(`/api/users/${staff.userId}`).send({ active: false }).expect(200);
  await codeLogin(code).expect(401);
  otp.sent.length = 0;
  await request(app).post('/api/auth/code/send').send({ phone }).expect(202);
  await sleep(50);
  assert.deepEqual(otp.sent, []);
});

test('a linked number can be removed', async () => {
  await link(owner);
  const res = await owner.delete('/api/auth/phone').expect(200);
  assert.equal(res.body.user.phone, null);
  await request(app).post('/api/auth/code/send').send({ phone }).expect(202);
  await sleep(50);
  assert.equal(otp.sent.length, 1); // only the code that linked it
});

test('without OpenWA-OTP set up, the code routes say so', async () => {
  const plain = await startApp();
  try {
    assert.equal((await request(plain.app).get('/api/health')).body.whatsapp_login, false);
    await request(plain.app).post('/api/auth/code/send').send({ phone }).expect(503);
    const agent = await newGarage(plain.app);
    await agent.post('/api/auth/phone/send').send({ phone }).expect(503);
  } finally {
    await plain.db.destroy();
  }
});

test('OpenWA-OTP needs all three settings', () => {
  assert.equal(loadConfig({}).otp, null);
  assert.throws(() => loadConfig({ OTP_SERVICE_URL: 'https://otp.example.com' }), /OTP_APP, OTP_API_KEY/);
  assert.throws(() => loadConfig({ OTP_SERVICE_URL: 'otp', OTP_APP: 'a', OTP_API_KEY: 'k' }), /full web address/);
  assert.deepEqual(
    loadConfig({ OTP_SERVICE_URL: 'https://otp.example.com/', OTP_APP: 'garage', OTP_API_KEY: 'wa_live_x' }).otp,
    { url: 'https://otp.example.com', app: 'garage', apiKey: 'wa_live_x' },
  );
});

test('the client sends the key and reads OpenWA-OTP replies', async () => {
  const calls = [];
  const replies = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const [status, body] = replies.shift();
    return { status, json: async () => body };
  };
  const client = createOtpClient({ url: 'https://otp.example.com', app: 'garage', apiKey: 'wa_live_x' }, fetchImpl);
  const quiet = console.error;
  console.error = () => {};
  try {
    replies.push([200, { ok: true }]);
    await client.send('919800000001');
    assert.equal(calls[0].url, 'https://otp.example.com/api/v1/apps/garage/send-otp');
    assert.equal(calls[0].options.headers['x-api-key'], 'wa_live_x');
    assert.deepEqual(JSON.parse(calls[0].options.body), { phone: '919800000001' });

    replies.push([429, { ok: false, retryAfter: 42 }]);
    await assert.rejects(client.send('919800000001'), (error) => error.status === 429 && /42 seconds/.test(error.message));
    replies.push([502, { ok: false, error: 'not linked' }]);
    await assert.rejects(client.send('919800000001'), { status: 503 });

    replies.push([200, { ok: true, verified: true }]);
    assert.equal(await client.check('919800000001', '123456'), true);
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), { phone: '919800000001', otp: '123456' });
    replies.push([400, { ok: false, verified: false }]);
    assert.equal(await client.check('919800000001', '123456'), false);
    replies.push([429, { ok: false }]);
    assert.equal(await client.check('919800000001', '123456'), false);
    replies.push([401, { ok: false, error: 'bad key' }]);
    await assert.rejects(client.check('919800000001', '123456'), { status: 503 });
  } finally {
    console.error = quiet;
  }
});

test('the host is told to keep running until the code has been sent', async (t) => {
  const pending = [];
  const slow = { send: async () => {}, check: async () => false };
  const other = await startApp({ otp: slow, keepAlive: (work) => pending.push(work) });
  t.after(() => other.db.destroy());
  await request(other.app).post('/api/auth/code/send').send({ phone: '98765 43210' }).expect(202);
  assert.equal(pending.length, 1);
  await pending[0];
});
