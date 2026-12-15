/**
 * Takes the next bill number. Call this inside the transaction that issues the
 * bill: if anything fails, the counter rolls back too, so no number is lost.
 */
export async function nextBillNumber(trx, garage, financialYear) {
  const key = { garage_id: garage.id, financial_year: financialYear };
  await trx('bill_counters').insert({ ...key, last_number: 0 }).onConflict(Object.keys(key)).ignore();
  await trx('bill_counters').where(key).increment('last_number', 1);
  const { last_number } = await trx('bill_counters').where(key).first('last_number');
  return `${garage.bill_prefix}/${financialYear}/${String(last_number).padStart(4, '0')}`;
}
