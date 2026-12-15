import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateBill } from '../../shared/gst.js';

const line = (qty, unit_price, gst_rate) => ({ qty, unit_price, gst_rate });

test('splits intrastate GST equally and rounds to the rupee', () => {
  // 3.5 x 420 = 1470; 180; 800 -> 2450 + 18% = 2891
  const bill = calculateBill({
    lines: [line(3500, 42000, 1800), line(1000, 18000, 1800), line(1000, 80000, 1800)],
  });
  assert.equal(bill.subtotal, 245000);
  assert.equal(bill.cgst, 22050);
  assert.equal(bill.sgst, 22050);
  assert.equal(bill.igst, 0);
  assert.equal(bill.round_off, 0);
  assert.equal(bill.grand_total, 289100);
});

test('charges IGST alone for another state', () => {
  const bill = calculateBill({ lines: [line(1000, 100000, 1800)], inter_state: true });
  assert.deepEqual([bill.cgst, bill.sgst, bill.igst], [0, 0, 18000]);
  assert.equal(bill.grand_total, 118000);
});

test('handles every standard rate on one bill', () => {
  const bill = calculateBill({
    lines: [0, 500, 1200, 1800, 2800].map((rate) => line(1000, 10000, rate)),
  });
  assert.deepEqual(bill.lines.map((l) => l.cgst), [0, 250, 600, 900, 1400]);
  assert.equal(bill.grand_total, 56300);
});

test('takes a percentage discount before tax', () => {
  const bill = calculateBill({
    lines: [line(1000, 100000, 1800)], discount_type: 'percent', discount_value: 1000,
  });
  assert.equal(bill.discount_amount, 10000);
  assert.equal(bill.taxable, 90000);
  assert.equal(bill.grand_total, 106200);
});

test('spreads an amount discount across rates without losing paise', () => {
  const bill = calculateBill({
    lines: [line(1000, 3333, 500), line(1000, 3333, 1800), line(1000, 3334, 2800)],
    discount_type: 'amount',
    discount_value: 100,
  });
  assert.equal(bill.lines.reduce((s, l) => s + l.discount, 0), 100);
  assert.equal(bill.taxable, 9900);
});

test('rounds the total half up, with a matching round-off', () => {
  const at = (price) => calculateBill({ lines: [line(1000, price, 0)] });
  assert.deepEqual([at(1049).grand_total, at(1049).round_off], [1000, -49]);
  assert.deepEqual([at(1050).grand_total, at(1050).round_off], [1100, 50]);
});

test('charges no tax when the garage is not registered', () => {
  const bill = calculateBill({ lines: [line(1000, 10000, 1800)], gst_applied: false });
  assert.equal(bill.cgst + bill.sgst + bill.igst, 0);
  assert.equal(bill.grand_total, 10000);
});

test('rejects a discount larger than the bill', () => {
  const lines = [line(1000, 100, 0)];
  assert.throws(() => calculateBill({ lines, discount_type: 'amount', discount_value: 101 }), RangeError);
  assert.throws(() => calculateBill({ lines, discount_type: 'percent', discount_value: 10001 }), RangeError);
});

test('allows a full discount and an empty bill', () => {
  const free = calculateBill({
    lines: [line(1000, 999, 1800)], discount_type: 'percent', discount_value: 10000,
  });
  assert.equal(free.grand_total, 0);
  assert.equal(calculateBill({ lines: [] }).grand_total, 0);
});

test('line amounts always add up to the bill', () => {
  let seed = 11;
  const random = (max) => (seed = (seed * 48271) % 2147483647) % max;
  for (let run = 0; run < 300; run++) {
    const lines = Array.from({ length: 1 + random(8) }, () =>
      line(1 + random(9999), random(500_000), [0, 500, 1200, 1800, 2800][random(5)])
    );
    const bill = calculateBill({
      lines, discount_type: 'percent', discount_value: random(10001), inter_state: run % 2 === 0,
    });
    const sum = (key) => bill.lines.reduce((acc, l) => acc + l[key], 0);
    assert.equal(sum('taxable'), bill.taxable);
    assert.equal(sum('total') + bill.round_off, bill.grand_total);
    assert.equal(bill.taxable + bill.cgst + bill.sgst + bill.igst + bill.round_off, bill.grand_total);
    assert.equal(bill.cgst, bill.sgst);
    assert.equal(bill.grand_total % 100, 0);
    assert.ok(Math.abs(bill.round_off) <= 50);
  }
});
