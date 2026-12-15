export const now = () => new Date().toISOString();

/** Case-insensitive "contains" over several columns, for SQLite and PostgreSQL. */
export function whereContains(query, columns, term) {
  if (!term) return query;
  const pattern = `%${term.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
  return query.where((group) => {
    for (const column of columns) {
      group.orWhereRaw("lower(??) LIKE ? ESCAPE '\\'", [column, pattern]);
    }
  });
}

export async function paginate(query, { page, limit }, orderBy) {
  const [{ total }] = await query.clone().count({ total: '*' });
  const rows = await query
    .clone()
    .select('*')
    .orderBy(orderBy)
    .limit(limit)
    .offset((page - 1) * limit);
  return { rows, total: Number(total), page, limit };
}

/** Turns "name" or "-name" into an order, with the newest first among equals. */
export function orderFrom(sort, fallback) {
  if (!sort) return fallback;
  const order = sort.startsWith('-') ? 'desc' : 'asc';
  return [{ column: sort.replace('-', ''), order }, { column: 'id', order: 'desc' }];
}

/** PostgreSQL returns SUM and COUNT as text, so convert the named columns. */
export function toNumbers(row, columns) {
  const result = { ...row };
  for (const column of columns) result[column] = Number(row[column] ?? 0);
  return result;
}
