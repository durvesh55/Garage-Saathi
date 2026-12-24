import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';
import { createDb } from '../../server/db/index.js';

export const PASSWORD = 'correct-horse';
export const GSTIN = '27AAPFU0939F1ZV'; // Maharashtra
let counter = 0;

/**
 * An empty database: SQLite in memory, or a new PostgreSQL database on the server named by
 * TEST_DATABASE_URL, so the same tests check both.
 */
export async function createTestDb() {
  const server = process.env.TEST_DATABASE_URL;
  if (!server) return createDb(':memory:');
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = createDb(server);
  await admin.raw(`CREATE DATABASE ${name}`);
  await admin.destroy();
  const url = new URL(server);
  url.pathname = name;
  return createDb(url.href);
}

/** A fresh app for one test file. */
export async function startApp({ mailer, assistant, keepAlive, otp, ...overrides } = {}) {
  const config = {
    ...loadConfig({}), bcryptRounds: 4, loginAttemptsPer15Min: 1000, resetRequestsPer15Min: 1000,
    signupsPerHour: 100_000, accountLockAfter: 100_000, apiRequestsPerMinute: 100_000,
    heavyRequestsPerMinute: 100_000, ...overrides,
  };
  const db = await createTestDb();
  await db.migrate.latest();
  return { app: createApp({ db, config, mailer, assistant, keepAlive, otp }), db, config };
}

/** Registers a garage with a GSTIN and returns its signed-in owner. */
export async function newGarage(app, settings = {}) {
  const owner = request.agent(app);
  const email = `owner${++counter}@example.com`;
  await owner
    .post('/api/auth/register')
    .send({ garage_name: 'Test Garage', name: 'Owner', email, password: PASSWORD })
    .expect(201);
  await owner
    .put('/api/settings')
    .send({
      name: 'Test Garage', address: 'Pune', phone: '', gstin: GSTIN,
      default_gst_rate: 1800, low_stock_default: 5000, bill_prefix: 'GS', ...settings,
    })
    .expect(200);
  return owner;
}

export async function newStaff(app, owner, role) {
  const email = `${role}${++counter}@example.com`;
  const res = await owner.post('/api/users').send({ name: role, email, password: PASSWORD, role }).expect(201);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  return Object.assign(agent, { userId: res.body.user.id, email });
}

export async function newItem(agent, fields = {}) {
  const res = await agent
    .post('/api/items')
    .send({ type: 'part', name: 'Oil filter', unit_price: 10000, gst_rate: 1800, ...fields })
    .expect(201);
  return res.body.item;
}

export async function newCustomer(agent, fields = {}) {
  const reg_no = `MH12AB${String(++counter).padStart(4, '0')}`;
  const res = await agent
    .post('/api/customers')
    .send({ name: 'Asha', whatsapp: '98765 43210', vehicles: [{ reg_no }], ...fields })
    .expect(201);
  return res.body.customer;
}

export async function newDraft(agent, customer, lines, fields = {}) {
  const res = await agent
    .post('/api/bills')
    .send({ customer_id: customer.id, vehicle_id: customer.vehicles[0]?.id, lines, ...fields })
    .expect(201);
  return res.body.bill;
}

export async function issue(agent, id) {
  return (await agent.post(`/api/bills/${id}/issue`).expect(200)).body;
}
