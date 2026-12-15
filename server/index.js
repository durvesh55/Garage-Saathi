import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/index.js';

const config = loadConfig();
const db = createDb(config.databaseUrl);
await db.migrate.latest();

const server = createApp({ db, config }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Garage Saathi API on http://localhost:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => db.destroy()));
}
