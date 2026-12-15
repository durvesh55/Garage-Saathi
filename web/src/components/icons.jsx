// Line icons on a 24px grid.
const PATHS = {
  home: 'M3 11l9-8 9 8M5 9.500V21h5v-6h4v6h5V9.500',
  wrench: 'M14.500 6.500a4.500 4.500 0 015.800-4.300l-3 3 .7 2.800 2.800.7 3-3A4.500 4.500 0 0118 11.500L8.500 21a2.500 2.500 0 01-3.500-3.500z',
  bill: 'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6',
  people: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 0114 0v1M16 3.500a4 4 0 010 7M18 14.500a6 6 0 014 5.500v1',
  tag: 'M3 3h9l9 9-9 9-9-9zM7.500 7.500h.01',
  chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  gear: 'M12 15.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM12 2v3M12 19v3M4.900 4.900L7 7M17 17l2.100 2.100M2 12h3M19 12h3M4.900 19.100L7 17M17 7l2.100-2.100',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  plus: 'M12 5v14M5 12h14',
  moon: 'M20 14.500A8.500 8.500 0 019.500 4 8.500 8.500 0 1020 14.500z',
  sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M5 19l1.500-1.500M17.500 6.500L19 5',
  out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  shop: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5',
  car: 'M4 16v-4l2.500-5.500h11L20 12v4zM4 16v3h3v-3M17 16v3h3v-3M4 12h16M7.500 14h.01M16.500 14h.01',
  part: 'M12 2.500l8.200 4.750v9.500L12 21.500l-8.200-4.750v-9.500zM12 15.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7z',
  wallet: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l12-4v4M16.500 13.500h.01',
  calendar: 'M4 6h16v15H4zM4 10.500h16M8 3v5M16 3v5',
  sort: 'M8 9l4-4 4 4M8 15l4 4 4-4',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
  table: 'M3 5h18v14H3zM3 10h18M3 14.500h18M9 10v9',
  swap: 'M8 10l4-4 4 4M8 14l4 4 4-4',
  send: 'M21 3L3 10.500l7 3.500 3.500 7zM10 14L21 3',
  spark: 'M12 3l2 6.500 6.500 2.500-6.500 2.500L12 21l-2-6.500L3.500 12 10 9.500z',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3.500 2',
  download: 'M12 4v11M7 10.500l5 5 5-5M4 20h16',
};

export const Icon = ({ name }) => (
  <svg
    class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width={name === 'more' ? 3.5 : 2} stroke-linecap="round" stroke-linejoin="round"
  >
    <path d={PATHS[name]} />
  </svg>
);

export const Logo = () => <img class="logo" src="/icon.svg" alt="" />;

/** The name in two colours, used as the logo in headers. */
export const Wordmark = () => <span class="logotype" aria-hidden="true">Garage<span>Saathi</span></span>;
