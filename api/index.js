// Runs the whole API as one Vercel function, with a demo garage in a temporary database.
// Vercel gives functions no permanent disk, so the data is rebuilt whenever the function starts
// cold, and anything added during a demo is lost then. To keep real data, use a host with a disk.
import { waitUntil } from '@vercel/functions';
import { createApp } from '../server/app.js';
import { loadDemoConfig } from '../server/config.js';
import { loadDemo } from '../server/db/demo.js';
import { createDb } from '../server/db/index.js';

// Demo mode only runs on the temporary database. With DATABASE_URL set this is a real deployment.
const config = loadDemoConfig(process.env);

async function start() {
  const db = createDb(config.databaseUrl);
  await db.migrate.latest();
  if (config.demo) await loadDemo(db, config, { history: true });
  return createApp({ db, config, keepAlive: waitUntil });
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
