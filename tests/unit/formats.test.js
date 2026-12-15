import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCsv } from '../../server/modules/reports/csv.js';
import { addMonths, financialYear, isRealDate, istDate } from '../../shared/dates.js';
import { isValidGstin } from '../../shared/gstin.js';
import { normalizeIndianMobile } from '../../shared/phone.js';

test('normalises Indian mobile numbers to 91 and 10 digits', () => {
  for (const input of [
    '9876543210', '+91 98765 43210', '91-9876543210', '09876543210', '0091 9876543210',
  ]) assert.equal(normalizeIndianMobile(input), '919876543210', input);
});

test('rejects numbers that are not Indian mobiles', () => {
  for (const input of ['', null, '12345', '5876543210', '98765432101', '+1 9876543210', '98765abc43210']) {
    assert.equal(normalizeIndianMobile(input), null, String(input));
  }
});

test('checks the GSTIN format and check digit', () => {
  assert.ok(isValidGstin('27AAPFU0939F1ZV'));
  assert.ok(!isValidGstin('27AAPFU0939F1ZW'));
  assert.ok(!isValidGstin('99AAPFU0939F1ZV'));
  assert.ok(!isValidGstin('27AAPFU0939F1Z'));
});

test('adds months without spilling into the next one', () => {
  assert.equal(addMonths('2026-12-15', 6), '2027-06-15');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2028-08-31', 6), '2029-02-28');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addMonths('2026-12-15', 12), '2027-12-15');
  assert.equal(addMonths('2026-12-15', 0), '2026-12-15');
});

test('uses the India date and an April financial year', () => {
  assert.equal(istDate(new Date('2027-03-31T18:29:59Z')), '2027-03-31');
  assert.equal(istDate(new Date('2027-03-31T18:30:00Z')), '2027-04-01');
  assert.equal(financialYear('2027-03-31'), '26-27');
  assert.equal(financialYear('2027-04-01'), '27-28');
  assert.equal(financialYear('2099-12-01'), '99-00');
  assert.ok(!isRealDate('2026-02-30'));
});

test('CSV quotes special characters and disarms formulas', () => {
  const csv = toCsv([['Name', 'name']], [{ name: 'A "B", C' }, { name: '=1+1' }, { name: '-5.00' }]);
  assert.equal(csv, '﻿Name\r\n"A ""B"", C"\r\n\'=1+1\r\n-5.00\r\n');
});
