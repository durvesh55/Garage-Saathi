import { conflict } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { getBillByToken } from './sharing.js';

/** The customer's rating of a visit, given once from the bill link. */
export async function getRating(db, billId) {
  const row = await db('feedback').where({ bill_id: billId }).first('rating');
  return row?.rating ?? null;
}

export async function addFeedback(db, config, token, { rating, comment }) {
  await db.transaction(async (trx) => {
    const { garageId, bill } = await getBillByToken(trx, config, token);
    if (bill.status === 'cancelled') throw conflict('This bill is cancelled');
    if (await getRating(trx, bill.id)) throw conflict('You have already rated this visit. Thank you!');
    await trx('feedback').insert({ garage_id: garageId, bill_id: bill.id, rating, comment, created_at: now() });
  });
}
