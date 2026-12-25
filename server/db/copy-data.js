// Every table with lasting data, ordered so that rows come after the rows they point to.
export const TABLES = [
  'garages', 'users', 'items', 'customers', 'vehicles', 'bills', 'bill_lines', 'payments',
  'bill_counters', 'stock_movements', 'bill_audit_log', 'jobs', 'job_events', 'reminder_log',
  'auth_log', 'suppliers', 'purchases', 'cash_entries', 'job_advances', 'job_photos',
  'purchase_orders', 'appointments', 'feedback', 'saved_entries',
];
/** Sign-ins and reset links are left behind. People simply sign in again. */
export const NOT_COPIED = ['sessions', 'password_resets'];

const BATCH = 50;

/**
 * Copies everything from one database into an empty one, keeping the same IDs. Both must be at
 * the latest migration. Either can be SQLite or PostgreSQL.
 */
export async function copyData(from, to) {
  const { total } = await to('garages').count({ total: '*' }).first();
  if (Number(total)) throw new Error('The destination already has data, so nothing was copied');

  const counts = {};
  await to.transaction(async (trx) => {
    for (const table of TABLES) {
      const rows = await from(table).select('*');
      for (let i = 0; i < rows.length; i += BATCH) await trx(table).insert(rows.slice(i, i + BATCH));
      counts[table] = rows.length;
      // PostgreSQL numbers new rows from a counter, which has to move past the copied IDs.
      if (trx.client.config.client === 'pg' && rows[0]?.id !== undefined) {
        await trx.raw('SELECT setval(pg_get_serial_sequence(?, ?), (SELECT MAX(id) FROM ??))', [table, 'id', table]);
      }
    }
  });
  return counts;
}
