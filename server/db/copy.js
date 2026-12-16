// Backs up, restores or moves a garage's data:  npm run db:copy -- <from> <to>
// Each side is a SQLite file path or a postgres:// address. The destination must be empty.
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { copyData } from './copy-data.js';
import { createDb } from './index.js';

const [source, target] = process.argv.slice(2);
const isFile = (name) => !/^postgres(ql)?:/.test(name);
if (!source || !target) throw new Error('Use: npm run db:copy -- <from> <to>');
if (isFile(source) && !existsSync(source)) throw new Error(`No database at ${source}`);

const from = createDb(source);
const to = createDb(target);
try {
  await from.migrate.latest();
  await to.migrate.latest();
  const counts = await copyData(from, to);
  console.log(`Copied ${counts.garages} garage(s), ${counts.customers} customers and ${counts.bills} bills.`);
} finally {
  await from.destroy();
  await to.destroy();
}
