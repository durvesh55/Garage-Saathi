// Prints a password reset link, for helping someone when email is not set up.
import 'dotenv/config';
import { loadConfig } from '../config.js';
import { createDb } from '../db/index.js';
import { createResetLink } from '../modules/auth/reset.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: npm run reset-link -- owner@example.com');
  process.exit(1);
}

const config = loadConfig();
const db = createDb(config.databaseUrl);
try {
  await db.migrate.latest();
  const baseUrl = config.publicBaseUrl ?? `http://localhost:${config.port}`;
  const link = await createResetLink(db, baseUrl, email);
  if (link) {
    console.log(`Reset link for ${link.name}. It works once, for 60 minutes:\n${link.url}`);
  } else {
    console.error(`No active account uses ${email}`);
    process.exitCode = 1;
  }
} finally {
  await db.destroy();
}
