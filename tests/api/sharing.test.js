import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import request from 'supertest';
import { loadConfig } from '../../server/config.js';
import { createWhatsAppSender } from '../../server/whatsapp/index.js';
import { issue, newCustomer, newDraft, newGarage, newItem, newStaff, startApp } from './helpers.js';

const BASE = 'https://bills.example.com';
let app, db, owner, customer, item;
before(async () => {
  ({ app, db } = await startApp({ publicBaseUrl: BASE }));
  owner = await newGarage(app);
  customer = await newCustomer(owner, { name: 'Asha & Sons #1' });
  item = await newItem(owner, { hsn_sac: '84212300' });
});
after(() => db.destroy());

async function newBill({ agent = owner, who = customer, lines, ...fields } = {}) {
  const draft = await newDraft(agent, who, lines ?? [{ item_id: item.id, qty: 2000 }], fields);
  return (await issue(agent, draft.id)).bill;
}

/** Downloads a PDF and returns the response and the text of each page. */
async function getPdf(agent, path) {
  const res = await agent
    .get(path)
    .buffer(true)
    .parse((stream, done) => {
      const chunks = [];
      stream.on('data', (c) => chunks.push(c)).on('end', () => done(null, Buffer.concat(chunks)));
    })
    .expect(200)
    .expect('content-type', /application\/pdf/);
  const pdf = await getDocument({ data: new Uint8Array(res.body), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    pages.push(items.map((part) => part.str).join(' ').replace(/\s+/g, ' '));
  }
  return { res, pages };
}

const assertIncludes = (text, parts) => {
  for (const part of parts) assert.ok(text.includes(part), `missing "${part}" in: ${text}`);
};

test('the PDF shows the GST invoice details', async () => {
  const bill = await newBill();
  const { res, pages } = await getPdf(owner, `/api/bills/${bill.id}/pdf`);
  assert.match(res.headers['content-disposition'], /inline; filename="GS-\d\d-\d\d-0001\.pdf"/);
  assert.equal(pages.length, 1);
  assertIncludes(pages[0], [
    'TAX INVOICE', bill.bill_no, 'Test Garage', '27AAPFU0939F1ZV', 'Asha & Sons #1',
    customer.vehicles[0].reg_no, 'Maharashtra (27)', 'Oil filter', '84212300', '18%',
    'CGST', 'SGST', '₹18.00', '₹236.00', 'Balance due', 'Page 1 of 1',
  ]);
  assert.ok(!pages[0].includes('IGST'));
});

test('long bills continue on new pages with the headings repeated', async () => {
  const lines = Array.from({ length: 60 }, (_, i) => ({
    type: 'part', name: `Part ${i + 1} with a name long enough to wrap onto more than one line`,
    unit_price: 100, qty: 1000,
  }));
  const bill = await newBill({ lines, notes: 'Thanks' });
  const { pages } = await getPdf(owner, `/api/bills/${bill.id}/pdf`);
  assert.ok(pages.length > 1);
  assert.ok(pages.slice(0, 2).every((page) => page.includes('Amount')));
  assertIncludes(pages.at(-1), [`Page ${pages.length} of ${pages.length}`]);
  assertIncludes(pages.join(' '), lines.map((_, i) => `Part ${i + 1} with`));
});

test('a garage without a GSTIN gets a plain bill', async () => {
  const agent = await newGarage(app, { gstin: null });
  const part = await newItem(agent);
  const bill = await newBill({
    agent, who: await newCustomer(agent), lines: [{ item_id: part.id, qty: 1000 }],
  });
  const { pages } = await getPdf(agent, `/api/bills/${bill.id}/pdf`);
  assertIncludes(pages[0], ['BILL', '₹100.00']);
  assert.ok(!/TAX INVOICE|GST/.test(pages[0]));
});

test('drafts have no PDF and cannot be sent', async () => {
  const draft = await newDraft(owner, customer, [{ item_id: item.id, qty: 1000 }]);
  await owner.get(`/api/bills/${draft.id}/pdf`).expect(409);
  await owner.post(`/api/bills/${draft.id}/whatsapp`).expect(409);
});

test('WhatsApp opens with the customer, the message and a working link', async () => {
  const bill = await newBill();
  await owner.post(`/api/bills/${bill.id}/payments`).send({ amount: 3600, method: 'cash' }).expect(201);
  const { body } = await owner.post(`/api/bills/${bill.id}/whatsapp`).expect(200);

  assert.equal(body.type, 'link');
  const url = new URL(body.url);
  assert.equal(url.origin + url.pathname, 'https://wa.me/919876543210');
  const text = url.searchParams.get('text');
  assertIncludes(text, [
    'Hello Asha & Sons #1,', bill.bill_no, '- Oil filter x 2 pc', '*Total: ₹236.00*',
    'Paid: ₹36.00', 'Balance due: ₹200.00', `View and pay your bill: ${BASE}/#/bill/`,
  ]);

  const token = text.split('/#/bill/')[1];
  const { res, pages } = await getPdf(request(app), `/b/${token}`);
  assertIncludes(pages[0], [bill.bill_no]);
  assert.match(res.headers['cache-control'], /no-store/);
  assert.equal(res.headers['x-robots-tag'], 'noindex');

  const { changes } = (await owner.get(`/api/bills/${bill.id}/audit`)).body;
  assert.equal(changes.at(-1).action, 'whatsapp_opened');
});

test('cancelled bills say so and cannot be sent', async () => {
  const bill = await newBill();
  await owner.post(`/api/bills/${bill.id}/cancel`).send({ reason: 'x' }).expect(200);
  await owner.post(`/api/bills/${bill.id}/whatsapp`).expect(409);
  assertIncludes((await getPdf(owner, `/api/bills/${bill.id}/pdf`)).pages[0], ['CANCELLED']);
});

test('only the right people can reach a bill', async () => {
  const bill = await newBill();
  const tech = await newStaff(app, owner, 'technician');
  const rival = await newGarage(app);
  await tech.get(`/api/bills/${bill.id}/pdf`).expect(200);
  await tech.post(`/api/bills/${bill.id}/whatsapp`).expect(403);
  await rival.get(`/api/bills/${bill.id}/pdf`).expect(404);
  await rival.post(`/api/bills/${bill.id}/whatsapp`).expect(404);
  await request(app).get(`/api/bills/${bill.id}/pdf`).expect(401);
  await request(app).get('/b/not-a-real-token').expect(404);
  await request(app).get(`/b/${bill.id}`).expect(404);
  assert.equal((await owner.get(`/api/bills/${bill.id}`)).body.bill.public_token, undefined);
});

test('without a public address the message has no link', async () => {
  const local = await startApp();
  const agent = await newGarage(local.app);
  const part = await newItem(agent);
  const bill = await newBill({
    agent, who: await newCustomer(agent), lines: [{ item_id: part.id, qty: 1000 }],
  });
  const { body } = await agent.post(`/api/bills/${bill.id}/whatsapp`).expect(200);
  assert.ok(!new URL(body.url).searchParams.get('text').includes('http'));
  await local.db.destroy();
});

test('the provider comes from the environment, with the link as default', async () => {
  const senderFor = (env) => createWhatsAppSender(loadConfig(env).whatsapp);
  const message = { to: '919876543210', text: 'hi' };
  assert.equal((await senderFor({}).send(message)).type, 'link');
  assert.throws(() => senderFor({ WHATSAPP_PROVIDER: 'cloud' }), /WHATSAPP_CLOUD_ACCESS_TOKEN/);
  assert.throws(() => senderFor({ WHATSAPP_PROVIDER: 'pigeon' }), /must be "link" or "cloud"/);
  const cloud = senderFor({
    WHATSAPP_PROVIDER: 'cloud', WHATSAPP_CLOUD_ACCESS_TOKEN: 'x',
    WHATSAPP_CLOUD_PHONE_NUMBER_ID: '1', WHATSAPP_CLOUD_API_VERSION: 'v1.0',
  });
  await assert.rejects(cloud.send(message), { status: 501 });
});

test('a public address must be complete', () => {
  assert.throws(() => loadConfig({ PUBLIC_BASE_URL: 'bills.example.com' }), /PUBLIC_BASE_URL/);
  assert.equal(loadConfig({ PUBLIC_BASE_URL: `${BASE}/`, NODE_ENV: 'production' }).publicBaseUrl, BASE);
});
