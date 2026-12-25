import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { mobile, parse, text } from '../../lib/validate.js';
import { requireUser } from '../../middleware/auth.js';
import { getUser } from '../users/service.js';
import { emailResetLink, resetPassword } from './reset.js';
import {
  createSession, endSession, registerGarage, SESSION_COOKIE, verifyLogin,
} from './service.js';
import {
  linkPhone, resetWithCode, sendLinkCode, sendSignInCode, signInWithCode, unlinkPhone,
} from './whatsapp.js';
// Easy-to-guess passwords that are long enough to pass the length rule.
const COMMON_PASSWORDS = new Set([
  'password12', 'password123', 'password1234', '1234567890', '0123456789', 'qwertyuiop', 'qwerty12345',
  'iloveyou123', 'admin12345', 'welcome123', 'letmein1234', 'abc1234567', 'garage1234', 'garagesaathi',
]);

export const email = z.string().trim().toLowerCase().pipe(z.email('must be a valid email'));
export const password = z
  .string()
  .min(10, 'must be at least 10 characters')
  // bcrypt ignores everything after 72 bytes.
  .refine((value) => Buffer.byteLength(value) <= 72, 'is too long')
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()) && new Set(value).size > 3, 'is too easy to guess');

const registerSchema = z.strictObject({ garage_name: text(), name: text(), email, password });
const forgotSchema = z.strictObject({ email });
const resetSchema = z.strictObject({ token: text(100), password });
const loginSchema = z.strictObject({ email, password: z.string().min(1, 'is required').max(200) });
const code = z.string().trim().regex(/^\d{4,8}$/, 'must be the number sent on WhatsApp');
const phoneSchema = z.strictObject({ phone: mobile });
const codeSchema = z.strictObject({ phone: mobile, code });
const currentPassword = z.string().min(1, 'is required').max(200);
const linkSendSchema = z.strictObject({ phone: mobile, password: currentPassword });
const linkSchema = z.strictObject({ phone: mobile, code, password: currentPassword });
const codeResetSchema = z.strictObject({ phone: mobile, code, password });

export function authRoutes({ db, config, mailer, otp, keepAlive }) {
  const router = Router();
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };

  const limit = (options) => rateLimit({
    windowMs: 15 * 60 * 1000,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_attempts', 'Too many attempts. Try again in 15 minutes.')),
    ...options,
  });
  const limiter = limit({ limit: config.loginAttemptsPer15Min, skipSuccessfulRequests: true });
  const forgotLimiter = limit({ limit: config.resetRequestsPer15Min });
  // Counts every sign-up, successful or not, so one address cannot create garages in bulk.
  const signupLimiter = limit({ limit: config.signupsPerHour, windowMs: 60 * 60 * 1000 });

  async function signIn(res, user, status) {
    const { token, expires } = await createSession(db, config, user.id);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, expires });
    res.status(status).json({ user: await getUser(db, user.garage_id, user.id) });
  }

  router.post('/register', limiter, signupLimiter, async (req, res) => {
    if (!config.allowSignup) {
      throw new AppError(403, 'signup_closed', 'New garage registration is closed');
    }
    const input = parse(registerSchema, req.body);
    await signIn(res, await registerGarage(db, config, input), 201);
  });

  router.post('/login', limiter, async (req, res) => {
    const input = parse(loginSchema, req.body);
    await signIn(res, await verifyLogin(db, config, input, req.ip), 200);
  });

  router.post('/forgot', forgotLimiter, async (req, res) => {
    const input = parse(forgotSchema, req.body);
    if (!mailer) {
      throw new AppError(
        503, 'email_not_set_up', 'Reset emails are not set up. Ask whoever runs this app for a reset link.'
      );
    }
    // Reply without waiting, so neither the answer nor its timing shows whether the account exists.
    // keepAlive comes first, because the host may pause the app the moment it replies.
    keepAlive(emailResetLink(db, config, mailer, input.email).catch((error) =>
      console.error('Could not send a password reset email:', error.message)
    ));
    res.status(202).json({ ok: true });
  });

  router.post('/reset', limiter, async (req, res) => {
    await resetPassword(db, config, parse(resetSchema, req.body), req.ip);
    res.status(204).end();
  });

  // WhatsApp codes, through the OpenWA-OTP server in config.otp.
  const needOtp = (req, res, next) => {
    if (!otp) throw new AppError(503, 'whatsapp_not_set_up', 'WhatsApp codes are not set up on this server.');
    next();
  };

  router.post('/code/send', needOtp, forgotLimiter, async (req, res) => {
    const { phone } = parse(phoneSchema, req.body);
    // Reply without waiting, so neither the answer nor its timing shows whether the number has an account.
    keepAlive(sendSignInCode(db, otp, phone).catch((error) =>
      console.error('Could not send a WhatsApp sign-in code:', error.message)
    ));
    res.status(202).json({ ok: true });
  });

  router.post('/code/login', needOtp, limiter, async (req, res) => {
    const user = await signInWithCode(db, config, otp, parse(codeSchema, req.body), req.ip);
    await signIn(res, user, 200);
  });

  router.post('/code/reset', needOtp, limiter, async (req, res) => {
    await resetWithCode(db, config, otp, parse(codeResetSchema, req.body), req.ip);
    res.status(204).end();
  });

  // Linking a WhatsApp number to the signed-in person's own account.
  router.post('/phone/send', needOtp, requireUser(db), forgotLimiter, async (req, res) => {
    await sendLinkCode(db, config, otp, req.ctx.userId, parse(linkSendSchema, req.body), req.ip);
    res.status(204).end();
  });

  router.post('/phone', needOtp, requireUser(db), limiter, async (req, res) => {
    await linkPhone(db, config, otp, req.ctx.userId, parse(linkSchema, req.body), req.ip);
    res.json({ user: await getUser(db, req.ctx.homeGarageId, req.ctx.userId) });
  });

  router.delete('/phone', requireUser(db), async (req, res) => {
    await unlinkPhone(db, req.ctx.userId, req.ip);
    res.json({ user: await getUser(db, req.ctx.homeGarageId, req.ctx.userId) });
  });

  router.post('/logout', async (req, res) => {
    await endSession(db, req.cookies[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, cookieOptions).status(204).end();
  });

  router.get('/me', requireUser(db), async (req, res) => {
    res.json({ user: await getUser(db, req.ctx.homeGarageId, req.ctx.userId) });
  });

  return router;
}
