// Офлайн-кэш. При изменении файлов увеличьте версию в CACHE и ASSET_VERSION.
const CACHE = 'poglyad-v17';
const ASSET_VERSION = '3.0';
const ASSETS = [
  './',
  './index.html',
  `./style.css?v=${ASSET_VERSION}`,
  `./backup-zip.js?v=${ASSET_VERSION}`,
  `./js/core.js?v=${ASSET_VERSION}`,
  `./js/storage.js?v=${ASSET_VERSION}`,
  `./js/backup.js?v=${ASSET_VERSION}`,
  `./js/words.js?v=${ASSET_VERSION}`,
  `./js/sport.js?v=${ASSET_VERSION}`,
  `./js/exams.js?v=${ASSET_VERSION}`,
  `./js/launcher.js?v=${ASSET_VERSION}`,
  `./js/app.js?v=${ASSET_VERSION}`,
  './exams/ielts-mini.json',
  './exams/session-tickets.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(
        ASSETS.map(url => new Request(new URL(url, self.registration.scope).href, { cache: 'reload' }))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const isOwnCache = key => (key.startsWith('poglyad-') || key.startsWith('cards-')) && key !== CACHE;
    const hadOldCache = keys.some(isOwnCache);
    await Promise.all(keys.filter(isOwnCache).map(key => caches.delete(key)));
    await self.clients.claim();
    if (hadOldCache) {
      // После обновления перезагружаем открытые окна, чтобы HTML, CSS и JS были одной версии.
      // Не ждём завершения навигации внутри activate: иначе активация и загрузка страницы ждут друг друга.
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
      for (const client of clients) {
        client.navigate(client.url).catch(() => {});
      }
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(cacheFirst(event, request));
});

async function cacheFirst(event, request) {
  const cache = await caches.open(CACHE);
  const isNavigation = request.mode === 'navigate';
  const cached = await cache.match(request, { ignoreSearch: isNavigation });

  if (cached) {
    // Cache First: сразу отдаём кэш, обновляем его в фоне.
    event.waitUntil(
      fetch(request, { cache: 'no-cache' })
        .then(response => {
          if (response && response.ok) return cache.put(request, response.clone());
        })
        .catch(() => {})
    );
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (isNavigation) {
      const fallback = await cache.match('./index.html') || await cache.match('./');
      if (fallback) return fallback;
    }
    return new Response('Нет подключения к сети', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}
