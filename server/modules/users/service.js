import { istDate } from '../../../shared/dates.js';
import { conflict, notFound } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { assertEmailFree, hashPassword, revokeAccess } from '../auth/service.js';
import { addEntry } from '../money/cashbook.js';

const FIELDS = ['id', 'name', 'email', 'phone', 'role', 'active', 'salary', 'created_at'];
const toUser = (row) => ({ ...row, active: Boolean(row.active) });

export async function listUsers(db, garageId) {
  const users = await db('users').where({ garage_id: garageId }).orderBy('name').select(FIELDS);
  const paid = await db('cash_entries')
    .where({ garage_id: garageId, voided_at: null })
    .where('entry_date', '>=', `${istDate().slice(0, 7)}-01`)
    .whereNotNull('staff_id')
    .groupBy('staff_id').select('staff_id').sum({ total: 'amount' });
  const paidTo = new Map(paid.map((row) => [row.staff_id, Number(row.total)]));
  return users.map((user) => ({ ...toUser(user), paid_this_month: paidTo.get(user.id) ?? 0 }));
}

/** Salary or an advance on it, written into the cash book against the person. */
export async function paySalary(db, ctx, id, { amount, method }) {
  await db.transaction(async (trx) => {
    const user = await getUser(trx, ctx.garageId, id);
    await addEntry(trx, ctx, {
      direction: 'out', amount, method, category: 'Salary', note: user.name, staff_id: id,
    });
  });
}

/** The latest sign-in events of this garage's staff, newest first. */
export async function listSignIns(db, garageId) {
  return db('auth_log')
    .join('users', 'users.id', 'auth_log.user_id')
    .where('users.garage_id', garageId)
    .orderBy('auth_log.id', 'desc')
    .limit(50)
    .select('auth_log.id', 'auth_log.event', 'auth_log.ip', 'auth_log.created_at', 'users.name', 'users.email');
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
  if (password) {
    changes.password_hash = await hashPassword(password, config);
    changes.phone = null; // a new password from the owner also removes the linked number
  }

  return db.transaction(async (trx) => {
    await getUser(trx, ctx.garageId, id);
    if (Object.keys(changes).length) {
      await trx('users').where({ garage_id: ctx.garageId, id }).update(changes);
    }
    if (password || changes.active === false) await revokeAccess(trx, id);
    return getUser(trx, ctx.garageId, id);
  });
}
