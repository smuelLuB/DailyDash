// Cache-first service worker — precaches the app shell and Tabler Icons
// CDN assets on install, serves from cache, and cleans up stale caches
// on activate.
// See: https://github.com/smuelLuB/DailyDash/issues/6

/* ── CACHE CONFIG ────────────────────────────────────────────────── */
const CACHE_VERSION = 'v5';
const CACHE_NAME = 'app-' + CACHE_VERSION;

// Precached URLs — installed atomically on the install event.
// If any URL fails the whole install aborts and the old SW keeps serving.
//
// The CDN font URLs below mirror the @font-face src declarations in
// tabler-icons.min.css. If bumping the Tabler Icons version, sync these
// against whatever the new CSS declares.
const PRECACHE_URLS = [
  './',
  './index.html',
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
let waterTimer = null;
let waterNotificationOpts = null;
let windDownTimer = null;
let windDownNotificationOpts = null;

// Settings sent by the page; defaults cover messages from an older page.
let waterSettings = { intervalMin: 90, windDownTime: '21:00' };
let windDownTime = '21:00';

function swHM(hhmm) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm) ? hhmm.split(':').map(Number) : [21, 0];
}

// Mirrors calculateNextFire and waterDailyTimes in index.html. Windows run 09:00 → wind-down;
// a wind-down at or before 09:00 is after midnight (end shifted by 1440 minutes).
function swNextFireTime(from, intervalMin, windDownTime) {
  const step = [30, 45, 60, 90, 120].includes(intervalMin) ? intervalMin : 90;
  const [eh, em] = swHM(windDownTime);
  let windowEnd = eh * 60 + em;
  if (windowEnd <= 9 * 60) windowEnd += 1440;
  const times = [];
  for (let t = 9 * 60; t < windowEnd; t += step) times.push(t);
  const d = new Date(from);
  for (let dayOffset = -1; dayOffset <= 1; dayOffset++) {
    const base = new Date(d); base.setDate(base.getDate() + dayOffset); base.setHours(0, 0, 0, 0);
    for (const t of times) {
      const slot = new Date(base); slot.setHours(0, t, 0, 0);
      if (slot > d) return slot.getTime();
    }
  }
}

function swScheduleWater(nextFireISO, opts, settings) {
  if (waterTimer) { clearTimeout(waterTimer); waterTimer = null; }
  if (opts) waterNotificationOpts = opts;
  if (settings && settings.intervalMin) waterSettings = settings;

  const fireAt = new Date(nextFireISO).getTime();
  const delay = Math.max(0, fireAt - Date.now());

  waterTimer = setTimeout(() => {
    self.registration.showNotification('DailyDash', waterNotificationOpts || {
      body: 'Time to hydrate! 💧',
      vibrate: [300, 150, 300],
      requireInteraction: true,
      icon: './icon-192.png',
      tag: 'water-reminder',
    }).catch(() => {});

    // Reschedule the next slot
    const next = swNextFireTime(Date.now(), waterSettings.intervalMin, waterSettings.windDownTime);
    // Keep chaining through midnight; stop only at the start of a new 09:00 window (the page resyncs on open).
    const nextDate = new Date(next);
    if (!(nextDate.getHours() === 9 && nextDate.getMinutes() === 0)) {
      swScheduleWater(nextDate.toISOString());
    }
  }, delay);
}

function swScheduleWindDown(nextFireISO, opts, time) {
  if (windDownTimer) { clearTimeout(windDownTimer); windDownTimer = null; }
  if (opts) windDownNotificationOpts = opts;
  if (time) windDownTime = time;

  const fireAt = new Date(nextFireISO).getTime();
  const delay = Math.max(0, fireAt - Date.now());

  windDownTimer = setTimeout(() => {
    self.registration.showNotification('DailyDash', windDownNotificationOpts || {
      body: 'Time to wind down — tidy up, review, and plan for tomorrow 🌙',
      vibrate: [200, 200, 200, 200],
      requireInteraction: true,
      icon: './icon-192.png',
      tag: 'wind-down-reminder',
    }).catch(() => {});

    // Reschedule for same time tomorrow
    const next = new Date();
    const [h, m] = swHM(windDownTime);
    next.setDate(next.getDate() + 1);
    next.setHours(h, m, 0, 0);
    swScheduleWindDown(next.toISOString());
  }, delay);
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'schedule-water') {
    swScheduleWater(event.data.nextFire, event.data.notificationOpts,
      { intervalMin: event.data.intervalMin, windDownTime: event.data.windDownTime });
  }

  if (event.data && event.data.type === 'cancel-water') {
    if (waterTimer) { clearTimeout(waterTimer); waterTimer = null; }
  }

  if (event.data && (event.data.type === 'schedule-wind-down' || event.data.type === 'schedule-shutdown')) { // LEGACY: remove 'schedule-shutdown' after next release
    swScheduleWindDown(event.data.nextFire, event.data.notificationOpts, event.data.windDownTime);
  }

  if (event.data && (event.data.type === 'cancel-wind-down' || event.data.type === 'cancel-shutdown')) { // LEGACY: remove 'cancel-shutdown' after next release
    if (windDownTimer) { clearTimeout(windDownTimer); windDownTimer = null; }
  }
});

/* ── FETCH ──────────────────────────────────────────────────────── */
// Network-first for navigation (HTML pages) so deploys take effect
// immediately — no cache-version bump needed for content changes.
// Cache-first for everything else (static assets, CDN) for speed +
// offline resilience.
self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate') {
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
