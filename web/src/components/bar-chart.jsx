import { useEffect, useRef, useState } from 'preact/hooks';
import { money, showDate } from '../lib/format.js';

const H = 220;
const LEFT = 56;
const BOTTOM = 26;
const TOP = 10;

/** Round steps that split the axis into at most four parts, in paise. */
function axis(largest) {
  const max = Math.max(largest, 10_000); // an empty fortnight still gets a scale
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= max / 4);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
const short = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const dayLabel = (date) => showDate(date).replace(/ \d{4}$/, '');

/** Daily totals. rows: [{ date, billed, collected }] */
export function BarChart({ rows }) {
  const [active, setActive] = useState(null);
  // Drawn at its real width, so labels stay readable on phones.
  const [W, setWidth] = useState(640);
  const box = useRef();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const ticks = axis(Math.max(...rows.map((r) => r.billed)));
  const slot = (W - LEFT) / rows.length;
  const width = Math.min(24, slot * 0.6);
  const y = (value) => TOP + (H - TOP - BOTTOM) * (1 - value / ticks.at(-1));
  const center = (i) => LEFT + slot * (i + 0.5);
  const shown = rows[active];

  return (
    <div>
      <div class="chart" ref={box} onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Billed each day, last ${rows.length} days`}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line class="grid" x1={LEFT} x2={W} y1={y(tick)} y2={y(tick)} />
              <text x={LEFT - 8} y={y(tick) + 4} text-anchor="end">₹{short.format(tick / 100)}</text>
            </g>
          ))}
          {rows.map((row, i) => {
            const left = center(i) - width / 2;
            const top = y(row.billed);
            const r = Math.min(4, y(0) - top);
            return (
              <g
                key={row.date} tabIndex="0" role="img" aria-label={`${dayLabel(row.date)}: ${money(row.billed)} billed`}
                onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}
                onBlur={() => setActive(null)} onClick={() => setActive(i)}
              >
                <rect class="hit" x={center(i) - slot / 2} y={TOP} width={slot} height={H - TOP - BOTTOM} />
                {row.billed > 0 && (
                  <path
                    class="bar"
                    d={`M${left} ${y(0)}V${top + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z`}
                  />
                )}
                {(rows.length - 1 - i) % (W < 420 ? 5 : 3) === 0 && (
                  <text x={center(i)} y={H - 6} text-anchor="middle">{i === rows.length - 1 ? 'Today' : dayLabel(row.date)}</text>
                )}
              </g>
            );
          })}
        </svg>
        {shown && (
          <div class="tip" style={{ left: `${Math.min(W - 80, Math.max(80, center(active)))}px` }}>
            <strong>{money(shown.billed)} billed</strong>
            <span>{money(shown.collected)} collected</span>
            <span>{showDate(shown.date)}</span>
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <div class="table" tabIndex="0" role="region" aria-label="Daily totals">
          <table>
            <thead>
              <tr><th scope="col">Date</th><th scope="col" class="num">Billed</th><th scope="col" class="num">Collected</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.date}>
                  <td>{showDate(row.date)}</td><td class="num">{money(row.billed)}</td><td class="num">{money(row.collected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
