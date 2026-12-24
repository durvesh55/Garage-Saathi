import bcrypt from 'bcryptjs';
import { AppError, conflict, invalidField } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import {
  assertNotLocked, hashPassword, logAuth, recordFailure, recordSuccess, revokeAccess,
} from './service.js';

// Signing in and resetting a password with a code sent on WhatsApp. Codes go only to a number
// its owner has confirmed with an earlier code, so a mistyped number cannot open an account.

// The same words for a wrong code and a locked account, so a reply never shows that a number
// has an account behind it.
const BAD_CODE = 'That code did not work. Check it, or ask for a new one. After several wrong tries, wait 15 minutes.';

/** Sends a code if the number belongs to an active account. Says nothing either way. */
export async function sendSignInCode(db, otp, phone) {
  const user = await db('users').where({ phone, active: true }).first('id');
  if (user) await otp.send(phone);
}

/**
 * Checks a sign-in or reset code. Wrong codes count towards the same lock as wrong passwords,
 * so codes cannot be guessed faster than passwords. Returns the user.
 */
async function checkCode(db, config, otp, { phone, code }, ip) {
  const reject = () => new AppError(401, 'bad_code', BAD_CODE, { code: BAD_CODE });
  // Asked first and for every number, locked or unknown too, so timing shows nothing.
  // OpenWA-OTP allows 5 tries for each code, which caps guesses sent all at once.
  const right = await otp.check(phone, code);
  // Read after the check, so a lock set by a guess finishing meanwhile counts.
  const user = await db('users').where({ phone }).first();
  if (user?.locked_until && user.locked_until > now()) throw reject();
  if (!user || !right || !user.active) {
    await recordFailure(db, config, user, user?.email ?? null, ip);
    throw reject();
  }
  return user;
}

export async function signInWithCode(db, config, otp, input, ip = null) {
  const user = await checkCode(db, config, otp, input, ip);
  await recordSuccess(db, user, ip);
  return user;
}

/** Sets a new password and signs the person out everywhere, like an emailed reset link. */
export async function resetWithCode(db, config, otp, { password, ...input }, ip = null) {
  const user = await checkCode(db, config, otp, input, ip);
  const password_hash = await hashPassword(password, config);
  await db.transaction(async (trx) => {
    await trx('users').where({ id: user.id })
      .update({ password_hash, failed_logins: 0, locked_until: null });
    await revokeAccess(trx, user.id);
    await logAuth(trx, { userId: user.id, email: user.email, event: 'password_reset_code', ip });
  });
}

const TAKEN = 'That WhatsApp number is already linked to another account';
const takenByOther = (db, userId, phone) =>
  db('users').where({ phone }).whereNot({ id: userId }).first('id');

/**
 * A linked number can sign in, so linking one needs the password too: someone who finds a
 * phone left signed in cannot add a way back in for themselves. Wrong passwords count
 * towards the usual lock.
 */
async function checkPassword(db, config, userId, password, ip) {
  const user = await db('users').where({ id: userId }).first();
  assertNotLocked(config, user);
  if (!(await bcrypt.compare(password, user.password_hash))) {
    await recordFailure(db, config, user, user.email, ip);
    throw invalidField('password', 'is wrong');
  }
  return user;
}

/** Sends a code to a number someone signed in wants to link to their account. */
export async function sendLinkCode(db, config, otp, userId, { phone, password }, ip = null) {
  await checkPassword(db, config, userId, password, ip);
  // Whether the number is taken is only said once the code proves it is theirs.
  await otp.send(phone);
}

export async function linkPhone(db, config, otp, userId, { phone, code, password }, ip = null) {
  const user = await checkPassword(db, config, userId, password, ip);
  if (!(await otp.check(phone, code))) throw invalidField('code', BAD_CODE);
  if (await takenByOther(db, userId, phone)) throw conflict(TAKEN);
  let changed;
  try {
    // Only if the password checked above is still the account's: a reset at the same moment wins.
    changed = await db('users')
      .where({ id: userId, password_hash: user.password_hash, active: true })
      .update({ phone });
  } catch (error) {
    // Someone else linked the same number at the same moment.
    if (await takenByOther(db, userId, phone)) throw conflict(TAKEN);
    throw error;
  }
  if (!changed) throw invalidField('password', 'is wrong');
  await logAuth(db, { userId, email: user.email, event: 'phone_linked', ip });
}

export async function unlinkPhone(db, userId, ip = null) {
  await db('users').where({ id: userId }).update({ phone: null });
  await logAuth(db, { userId, event: 'phone_removed', ip });
}
