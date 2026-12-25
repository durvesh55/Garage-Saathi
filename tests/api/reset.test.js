import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import request from 'supertest';
import { loadConfig } from '../../server/config.js';
import { newGarage, newStaff, PASSWORD, startApp } from './helpers.js';

const BASE = 'https://bills.example.com';
const NEW = 'brand-new-password';
const sent = [];
let app, db, owner, email;
before(async () => {
  const mailer = { send: async (message) => { sent.push(message); } };
  ({ app, db } = await startApp({ mailer, publicBaseUrl: BASE }));
});
after(() => db.destroy());
beforeEach(async () => {
  sent.length = 0;
  owner = await newGarage(app);
  email = (await owner.get('/api/auth/me')).body.user.email;
});

const forgot = (address) => request(app).post('/api/auth/forgot').send({ email: address });
const reset = (token, password = NEW) => request(app).post('/api/auth/reset').send({ token, password });
const login = (password) => request(app).post('/api/auth/login').send({ email, password });

/** Emails go out after the reply, so wait for them. */
async function requestToken(address = email) {
  const count = sent.length;
  await forgot(address).expect(202);
  for (let i = 0; i < 100 && sent.length === count; i++) await sleep(10);
  return /#\/reset\/([\w-]+)/.exec(sent.at(-1).text)[1];
}

test('an emailed link sets a new password once and signs out everywhere', async () => {
  const token = await requestToken(email.toUpperCase());
  assert.equal(sent[0].to, email);
  assert.ok(sent[0].text.includes(`${BASE}/#/reset/`));
  assert.equal(await db('password_resets').where({ token_hash: token }).first(), undefined);

  await reset(token, 'short').expect(400);
  await reset(token).expect(204);
  await owner.get('/api/items').expect(401);
  await login(PASSWORD).expect(401);
  await login(NEW).expect(200);
  await reset(token, 'another-password').expect(400);
});

test('two uses at the same moment succeed only once', async () => {
  const token = await requestToken();
  const results = await Promise.all([reset(token, 'password-one'), reset(token, 'password-two')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 400]);
});

test('unknown addresses get the same reply and no email', async () => {
  const known = await forgot(email).expect(202);
  const unknown = await forgot('nobody@example.com').expect(202);
  assert.deepEqual(unknown.body, known.body);
  await sleep(100);
  assert.deepEqual(sent.map((m) => m.to), [email]);
});

test('asking again straight away does not flood the inbox', async () => {
  const token = await requestToken();
  await forgot(email).expect(202);
  await sleep(100);
  assert.equal(sent.length, 1);
  await reset(token).expect(204);
});

test('expired, replaced and made-up links are refused', async () => {
  const token = await requestToken();
  await db('password_resets').update({ created_at: '2020-01-01T00:00:00.000Z' });
  const second = await requestToken();
  await reset(token).expect(400);
  await db('password_resets').update({ expires_at: '2020-01-01T00:00:00.000Z' });
  await reset(second).expect(400);
  await reset('made-up').expect(400);
  await login(PASSWORD).expect(200);
});

test('a link stops working if the account is deactivated or its password changed', async () => {
  for (const change of [{ active: false }, { password: 'set-by-owner' }]) {
    const staff = await newStaff(app, owner, 'manager');
    const token = await requestToken(staff.email);
    await owner.patch(`/api/users/${staff.userId}`).send(change).expect(200);
    await reset(token).expect(400);
  }
});

test('limits requests, and says so when email is not set up', async () => {
  const other = await startApp({ resetRequestsPer15Min: 1 });
  const ask = () => request(other.app).post('/api/auth/forgot').send({ email });
  assert.match((await ask().expect(503)).body.error.message, /not set up/);
  await ask().expect(429);
  await other.db.destroy();
});

test('the host is told to keep running until the email has gone', async (t) => {
  const pending = [];
  let delivered = false;
  const mailer = { send: async () => { await sleep(50); delivered = true; } };
  const other = await startApp({ mailer, publicBaseUrl: BASE, keepAlive: (work) => pending.push(work) });
  t.after(() => other.db.destroy()); // even on failure, or the test run never ends
  const agent = await newGarage(other.app);
  const address = (await agent.get('/api/auth/me')).body.user.email;
  await request(other.app).post('/api/auth/forgot').send({ email: address }).expect(202);
  assert.equal(pending.length, 1);
  await pending[0];
  assert.equal(delivered, true);
});

test('email settings must be complete', () => {
  assert.equal(loadConfig({}).mail, null);
  assert.throws(() => loadConfig({ SMTP_URL: 'smtps://x' }), /MAIL_FROM/);
  assert.throws(() => loadConfig({ SMTP_URL: 'smtps://x', MAIL_FROM: 'a@example.com' }), /PUBLIC_BASE_URL/);
});
