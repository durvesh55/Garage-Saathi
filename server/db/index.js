import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';

const migrations = {
  directory: fileURLToPath(new URL('./migrations', import.meta.url)),
};

export function createDb(databaseUrl) {
  if (/^postgres(ql)?:/.test(databaseUrl)) {
    // No idle connections are held, so a serverless host does not run the database out of them.
    return knex({ client: 'pg', connection: databaseUrl, pool: { min: 0, max: 10 }, migrations });
  }
  const inMemory = databaseUrl === ':memory:';
  const filename = inMemory ? databaseUrl : resolve(databaseUrl);
  if (!inMemory) mkdirSync(dirname(filename), { recursive: true });

  return knex({
    client: 'better-sqlite3',
    connection: { filename },
    useNullAsDefault: true,
    migrations,
    // One connection, so transactions run one at a time. Code inside a
    // transaction must only use `trx`, or it will wait for itself forever.
    pool: {
      min: 1,
      max: 1,
      afterCreate(connection, done) {
        connection.pragma('foreign_keys = ON');
        if (!inMemory) connection.pragma('journal_mode = WAL');
        done(null, connection);
      },
    },
  });
}
