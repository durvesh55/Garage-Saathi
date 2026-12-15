import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError, conflict } from '../../lib/errors.js';
import { now } from '../../lib/query.js';

export const SESSION_COOKIE = 'gs_session';

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export const hashPassword = (password, config) => bcrypt.hash(password, config.bcryptRounds);

export async function assertEmailFree(db, email) {
  if (await db('users').where({ email }).first('id')) {
    throw conflict('That email address is already in use');
  }
}

/** Creates a garage and its owner. */
export async function registerGarage(db, config, { garage_name, name, email, password }) {
  const password_hash = await hashPassword(password, config);
  return db.transaction(async (trx) => {
    await assertEmailFree(trx, email);
    const [{ id: garage_id }] = await trx('garages')
      .insert({ name: garage_name, created_at: now() })
      .returning('id');
    await trx('garages').where({ id: garage_id }).update({ org_id: garage_id });
    const [{ id }] = await trx('users')
      .insert({ garage_id, name, email, password_hash, role: 'owner', created_at: now() })
      .returning('id');
    return { id, garage_id };
  });
}

let placeholderHash;

export async function verifyLogin(db, config, { email, password }) {
  const user = await db('users').where({ email }).first();
  // Compare against a placeholder for unknown emails, so response time does
  // not reveal which addresses have accounts.
  placeholderHash ??= await hashPassword(randomBytes(16).toString('hex'), config);
  const matches = await bcrypt.compare(password, user?.password_hash ?? placeholderHash);
  if (!user || !matches || !user.active) {
    throw new AppError(401, 'bad_login', 'Email or password is incorrect');
  }
  return user;
}

export async function createSession(db, config, userId) {
  await db('sessions').where('expires_at', '<', now()).delete();
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionDays * 24 * 60 * 60 * 1000);
  await db('sessions').insert({
    token_hash: hashToken(token),
    user_id: userId,
    expires_at: expires.toISOString(),
  });
  return { token, expires };
}

export async function findSessionUser(db, token) {
  if (typeof token !== 'string' || !token) return undefined;
  const user = await db('sessions')
    .join('users', 'users.id', 'sessions.user_id')
    .join('garages as home', 'home.id', 'users.garage_id')
    .leftJoin('garages as branch', 'branch.id', 'sessions.garage_id')
    .where({ token_hash: hashToken(token), 'users.active': true })
    .where('expires_at', '>', now())
    .first(
      'users.id', 'users.role', 'users.garage_id as home_id', 'home.org_id as home_org',
      'branch.id as branch_id', 'branch.org_id as branch_org'
    );
  if (!user) return undefined;
  // Checked on every request, so someone who stops being an owner loses the other branches.
  const visiting = user.role === 'owner' && user.branch_id && user.branch_org === user.home_org;
  return {
    id: user.id,
    role: user.role,
    home_garage_id: user.home_id,
    garage_id: visiting ? user.branch_id : user.home_id,
  };
}

/** Makes this session work in another branch. The caller checks it is allowed. */
export const switchBranch = (db, token, garageId) =>
  db('sessions').where({ token_hash: hashToken(token) }).update({ garage_id: garageId });

export async function endSession(db, token) {
  if (typeof token === 'string') {
    await db('sessions').where({ token_hash: hashToken(token) }).delete();
  }
}

/** Signs a user out everywhere and cancels any reset link they were sent. */
export async function revokeAccess(db, userId) {
  await db('sessions').where({ user_id: userId }).delete();
  await db('password_resets').where({ user_id: userId }).delete();
}
