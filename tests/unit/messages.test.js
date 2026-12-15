import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateMessage } from '../../server/whatsapp/message.js';

const garage = { name: 'Sp Two Wheeler Service Centre', phone: '7350427719' };
const job = {
  customer_name: 'Asha',
  vehicle_reg_no: 'MH25AE6117',
  vehicle: { make: 'TVS', model: 'Wego Disc' },
  grand_total: 58_000,
  lines: [
    { type: 'labour', name: 'Servicing', qty: 1000, unit: 'job', total: 30_000 },
    { type: 'part', name: 'Engine Oil', qty: 2500, unit: 'litre', total: 28_000 },
  ],
};

test('the estimate message lists the garage, vehicle, each item and the total', () => {
  assert.equal(estimateMessage(job, garage, null), [
    'Dear Asha, Message from',
    '*Sp Two Wheeler Service Centre*',
    '*7350427719*',
    'Jobcard is created for your vehicle',
    '*TVS Wego Disc*',
    '*Veh. No: MH25AE6117*',
    'Servicing  *Rs300.00 /-*',
    'Engine Oil x 2.5 litre  *Rs280.00 /-*',
    '*Estimate Total: Rs580.00 /-*',
    '',
    'Please reply YES to approve, and we will start the work.',
  ].join('\n'));
});

test('with a public address the message links to the approval page', () => {
  const text = estimateMessage(job, garage, 'https://bills.example.com/#/estimate/abc');
  assert.ok(text.endsWith('See the details and approve: https://bills.example.com/#/estimate/abc'));
  assert.ok(!text.includes('reply YES'));
});

test('a missing phone, vehicle model or long list is handled', () => {
  const plain = estimateMessage(
    { ...job, vehicle: null, lines: Array.from({ length: 18 }, (_, i) => ({ type: 'labour', name: `Job ${i + 1}`, qty: 1000, unit: 'job', total: 100 })) },
    { name: 'Bare Garage', phone: '' }, null
  );
  assert.ok(!plain.includes('*undefined*') && !plain.includes('**'));
  assert.ok(plain.includes('*Bare Garage*\nJobcard is created for your vehicle\n*Veh. No: MH25AE6117*'));
  assert.ok(plain.includes('and 3 more items'));
});
