import { useEffect, useRef, useState } from 'preact/hooks';
import { money, showDate } from '../lib/format.js';

const H = 210;
const LEFT = 56;
const BOTTOM = 26;
const TOP = 8;
const SERIES = [['billed', 'Billed', 1], ['collected', 'Collected', 2]]; // key, label, colour

/** Round steps that split the axis into at most four parts, in paise. */
function axis(largest) {
  const max = Math.max(largest, 10_000); // an empty fortnight still gets a scale
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= max / 4);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}
const short = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const dayLabel = (date) => showDate(date).replace(/ \d{4}$/, '');

/** Billed and collected side by side for each day. rows: [{ date, billed, collected }] */
export function DailyChart({ rows }) {
  const [active, setActive] = useState(null);
  // Drawn at its real width, so labels stay readable on phones.
  const [W, setWidth] = useState(640);
  const box = useRef();
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const ticks = axis(Math.max(...rows.flatMap((r) => [r.billed, r.collected])));
  const slot = (W - LEFT) / rows.length;
  const width = Math.min(18, (slot - 6) / 2);
  const y = (value) => TOP + (H - TOP - BOTTOM) * (1 - value / ticks.at(-1));
  const center = (i) => LEFT + slot * (i + 0.5);
  const shown = rows[active];
  const bar = (value, left) => {
    const r = Math.min(4, width / 2, y(0) - y(value));
    return `M${left} ${y(0)}V${y(value) + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z`;
  };

  return (
    <div>
      <div class="legend" aria-hidden="true">
        {SERIES.map(([key, label, colour]) => <span key={key}><i class={`fill-${colour}`} />{label}</span>)}
      </div>
      <div class="chart" ref={box} onMouseLeave={() => setActive(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Billed and collected each day, last ${rows.length} days`}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line class="grid" x1={LEFT} x2={W} y1={y(tick)} y2={y(tick)} />
              <text x={LEFT - 8} y={y(tick) + 4} text-anchor="end">₹{short.format(tick / 100)}</text>
            </g>
          ))}
          {rows.map((row, i) => (
            <g
              key={row.date} tabIndex="0" role="img"
              aria-label={`${dayLabel(row.date)}: ${money(row.billed)} billed, ${money(row.collected)} collected`}
              onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}
              onBlur={() => setActive(null)} onClick={() => setActive(i)}
            >
              <rect class="hit" x={center(i) - slot / 2} y={TOP} width={slot} height={H - TOP - BOTTOM} />
              {SERIES.map(([key, , colour], n) => row[key] > 0 && (
                <path key={key} class={`fill-${colour}`} d={bar(row[key], center(i) + (n ? 1 : -1 - width))} />
              ))}
              {(rows.length - 1 - i) % (W < 420 ? 5 : 3) === 0 && (
                <text x={center(i)} y={H - 6} text-anchor="middle">{i === rows.length - 1 ? 'Today' : dayLabel(row.date)}</text>
              )}
            </g>
          ))}
        </svg>
        {shown && (
          <div class="tip" style={{ left: `${Math.min(W - 80, Math.max(80, center(active)))}px` }}>
            <strong>{money(shown.billed)} billed</strong>
            <strong>{money(shown.collected)} collected</strong>
            <span>{showDate(shown.date)}</span>
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <div class="table report" tabIndex="0" role="region" aria-label="Daily totals">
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

/** A small trend line under a number that already says the value. */
export function Spark({ values }) {
  const max = Math.max(...values, 1);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100} ${28 - (v / max) * 26}`);
  return (
    <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path class="area" d={`M0 30L${points.join('L')}L100 30z`} />
      <path d={`M${points.join('L')}`} />
    </svg>
  );
}

/** One bar split into parts, with every part named below. parts: [{ label, value, text, colour, href }] */
export function SplitBar({ parts }) {
  const used = parts.filter((part) => part.value > 0);
  return (
    <>
      {used.length > 0 && (
        <div class="split" aria-hidden="true">
          {used.map((part) => <span key={part.label} class={`fill-${part.colour}`} style={{ flex: part.value }} />)}
        </div>
      )}
      <ul class="shares">
        {parts.map(({ label, text, colour, href }) => (
          <li key={label}>
            <i class={`fill-${colour}`} />
            {href ? <a href={href}>{label}</a> : <span>{label}</span>}
            <span class="amount">{text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Largest first, with bars to compare by eye. rows: [{ name, amount }] */
export function RankBars({ rows }) {
  return (
    <ol class="ranks">
      {rows.map((row) => (
        <li key={row.name}>
          <span>{row.name}</span><span class="amount">{money(row.amount)}</span>
          <span class="bar fill-1" aria-hidden="true" style={{ width: `${(row.amount / rows[0].amount) * 100}%` }} />
        </li>
      ))}
    </ol>
  );
}
