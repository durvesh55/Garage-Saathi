import { AppError } from '../lib/errors.js';

const send = (res, status, code, message, fields) =>
  res.status(status).json({ error: { code, message, fields } });

export const notFoundHandler = (req, res) => send(res, 404, 'not_found', 'No such endpoint');

// Express recognises error handlers by their four arguments.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) return send(res, err.status, err.code, err.message, err.fields);
  if (err.type === 'entity.parse.failed') {
    return send(res, 400, 'invalid_json', 'The request body is not valid JSON');
  }
  if (err.type === 'entity.too.large') {
    return send(res, 413, 'too_large', 'The request is too large');
  }
  console.error(err);
  send(res, 500, 'server_error', 'Something went wrong. Please try again.');
}
