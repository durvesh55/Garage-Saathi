import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDecimal, parseDecimal, rupeesText } from '../../shared/decimal.js';

test('parses typed amounts exactly', () => {
  const cases = { 420: 42000, '420.5': 42050, '1,23,456.78': 12345678, '.5': 50, '5.': 500, 1.1: 110, '2.500': 250 };
  for (const [text, expected] of Object.entries(cases)) assert.equal(parseDecimal(text, 2), expected, text);
  assert.equal(parseDecimal('3.125', 3), 3125);
});

test('rejects anything that is not an exact positive number', () => {
  for (const text of ['', '.', '-5', '1.234', 'abc', '1e3', '1.2.3', null, '99999999999999999']) {
    assert.equal(parseDecimal(text, 2), null, String(text));
  }
});

test('formats whole numbers back without trailing zeros', () => {
  assert.equal(formatDecimal(3500, 3), '3.5');
  assert.equal(formatDecimal(1000, 3), '1');
  assert.equal(formatDecimal(5, 2), '0.05');
  assert.equal(formatDecimal(-1500, 3), '-1.5');
  assert.equal(formatDecimal(0, 2), '0');
  assert.equal(rupeesText(26050), '260.50');
  assert.equal(rupeesText(42000), '420');
});
