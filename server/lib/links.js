import { randomBytes } from 'node:crypto';
import { AppError } from './errors.js';

const DAY = 86_400_000;

export const newToken = () => randomBytes(24).toString('base64url');

/** True when a link made at `since` is older than PUBLIC_LINK_DAYS. Zero days means never. */
export const linkExpired = (config, since) =>
  config.publicLinkDays > 0 && Date.now() - Date.parse(since) > config.publicLinkDays * DAY;

export const expiredLink = () =>
  new AppError(410, 'link_expired', 'This link has expired. Ask the garage to send it again.');

/**
 * The token to put in a message. An expired link is replaced by a new one, so sending the
 * message again always gives the customer a working link. `fallback` is the column to use
 * for links made before the time was recorded.
 */
export async function tokenForSending(db, config, { table, garageId, id, fallback }) {
  const row = await db(table).where({ id, garage_id: garageId }).first('public_token', 'public_token_at', fallback);
  if (!linkExpired(config, row.public_token_at ?? row[fallback])) return row.public_token;
  const fresh = newToken();
  await db(table).where({ id, garage_id: garageId }).update({ public_token: fresh, public_token_at: new Date().toISOString() });
  return fresh;
}
