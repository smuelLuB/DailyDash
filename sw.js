// Cache-first service worker — precaches the app shell and Tabler Icons
// CDN assets on install, serves from cache, and cleans up stale caches
// on activate.
// See: https://github.com/smuelLuB/DailyDash/issues/6

/* ── CACHE CONFIG ────────────────────────────────────────────────── */
const CACHE_VERSION = 'v33';
const CACHE_NAME = 'app-' + CACHE_VERSION;

// Precached URLs (also listed in sync-deploy.sh and native/copy-web.js) — installed atomically on the install event.
// If any URL fails the whole install aborts and the old SW keeps serving.
//
// The CDN font URLs below mirror the @font-face src declarations in
// tabler-icons.min.css. If bumping the Tabler Icons version, sync these
// against whatever the new CSS declares.
const PRECACHE_URLS = [
  './',
  './index.html',
  './css/app.css',
  './js/util.js',
  './js/store.js',
  './js/tasks.js',
  './js/journal.js',
  './js/winddown.js',
  './js/todo.js',
  './js/habits.js',
  './js/work.js',
  './js/dashboard.js',
  './js/drawer.js',
  './js/water.js',
  './js/focus.js',
  './js/settings.js',
  './js/reminders.js',
  './js/briefing.js',
  './js/people.js',
  './js/library.js',
  './js/nav.js',
  './js/main.js',
  './manifest.json',
  './sw.js',
  './icon-192.png',
  './icon-512.png',
  './fonts/atkinson-hyperlegible-next-latin-wght.woff2',
  'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.9.0/dist/tabler-icons.min.css',
  'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.9.0/dist/fonts/tabler-icons.woff2?v3.9.0',
  'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.9.0/dist/fonts/tabler-icons.woff?',
  'https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.9.0/dist/fonts/tabler-icons.ttf?v3.9.0',
];

/* ── INSTALL ─────────────────────────────────────────────────────── */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

/* ── ACTIVATE ────────────────────────────────────────────────────── */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => { if (key !== CACHE_NAME) return caches.delete(key); })
      )
    ).then(() => self.clients.claim())
  );
});

/* ── MESSAGES — notification pipeline ──────────────────────────────── */
// The page owns every timing rule: it sends the fire times, and this only walks the list (best-effort: the
// browser may stop the worker; the page re-sends on open).
const swTimers = {};
const SW_KINDS = { 'schedule-water': 'water', 'cancel-water': 'water', 'schedule-wind-down': 'windDown', 'cancel-wind-down': 'windDown' };

function swSchedule(kind, fireTimes, opts) {
  clearTimeout(swTimers[kind]);
  const [next, ...rest] = fireTimes || [];
  if (!next) return;
  swTimers[kind] = setTimeout(() => {
    self.registration.showNotification('DailyDash', opts).catch(() => {});
    swSchedule(kind, rest, opts);
  }, Math.max(0, new Date(next).getTime() - Date.now()));
}

self.addEventListener('message', (event) => {
  const msg = event.data, kind = msg && SW_KINDS[msg.type];
  if (!kind) return;
  if (msg.type.startsWith('schedule-')) swSchedule(kind, msg.fireTimes, msg.notificationOpts);
  else clearTimeout(swTimers[kind]);
});

/* ── FETCH ──────────────────────────────────────────────────────── */
// Network-first for the page and its own code (index.html, css/, js/) so a deploy shows at once and the
// HTML never runs with an older cached script. Cache-first for everything else (icons, fonts, CDN) for
// speed + offline resilience, so bump CACHE_VERSION whenever any shipped file changes.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // The weather API goes straight to the network: cache-first would freeze its answers.
  if (url.hostname.endsWith('open-meteo.com')) return;
  const appCode = url.origin === self.location.origin && /\/(js|css)\/[^/]+\.(js|css)$/.test(url.pathname);
  if (event.request.mode === 'navigate' || appCode) {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (response && response.status === 200) {
          const toCache = response.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, toCache)).catch(() => {});
        }
        return response;
      }).catch(() =>
        caches.match(event.request).then((cached) =>
          cached || new Response('Offline', { status: 503 })
        )
      )
    );
    return;
  }

  // Cache-first for static assets
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (!response || response.status !== 200) return response;
        const responseToCache = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache)).catch(() => {});
        return response;
      }).catch(() => new Response('Offline', { status: 503 }));
    })
  );
});
