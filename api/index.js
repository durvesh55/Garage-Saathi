// Runs the whole API as one Vercel function, with a demo garage in a temporary database.
// Vercel gives functions no permanent disk, so the data is rebuilt whenever the function starts
// cold, and anything added during a demo is lost then. To keep real data, use a host with a disk.
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { loadDemo } from '../server/db/demo.js';
import { createDb } from '../server/db/index.js';

const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const config = loadConfig({
  TRUST_PROXY: '1', // Vercel sits in front, and rate limits need the visitor's address
  PUBLIC_BASE_URL: site ? `https://${site}` : '',
  DEMO_MODE: 'true',
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL || process.env.DEMO_DB || '/tmp/garage-demo.sqlite',
});

async function start() {
  const db = createDb(config.databaseUrl);
  await db.migrate.latest();
  if (config.demo) await loadDemo(db, config, { history: true });
  return createApp({ db, config });
}

let starting;
export default async function handler(req, res) {
  try {
    starting ??= start().catch((error) => {
      starting = undefined; // try again on the next request
      throw error;
    });
    (await starting)(req, res);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: { code: 'server_error', message: 'The demo could not start. Try again in a moment.' } });
  }
}
