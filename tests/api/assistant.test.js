import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { loadConfig } from '../../server/config.js';
import { createAssistant } from '../../server/modules/assistant/service.js';
import { newCustomer, newGarage, newItem, startApp } from './helpers.js';

// A stand-in for the API client, so tests never call the real service.
let request;
let reply;
const client = {
  beta: { messages: { parse: async (params) => {
    request = params;
    if (reply instanceof Error) throw reply;
    return reply;
  } } },
};
const answer = (lines) => ({ stop_reason: 'end_turn', parsed_output: { lines } });
const config = loadConfig({ AI_HELPER: 'true' });
const { app, db } = await startApp({ aiHelper: true, assistant: createAssistant(config, client) });
after(() => db.destroy());

const ask = (agent, note = 'oil filter badla, horn naya 450') =>
  agent.post('/api/assistant/lines').send({ note });

test('matched lines use price book prices, and unmatched ones only stated prices', async () => {
  const owner = await newGarage(app);
  const item = await newItem(owner, { hsn_sac: '8421' });
  reply = answer([
    { item_id: item.id, type: 'labour', name: 'whatever', qty: 2, price_rupees: null },
    { item_id: null, type: 'part', name: 'Horn', qty: 1, price_rupees: 450 },
    { item_id: null, type: 'labour', name: 'Fitting', qty: 1, price_rupees: null },
  ]);
  const { lines } = (await ask(owner).expect(200)).body;
  assert.deepEqual(lines[0], {
    item_id: item.id, type: 'part', name: 'Oil filter', unit: 'pc', qty: 2000,
    unit_price: 10000, gst_rate: 1800, hsn_sac: '8421',
  });
  assert.equal(lines[1].unit_price, 45000);
  assert.equal(lines[2].unit_price, null);
});

test('IDs from another garage and silly numbers are dropped', async () => {
  const owner = await newGarage(app);
  const theirs = await newItem(await newGarage(app), { name: 'Secret part' });
  reply = answer([{ item_id: theirs.id, type: 'part', name: 'Filter', qty: -5, price_rupees: 1e15 }]);
  const { lines } = (await ask(owner).expect(200)).body;
  assert.equal(lines[0].item_id, null);
  assert.equal(lines[0].name, 'Filter');
  assert.equal(lines[0].qty, 1000);
  assert.equal(lines[0].unit_price, null);
});

test('customer details and prices are not sent', async () => {
  const owner = await newGarage(app);
  await newItem(owner, { unit_price: 98700 });
  await newCustomer(owner, { name: 'Private Person' });
  reply = answer([]);
  await ask(owner).expect(200);
  const sent = JSON.stringify(request);
  assert.match(sent, /Oil filter/);
  for (const secret of ['Private Person', '98765', '98700', 'Test Garage']) {
    assert.equal(sent.includes(secret), false, secret);
  }
});

test('refusals and failures give a clear message', async (t) => {
  t.mock.method(console, 'error', () => {});
  const owner = await newGarage(app);
  reply = { stop_reason: 'refusal', parsed_output: null };
  assert.match((await ask(owner).expect(502)).body.error.message, /reword/);
  reply = new Anthropic.AuthenticationError(401, undefined, 'bad key', new Headers());
  assert.match((await ask(owner).expect(503)).body.error.message, /not signed in/);
  reply = new Error('socket hang up');
  assert.match((await ask(owner).expect(502)).body.error.message, /add the lines yourself/);
  await ask(owner, '').expect(400);
});

test('it is off unless turned on', async () => {
  const { app: plain, db: plainDb } = await startApp();
  after(() => plainDb.destroy());
  const owner = await newGarage(plain);
  assert.equal((await owner.get('/api/settings')).body.ai_helper, false);
  await ask(owner).expect(503);
});
