import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { PASSWORD } from './db/demo.js';
import { createMailer } from './lib/mailer.js';
import { requireUser } from './middleware/auth.js';
import { apiLimiter, heavyLimiter, publicLimiter } from './middleware/limits.js';
import { sameOriginOnly } from './middleware/origin.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { createAssistant } from './modules/assistant/service.js';
import { assistantRoutes } from './modules/assistant/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { billRoutes } from './modules/bills/routes.js';
import { getBillByToken, sendPdf } from './modules/bills/sharing.js';
import { branchRoutes } from './modules/branches/routes.js';
import { customerRoutes, vehicleRoutes } from './modules/customers/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { itemRoutes } from './modules/items/routes.js';
import { jobRoutes } from './modules/jobs/routes.js';
import { cashbookRoutes } from './modules/money/routes.js';
import { appointmentRoutes } from './modules/appointments/routes.js';
import { orderRoutes, purchaseRoutes, supplierRoutes } from './modules/purchases/routes.js';
import { reminderRoutes } from './modules/reminders/routes.js';
import { publicRoutes } from './modules/public/routes.js';
import { reportRoutes } from './modules/reports/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { createWhatsAppSender } from './whatsapp/index.js';
import { createOtpClient } from './whatsapp/otpClient.js';

const WEB_DIST = fileURLToPath(new URL('../web/dist', import.meta.url));

/**
 * `keepAlive(promise)` is told about work that goes on after a reply. Hosts that pause the app
 * once it has replied, such as Vercel, need it to know when they may.
 */
export function createApp({
  db, config, mailer = createMailer(config), assistant = createAssistant(config),
  otp = createOtpClient(config.otp), keepAlive = () => {},
}) {
  const sender = createWhatsAppSender(config.whatsapp);
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: {
      // Upgrading to HTTPS would break opening the app from a phone over Wi-Fi.
      directives: { upgradeInsecureRequests: config.production ? [] : null },
    },
  }));
  // Photos are bigger than other requests. This runs first, so the small limit below skips them.
  app.use('/api/jobs/:id/photos', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  app.use('/api', sameOriginOnly(config));

  // In demo mode the sign-in page offers the demo owner's login.
  const demo = config.demo ? { email: 'owner@example.com', password: PASSWORD } : null;
  app.get('/api/health', (req, res) => res.json({ ok: true, demo, whatsapp_login: Boolean(otp) }));
  app.use('/api/auth', authRoutes({ db, config, mailer, otp, keepAlive }));

  const publicLimit = publicLimiter(config); // one count for every link customers open
  app.use('/api/public', publicRoutes({ db, config, publicLimit }));

  const signedIn = [requireUser(db), apiLimiter(config)];
  const heavy = heavyLimiter(config);
  app.use('/api/users', ...signedIn, userRoutes({ db, config }));
  app.use('/api/settings', ...signedIn, settingsRoutes({ db, config, whatsappLogin: Boolean(otp) }));
  app.use('/api/items', ...signedIn, itemRoutes({ db, config }));
  app.use('/api/customers', ...signedIn, customerRoutes({ db }));
  app.use('/api/vehicles', ...signedIn, vehicleRoutes({ db }));
  app.use('/api/bills', ...signedIn, billRoutes({ db, config, sender, heavy }));
  app.use('/api/jobs', ...signedIn, jobRoutes({ db, config, sender }));
  app.use('/api/branches', ...signedIn, branchRoutes({ db }));
  app.use('/api/assistant', ...signedIn, assistantRoutes({ db, config, assistant }));
  app.use('/api/dashboard', ...signedIn, dashboardRoutes({ db }));
  app.use('/api/cashbook', ...signedIn, cashbookRoutes({ db }));
  app.use('/api/suppliers', ...signedIn, supplierRoutes({ db }));
  app.use('/api/purchases', ...signedIn, purchaseRoutes({ db }));
  app.use('/api/orders', ...signedIn, orderRoutes({ db }));
  app.use('/api/appointments', ...signedIn, appointmentRoutes({ db }));
  app.use('/api/reminders', ...signedIn, reminderRoutes({ db, config, sender }));
  app.use('/api/reports', ...signedIn, reportRoutes({ db, heavy }));

  // The link customers get, which works without signing in.
  app.get('/b/:token', publicLimit, async (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    const { garageId, bill } = await getBillByToken(db, config, req.params.token);
    await sendPdf(res, db, garageId, bill);
  });
  app.use('/assets', express.static(`${WEB_DIST}/assets`, { immutable: true, maxAge: '1y' }));
  app.use(express.static(WEB_DIST)); // created by `npm run build`
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
