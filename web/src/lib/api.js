import { createOffline } from './offline.js';
import { browserStore } from './offline-store.js';

export { ApiError, toQuery } from './offline.js';

async function send(method, path, body, { headers = {}, signal } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

// Two tabs share the phone's storage, so they take turns. Browsers only offer locks over https.
const exclusive = navigator.locks && ((work) => navigator.locks.request('garage-entries', work));

/** Screens use this for everything. src/lib/offline.js explains what happens without internet. */
export const offline = createOffline({ store: browserStore, send, exclusive: exclusive || undefined });
export const api = offline;
export const { setSignedOutHandler } = offline;

const CHECK_EVERY = 15_000;
function lookAgain() {
  if (document.visibilityState !== 'visible') return;
  const { online, waiting } = offline.getStatus();
  if (!online) offline.check();
  else if (waiting) offline.sync();
}
setInterval(lookAgain, CHECK_EVERY);
window.addEventListener('online', lookAgain);
document.addEventListener('visibilitychange', lookAgain);

// Ask the browser not to clear the phone's copy when space runs low, once something depends on it.
offline.onStatus(({ waiting }) => { if (waiting) navigator.storage?.persist?.().catch(() => {}); });
