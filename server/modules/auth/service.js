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

const LOG_DAYS = 90;
const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

/** Notes a sign-in event, for the owner to look back on. Entries older than 90 days go. */
export async function logAuth(db, { userId = null, email = null, event, ip = null }) {
  await db('auth_log').insert({ user_id: userId, email, event, ip, created_at: now() });
  if (event === 'login_ok') {
    await db('auth_log').where('created_at', '<', minutesFromNow(-LOG_DAYS * 24 * 60)).delete();
  }
}

/** Counts a failed sign-in, by password or WhatsApp code, and locks the account after too many. */
export async function recordFailure(db, config, user, email, ip) {
  if (!user) return logAuth(db, { email, event: 'login_failed', ip });
  await db('users').where({ id: user.id }).increment('failed_logins', 1);
  const { failed_logins } = await db('users').where({ id: user.id }).first('failed_logins');
  if (failed_logins < config.accountLockAfter) {
    return logAuth(db, { userId: user.id, email, event: 'login_failed', ip });
  }
  // Locks the account for a while, whoever is trying, so guessing passwords gets slow.
  await db('users').where({ id: user.id }).update({
    failed_logins: 0, locked_until: minutesFromNow(config.accountLockMinutes),
  });
  return logAuth(db, { userId: user.id, email, event: 'locked', ip });
}

export function assertNotLocked(config, user) {
  if (user?.locked_until && user.locked_until > now()) {
    throw new AppError(
      429, 'account_locked', `Too many wrong tries. Try again in ${config.accountLockMinutes} minutes.`
    );
  }
}

/** Clears the count of failed tries and notes the sign-in. */
export async function recordSuccess(db, user, ip) {
  if (user.failed_logins || user.locked_until) {
    await db('users').where({ id: user.id }).update({ failed_logins: 0, locked_until: null });
  }
  await logAuth(db, { userId: user.id, email: user.email, event: 'login_ok', ip });
}

export async function verifyLogin(db, config, { email, password }, ip = null) {
  const user = await db('users').where({ email }).first();
  assertNotLocked(config, user);
  // Compare against a placeholder for unknown emails, so response time does
  // not reveal which addresses have accounts.
  placeholderHash ??= await hashPassword(randomBytes(16).toString('hex'), config);
  const matches = await bcrypt.compare(password, user?.password_hash ?? placeholderHash);
  if (!user || !matches || !user.active) {
    await recordFailure(db, config, user, email, ip);
    throw new AppError(401, 'bad_login', 'Email or password is incorrect');
  }
  await recordSuccess(db, user, ip);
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
