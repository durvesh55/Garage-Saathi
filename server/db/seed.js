// Loads the demo garage into the database from DATABASE_URL. Add --history for six weeks
// of sample bills, which fills the charts.
import 'dotenv/config';
import { loadConfig } from '../config.js';
import { loadDemo, PASSWORD } from './demo.js';
import { createDb } from './index.js';

const config = loadConfig();
if (config.production) throw new Error('Refusing to load demo accounts in production');

const db = createDb(config.databaseUrl);
try {
  await db.migrate.latest();
  if (await loadDemo(db, config, { history: process.argv.includes('--history') })) {
    console.log(`Demo garage loaded. Password for every account: ${PASSWORD}`);
    console.log('  owner@example.com  manager@example.com  technician@example.com');
  } else {
    console.log('Demo data is already loaded');
  }
} finally {
  await db.destroy();
}
