import { AppError } from '../lib/errors.js';
import { findSessionUser, SESSION_COOKIE } from '../modules/auth/service.js';

/** Sets req.ctx = { garageId, homeGarageId, userId, role } or responds 401. */
export const requireUser = (db) => async (req, res, next) => {
  const user = await findSessionUser(db, req.cookies[SESSION_COOKIE]);
  if (!user) throw new AppError(401, 'not_signed_in', 'Please sign in');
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
