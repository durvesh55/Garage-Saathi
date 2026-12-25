// Keeps the app's own files so it opens fast, and opens without internet.
// Garage data (/api and /b) is never stored here. src/lib/offline.js looks after that.
const CACHE = `shell-${new URL(location.href).searchParams.get('v')}`;

self.addEventListener('install', (event) => {
  // The page is useless without its script, so all of it is saved before this version takes over.
  const save = async () => {
    const response = await fetch('/offline-files.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('No list of files');
    const cache = await caches.open(CACHE);
    await cache.addAll([new Request('/', { cache: 'reload' }), ...(await response.json())]);
    await self.skipWaiting();
  };
  event.waitUntil(save());
});

self.addEventListener('activate', (event) => {
  const removeOld = async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  };
  event.waitUntil(removeOld());
});

/** The newest page, or the saved one when there is no reply within a few seconds. */
async function newestPage(request) {
  const saved = await caches.match('/');
  if (!saved) return fetch(request);
  const tooSlow = new Promise((resolve) => { setTimeout(resolve, 4000, saved); });
  return Promise.race([fetch(request).then((reply) => (reply.status >= 500 ? saved : reply)), tooSlow]).catch(() => saved);
}

async function fromCacheFirst(request) {
  const saved = await caches.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(newestPage(request));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(fromCacheFirst(request)); // these names change with every build
  }
});
