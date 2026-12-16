import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { copyData, NOT_COPIED, TABLES } from '../../server/db/copy-data.js';
import { loadDemo, PASSWORD } from '../../server/db/demo.js';
import { createDb } from '../../server/db/index.js';
import { createTestDb, startApp } from './helpers.js';

let db, config;
const opened = [];
before(async () => {
  ({ db, config } = await startApp({ demo: true }));
  await loadDemo(db, config, { history: true });
});
after(() => Promise.all([db, ...opened].map((each) => each.destroy())));

async function migrated(create) {
  const made = await create();
  opened.push(made);
  await made.migrate.latest();
  return made;
}
const signedIn = async (database) => {
  const agent = request.agent(createApp({ db: database, config }));
  await agent.post('/api/auth/login').send({ email: 'owner@example.com', password: PASSWORD }).expect(200);
  return agent;
};

test('every table is either copied or deliberately left out', async () => {
  const rows = process.env.TEST_DATABASE_URL
    ? (await db.raw("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'")).rows
    : await db.raw("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  const tables = rows.map((row) => row.name).filter((name) => !name.startsWith('knex_'));
  assert.deepEqual(tables.sort(), [...TABLES, ...NOT_COPIED].sort());
});

test('a copy and a copy back keep the same data, and new rows can be added', async () => {
  // Out to a SQLite file (here in memory), then back to whichever database is being tested.
  const backup = await migrated(() => createDb(':memory:'));
  await copyData(db, backup);
  const restored = await migrated(createTestDb);
  await copyData(backup, restored);

  const before = await signedIn(db);
  const afterwards = await signedIn(restored);
  for (const path of ['/api/dashboard', '/api/customers', '/api/bills', '/api/jobs']) {
    assert.deepEqual((await afterwards.get(path).expect(200)).body, (await before.get(path).expect(200)).body, path);
  }
  await afterwards.post('/api/customers').send({ name: 'New', whatsapp: '98765 43210' }).expect(201);
  await assert.rejects(copyData(db, restored), /already has data/);
});
