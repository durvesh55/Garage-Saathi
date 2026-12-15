import { useState } from 'preact/hooks';
import { Icon } from './icons.jsx';

/** Remembers the sort order. "-name" means largest or latest first. */
export function useSort(initial, onChange = () => {}) {
  const [sort, setSort] = useState(initial);
  const change = (next) => { setSort(next); onChange(); };
  return [sort, change];
}

/**
 * columns: [{ key, label, show(row), sort?, descFirst?, numeric?, nowrap?, phone }]
 * `phone` places the cell on small screens: title, end, lead, meta, foot, act or off.
 * The title cell links the whole row when `href` is given.
 */
export function DataTable({ label, columns, rows, href, sort, onSort }) {
  const sortable = onSort ? columns.filter((c) => c.sort) : [];
  const flip = (column) => {
    if (sort === column.sort) return `-${column.sort}`;
    if (sort === `-${column.sort}`) return column.sort;
    return column.descFirst ? `-${column.sort}` : column.sort;
  };
  const direction = (column) =>
    !sort || !column.sort ? undefined
    : sort === column.sort ? 'ascending'
    : sort === `-${column.sort}` ? 'descending' : undefined;

  return (
    <>
      {sortable.length > 0 && (
        <select
          class="sort-select" aria-label="Sort by" value={sort}
          onChange={(e) => onSort(e.currentTarget.value)}
        >
          <option value="">Sort: newest first</option>
          {sortable.map((c) => {
            const value = c.descFirst ? `-${c.sort}` : c.sort;
            return <option key={value} value={value}>Sort: {c.label}{c.descFirst ? ', highest first' : ''}</option>;
          })}
        </select>
      )}
      <div class="card data">
        <div class="table">
          <table role="table" aria-label={label}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} scope="col" class={c.numeric ? 'num' : undefined} aria-sort={direction(c)}>
                    {c.sort && onSort ? (
                      <button onClick={() => onSort(flip(c))}>
                        {c.label}<Icon name={direction(c) === 'descending' ? 'down' : direction(c) ? 'up' : 'sort'} />
                      </button>
                    ) : c.label || <span class="hide">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            {/* Roles are repeated because phones show rows as blocks, which drops them. */}
            <tbody role="rowgroup">
              {rows.map((row) => (
                <tr key={row.id} role="row">
                  {columns.map((c) => (
                    <td key={c.key} role="cell" class={`${c.phone ?? 'meta'}${c.numeric ? ' num' : ''}${c.nowrap ? ' nowrap' : ''}`}>
                      {c.phone === 'title' && href
                        ? <a class="row-link" href={href(row)}>{c.show(row)}</a>
                        : c.show(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
