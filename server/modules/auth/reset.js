import { randomBytes } from 'node:crypto';
import { invalid } from '../../lib/errors.js';
import { now } from '../../lib/query.js';
import { hashPassword, hashToken, logAuth, revokeAccess } from './service.js';

const VALID_MINUTES = 60;
const RESEND_MINUTES = 2; // stops someone flooding an inbox

const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

/** Makes a one-time link, replacing any earlier one. Returns null if there is no such account. */
export async function createResetLink(db, baseUrl, email, { resendAfter = 0 } = {}) {
  return db.transaction(async (trx) => {
    const user = await trx('users').where({ email, active: true }).first('id', 'name');
    if (!user) return null;
    const recent = await trx('password_resets')
      .where({ user_id: user.id })
      .where('created_at', '>', minutesFromNow(-resendAfter))
      .first('user_id');
    if (recent) return null;

    const token = randomBytes(32).toString('base64url');
    await trx('password_resets').where({ user_id: user.id }).delete();
    await trx('password_resets').insert({
      token_hash: hashToken(token),
      user_id: user.id,
      created_at: now(),
      expires_at: minutesFromNow(VALID_MINUTES),
    });
    // Browsers never send the part after # to a server, so it stays out of logs.
    return { name: user.name, url: `${baseUrl}/#/reset/${token}` };
  });
}

export async function emailResetLink(db, config, mailer, email) {
  const link = await createResetLink(db, config.publicBaseUrl, email, { resendAfter: RESEND_MINUTES });
  if (!link) return;
  await mailer.send({
    to: email,
    subject: 'Reset your Garage Saathi password',
    text: [
      `Hello ${link.name},`,
      `Open this link to choose a new password. It works once, for ${VALID_MINUTES} minutes.`,
      link.url,
      'If you did not ask for this, ignore this email. Your password has not changed.',
    ].join('\n\n'),
  });
}

export async function resetPassword(db, config, { token, password }, ip = null) {
  const valid = (query) =>
    query('password_resets')
      .join('users', 'users.id', 'password_resets.user_id')
      .where({ token_hash: hashToken(token), 'users.active': true })
      .where('expires_at', '>', now())
      .first('users.id');
  const reject = () => invalid('This link has expired or was already used. Ask for a new one.');

  // Checked before hashing, which is slow, so bad links cost little.
  if (!(await valid(db))) throw reject();
  const password_hash = await hashPassword(password, config);
  await db.transaction(async (trx) => {
    const user = await valid(trx);
    if (!user) throw reject();
    // Whoever had the account may have linked their own number, so it goes too.
    await trx('users').where({ id: user.id }).update({ password_hash, phone: null });
    await revokeAccess(trx, user.id);
    await logAuth(trx, { userId: user.id, event: 'password_reset', ip });
  });
}
