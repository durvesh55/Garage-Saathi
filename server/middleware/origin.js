import { AppError } from '../lib/errors.js';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses changes that a browser sends from another website. Sign-in cookies are already
 * SameSite=Lax, so this is a second layer. Requests without an Origin header, such as from
 * scripts or the tests, are allowed, because only browsers can be tricked this way.
 */
export const sameOriginOnly = (config) => (req, res, next) => {
  if (READ_ONLY.has(req.method)) return next();
  const origin = req.get('origin');
  const refuse = () => next(new AppError(403, 'bad_origin', 'This request came from another website'));
  if (!origin) return req.get('sec-fetch-site') === 'cross-site' ? refuse() : next();

  let allowed = false;
  try {
    const { host, origin: clean } = new URL(origin);
    allowed = host === req.host || (config.publicBaseUrl && clean === new URL(config.publicBaseUrl).origin);
  } catch {
    // an Origin that is not a web address, such as "null"
  }
  return allowed ? next() : refuse();
};
