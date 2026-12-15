import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocate, formatRupees, mulDivRound, paiseToDecimal } from '../../shared/money.js';

test('mulDivRound rounds half up', () => {
  assert.equal(mulDivRound(1, 1, 2), 1);
  assert.equal(mulDivRound(1, 1, 3), 0);
  assert.equal(mulDivRound(2, 1, 3), 1);
  assert.equal(mulDivRound(0, 5, 3), 0);
});

test('mulDivRound stays exact beyond the safe integer range', () => {
  assert.equal(mulDivRound(100_000_001, 999_999_999, 1_000_000_000), 100_000_001);
});

test('allocate gives leftover paise to the largest remainders', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(10, [999, 1]), [10, 0]);
  assert.deepEqual(allocate(5, [0, 0]), [0, 0]);
});

test('allocate always adds up and never exceeds a line', () => {
  let seed = 7;
  const random = (max) => (seed = (seed * 48271) % 2147483647) % max;
  for (let run = 0; run < 500; run++) {
    const weights = Array.from({ length: 1 + random(12) }, () => random(1_000_000));
    const sum = weights.reduce((a, b) => a + b, 0);
    const total = sum ? random(sum + 1) : 0;
    const parts = allocate(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
    parts.forEach((part, i) => assert.ok(part >= 0 && part <= weights[i]));
  }
});

test('formats paise for CSV and for people', () => {
  assert.equal(paiseToDecimal(5), '0.05');
  assert.equal(paiseToDecimal(-49), '-0.49');
  assert.equal(formatRupees(12345678), '₹1,23,456.78');
  assert.equal(formatRupees(1234567890), '₹1,23,45,678.90');
  assert.equal(formatRupees(99900), '₹999.00');
  assert.equal(formatRupees(-100000), '-₹1,000.00');
});
