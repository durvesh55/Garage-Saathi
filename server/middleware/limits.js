import { rateLimit } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';

const MINUTE = 60_000;

export function limiter({ windowMs, limit, message, key }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(key && { keyGenerator: key }),
    handler: (req, res, next) => next(new AppError(429, 'too_many_requests', message)),
  });
}

// These counters live in this server's memory. With several servers each one counts alone,
// so a shared store (Redis, or the database) is needed before running more than one.

/** What customers can open from their links, counted for each visitor's address. */
export const publicLimiter = (config) => limiter({
  windowMs: 15 * MINUTE,
  limit: config.publicRequestsPer15Min,
  message: 'Too many requests. Try again in a few minutes.',
});

const person = (req) => `user-${req.ctx.userId}`;

/** Every signed-in request, counted for each person. Mount it after the sign-in check. */
export const apiLimiter = (config) => limiter({
  windowMs: MINUTE,
  limit: config.apiRequestsPerMinute,
  key: person,
  message: 'You are making requests too fast. Wait a moment and try again.',
});

/** Reports, exports and PDFs, which cost the server the most. */
export const heavyLimiter = (config) => limiter({
  windowMs: MINUTE,
  limit: config.heavyRequestsPerMinute,
  key: (req) => `heavy-${person(req)}`,
  message: 'Too many reports or PDFs in a minute. Wait a moment and try again.',
});
