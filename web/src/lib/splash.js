// Runs the opening screen in index.html: shows the name once its font is ready, and rolls the
// screen up when the app has loaded. It only appears in the installed app.

const splash = document.getElementById('splash');
const shown = Boolean(splash) && getComputedStyle(splash).display !== 'none';
const NAVY = '#0a1129';
const NAME_AFTER_MS = 800; // the car is parking by then
const LIFT_AT_MS = 1500; // the name has had a moment to be read
const SEEN = 'gs-splash-seen';

let lifting = false;
let restoreBar = () => {};

if (!shown) {
  splash?.remove();
} else {
  // The phone's status bar matches the splash while it is up.
  const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
  const saved = metas.map((meta) => meta.content);
  metas.forEach((meta) => { meta.content = NAVY; });
  restoreBar = () => metas.forEach((meta, i) => { meta.content = saved[i]; });

  // The name comes in after the logo has built, and only in its own font.
  document.fonts?.load('800 32px "Figtree Variable"').then(() => {
    setTimeout(() => {
      if (!lifting) splash.classList.add('type');
    }, Math.max(0, NAME_AFTER_MS - performance.now()));
  }, () => {});
}

function finish() {
  splash.remove();
  restoreBar();
}

/** Call once the first real screen is ready. Safe to call more than once. */
export function hideSplash() {
  if (!shown || lifting) return;
  const repeat = sessionStorage.getItem(SEEN) === '1';
  sessionStorage.setItem(SEEN, '1');
  // The first open of a session plays in full; later reloads lift as soon as the app is ready.
  const wait = repeat ? 0 : Math.max(0, LIFT_AT_MS - performance.now());
  setTimeout(() => {
    lifting = true;
    requestAnimationFrame(() => {
      splash.classList.add('lift');
      splash.addEventListener('animationend', (event) => { if (event.target === splash) finish(); });
      setTimeout(() => splash.isConnected && finish(), 1500); // in case the animation never ends
    });
  }, wait);
}
