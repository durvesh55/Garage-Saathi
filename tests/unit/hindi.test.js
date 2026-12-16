import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HINDI } from '../../web/src/lib/hindi.js';
import { makeTranslator } from '../../web/src/lib/translate.js';

const t = makeTranslator(HINDI);

test('phrases are translated, keeping the spaces around them', () => {
  assert.equal(t('Save'), 'सेव करें');
  assert.equal(t(' Sign in '), ' साइन इन ');
});

test('amounts and names are carried into the Hindi sentence', () => {
  assert.equal(t('Paid ₹2,000.00 this month'), 'इस महीने ₹2,000.00 दिए');
  assert.equal(t('3 days late'), '3 दिन देरी');
  assert.equal(t('-1 pc left'), '-1 pc बचा');
  assert.equal(t('3 दिस॰: ₹0.00 billed, ₹5.00 collected'), '3 दिस॰: ₹0.00 बिल हुआ, ₹5.00 मिला');
  assert.equal(t('₹500.00 billed this month · ₹0.00 owed'), 'इस महीने ₹500.00 बिल · ₹0.00 बाकी');
  assert.equal(t('Sort: Date, highest first'), 'क्रम: तारीख, ज़्यादा पहले');
  assert.equal(t('whatsapp: must be a 10-digit Indian mobile number'), 'whatsapp: 10 अंकों का मोबाइल नंबर लिखें');
});

test('what people typed is left alone', () => {
  for (const typed of ['Ravi Kumar', 'In the morning there is noise', 'Paid in full last week', 'MH12AB1234', '']) {
    assert.equal(t(typed), typed);
  }
});

test('every translation uses only the values its English has', () => {
  for (const [english, hindi] of Object.entries(HINDI)) {
    const values = (english.match(/\{n?\}/g) ?? []).length;
    const used = hindi.match(/\{\d?\}/g) ?? [];
    assert.ok(used.length <= values, english);
    for (const mark of used) assert.ok(Number(mark[1] === '}' ? 1 : mark[1]) <= values, english);
  }
});
