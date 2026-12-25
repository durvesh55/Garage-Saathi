import { AppError } from '../lib/errors.js';
import { findSessionUser, SESSION_COOKIE } from '../modules/auth/service.js';

/**
 * Sets req.ctx = { garageId, homeGarageId, userId, role } or responds 401.
 *
 * The app sends X-Entry-Scope, the person and branch ("user:branch") it is showing. If another
 * tab has since changed either, the request is refused, so a page left open never saves into the
 * wrong branch or keeps one branch's records as another's.
 */
export const requireUser = (db) => async (req, res, next) => {
  const user = await findSessionUser(db, req.cookies[SESSION_COOKIE]);
  if (!user) throw new AppError(401, 'not_signed_in', 'Please sign in');
  const scope = req.get('x-entry-scope');
  if (scope && scope !== `${user.id}:${user.garage_id}`) {
    throw new AppError(409, 'wrong_scope', 'You have changed branch or account since this was made. Reload the page.');
  }
  req.ctx = {
    garageId: user.garage_id, homeGarageId: user.home_garage_id, userId: user.id, role: user.role,
  };
  next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.ctx.role)) {
    throw new AppError(403, 'not_allowed', 'Your role does not allow this');
  }
  next();
};

export const ownerOnly = requireRole('owner');
export const managers = requireRole('owner', 'manager');
