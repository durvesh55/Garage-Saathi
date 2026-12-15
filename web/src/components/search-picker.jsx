import { useId, useState } from 'preact/hooks';
import { useDebounced, useLoad } from '../lib/hooks.js';

/**
 * A search box with a list of matches.
 * search(text) resolves to rows; option(row) renders one; onPick(row) is called
 * with the choice, after which the box clears. `extra` adds a last button.
 */
export function SearchPicker({ label, placeholder, search, option, onPick, extra }) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const query = useDebounced(text.trim());
  const { data, error } = useLoad(() => (open ? search(query) : Promise.resolve([])), [query, open]);
  const rows = data ?? [];
  // Enter must not pick from results that belong to older text.
  const settled = query === text.trim();

  const pick = (row) => {
    setText('');
    setOpen(false);
    setActive(0);
    onPick(row);
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') setOpen(false);
    if (event.key === 'ArrowDown') setActive((i) => Math.min(i + 1, rows.length - 1));
    if (event.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0));
    if (event.key === 'Enter' && open && settled && rows[active]) pick(rows[active]);
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) event.preventDefault();
  };

  return (
    <div class="picker field">
      <label for={id}>{label}</label>
      <input
        id={id} type="search" role="combobox" autocomplete="off" placeholder={placeholder}
        aria-expanded={open} aria-controls={`${id}-list`}
        aria-activedescendant={open && rows[active] ? `${id}-${active}` : undefined}
        value={text}
        onInput={(event) => { setText(event.currentTarget.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {open && (
        // Keeping the mouse press from blurring the box lets the click land.
        <div class="options" onMouseDown={(event) => event.preventDefault()}>
          <ul id={`${id}-list`} role="listbox" aria-label={label}>
            {rows.map((row, i) => (
              <li
                key={row.id} id={`${id}-${i}`} role="option" aria-selected={i === active}
                onClick={() => pick(row)}
              >
                {option(row)}
              </li>
            ))}
          </ul>
          {error && <p class="note bad">{error.message}</p>}
          {data && !rows.length && <p class="note">No matches</p>}
          {extra && (
            <button type="button" class="plain" onClick={() => { setOpen(false); setText(''); extra.onClick(text.trim()); }}>
              {extra.label(text.trim())}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
