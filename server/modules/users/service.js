import { conflict, notFound } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { assertEmailFree, endAllSessions, hashPassword } from '../auth/service.js';

const FIELDS = ['id', 'name', 'email', 'role', 'active', 'created_at'];
const toUser = (row) => ({ ...row, active: Boolean(row.active) });

export async function listUsers(db, garageId) {
  return (await db('users').where({ garage_id: garageId }).orderBy('name').select(FIELDS)).map(toUser);
}

export async function getUser(db, garageId, id) {
  const row = await db('users').where({ garage_id: garageId, id }).first(FIELDS);
  if (!row) throw notFound('User');
  return toUser(row);
}

export async function createUser(db, config, ctx, { password, ...input }) {
  const password_hash = await hashPassword(password, config);
  return db.transaction(async (trx) => {
    await assertEmailFree(trx, input.email);
    const [{ id }] = await trx('users')
      .insert({ ...input, password_hash, garage_id: ctx.garageId, created_at: now() })
      .returning('id');
    return getUser(trx, ctx.garageId, id);
  });
}

export async function updateUser(db, config, ctx, id, { password, ...changes }) {
  // Owners cannot demote or deactivate themselves, so a garage always has one.
  if (id === ctx.userId && (changes.active === false || (changes.role && changes.role !== 'owner'))) {
    throw conflict('You cannot deactivate yourself or change your own role');
  }
  if (password) changes.password_hash = await hashPassword(password, config);

  return db.transaction(async (trx) => {
    await getUser(trx, ctx.garageId, id);
    if (Object.keys(changes).length) {
      await trx('users').where({ garage_id: ctx.garageId, id }).update(changes);
    }
    if (password || changes.active === false) await endAllSessions(trx, id);
    return getUser(trx, ctx.garageId, id);
  });
}
