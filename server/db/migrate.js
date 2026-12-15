import 'dotenv/config';
import { loadConfig } from '../config.js';
import { createDb } from './index.js';

const db = createDb(loadConfig().databaseUrl);
try {
  const [, applied] = await db.migrate.latest();
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
} finally {
  await db.destroy();
}
