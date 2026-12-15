import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { createMailer } from './lib/mailer.js';
import { requireUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { authRoutes } from './modules/auth/routes.js';
import { billRoutes } from './modules/bills/routes.js';
import { getBillByToken, sendPdf } from './modules/bills/sharing.js';
import { customerRoutes, vehicleRoutes } from './modules/customers/routes.js';
import { dashboardRoutes } from './modules/dashboard/routes.js';
import { itemRoutes } from './modules/items/routes.js';
import { reportRoutes } from './modules/reports/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';
import { userRoutes } from './modules/users/routes.js';
import { createWhatsAppSender } from './whatsapp/index.js';

const WEB_DIST = fileURLToPath(new URL('../web/dist', import.meta.url));

export function createApp({ db, config, mailer = createMailer(config) }) {
  const sender = createWhatsAppSender(config.whatsapp);
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: {
      // Upgrading to HTTPS would break opening the app from a phone over Wi-Fi.
      directives: { upgradeInsecureRequests: config.production ? [] : null },
    },
  }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes({ db, config, mailer }));

  const signedIn = requireUser(db);
  app.use('/api/users', signedIn, userRoutes({ db, config }));
  app.use('/api/settings', signedIn, settingsRoutes({ db, config }));
  app.use('/api/items', signedIn, itemRoutes({ db, config }));
  app.use('/api/customers', signedIn, customerRoutes({ db }));
  app.use('/api/vehicles', signedIn, vehicleRoutes({ db }));
  app.use('/api/bills', signedIn, billRoutes({ db, config, sender }));
  app.use('/api/dashboard', signedIn, dashboardRoutes({ db }));
  app.use('/api/reports', signedIn, reportRoutes({ db }));

  // The link customers get, which works without signing in.
  app.get('/b/:token', async (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    await sendPdf(res, await getBillByToken(db, req.params.token));
  });
  app.use(express.static(WEB_DIST)); // created by `npm run build`
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
