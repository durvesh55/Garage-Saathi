import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { loadDemo, PASSWORD } from '../../server/db/demo.js';
import { startApp } from './helpers.js';

let app, db, config;
before(async () => {
  ({ app, db, config } = await startApp({ demo: true }));
});
after(() => db.destroy());

test('the demo loads once, with every role able to sign in', async () => {
  assert.equal(await loadDemo(db, config, { history: true }), true);
  assert.equal(await loadDemo(db, config, { history: true }), false);
  for (const role of ['owner', 'manager', 'technician']) {
    await request(app).post('/api/auth/login').send({ email: `${role}@example.com`, password: PASSWORD }).expect(200);
  }
});

test('the demo has bills, jobs and reminders to show', async () => {
  const owner = request.agent(app);
  await owner.post('/api/auth/login').send({ email: 'owner@example.com', password: PASSWORD }).expect(200);
  const home = (await owner.get('/api/dashboard').expect(200)).body;
  assert.ok(home.recent_bills.length > 0);
  assert.ok(home.trend.some((day) => day.billed > 0));
  assert.equal(home.jobs.open + home.jobs.in_progress + home.jobs.ready, 3);
  assert.ok(home.reminders.service > 0 && home.reminders.unpaid > 0);
  assert.equal((await owner.get('/api/settings').expect(200)).body.demo, true);
});

test('only demo mode shows the demo login on the health check', async () => {
  const demo = (await request(app).get('/api/health').expect(200)).body;
  assert.deepEqual(demo.demo, { email: 'owner@example.com', password: PASSWORD });

  const other = await startApp();
  const plain = (await request(other.app).get('/api/health').expect(200)).body;
  assert.equal(plain.demo, null);
  await other.db.destroy();
});
