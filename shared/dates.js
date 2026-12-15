const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Calendar date in India as YYYY-MM-DD, whatever the server's time zone. */
export function istDate(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** "2026-12-15" -> "26-27". The Indian financial year starts on 1 April. */
export function financialYear(isoDate) {
  const [year, month] = isoDate.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  const short = (y) => String(y % 100).padStart(2, '0');
  return `${short(start)}-${short(start + 1)}`;
}

export function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** "2026-08-31" plus 6 months is "2027-02-28": a short month ends the day instead of spilling over. */
export function addMonths(isoDate, months) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}
