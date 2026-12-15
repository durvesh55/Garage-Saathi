const day = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});

/** "2026-12-15" -> "15 Dec 2026" */
export const showDate = (isoDate) => day.format(new Date(isoDate));
