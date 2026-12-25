import { AppError, conflict, invalid } from './errors.js';
import { now } from './query.js';

/**
 * Runs `create(trx)` once for each X-Entry-Key, so an entry that a phone sends again makes one
 * record, not two. A repeat gets that record from `load(trx, id)`. Requests without a key are
 * simply created.
 *
 * X-Entry-Scope is the person and branch the entry was made in ("user:branch"). It stops a
 * page left open in one branch from saving into another.
 */
export async function saveOnce(db, req, kind, create, load) {
  const scope = req.get('x-entry-scope');
  if (scope && scope !== `${req.ctx.userId}:${req.ctx.garageId}`) {
    throw new AppError(409, 'wrong_scope', 'You have changed branch or account since this was made. Reload the page.');
  }
  const entry_key = req.get('x-entry-key');
  if (!entry_key) return { record: await create(db), repeated: false };
  if (!/^[\w-]{16,64}$/.test(entry_key)) throw invalid('X-Entry-Key must be 16 to 64 letters or digits');

  const where = { garage_id: req.ctx.garageId, entry_key };
  return db.transaction(async (trx) => {
    // If the same entry is being saved at this moment, PostgreSQL waits here for it to finish.
    const added = await trx('saved_entries')
      .insert({ ...where, kind, created_at: now() })
      .onConflict(['garage_id', 'entry_key']).ignore().returning('entry_key');
    if (!added.length) {
      const saved = await trx('saved_entries').where(where).first();
      if (saved.kind !== kind) throw conflict('This entry was already used for something else');
      return { record: await load(trx, saved.record_id), repeated: true };
    }
    const record = await create(trx);
    await trx('saved_entries').where(where).update({ record_id: record.id });
    return { record, repeated: false };
  });
}
