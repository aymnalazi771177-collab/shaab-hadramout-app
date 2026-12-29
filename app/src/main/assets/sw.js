// Al Mukalla Service Worker
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch { data = {body:event.data?.text() || ''}; }
    await self.registration.showNotification(data.title || 'نادي المكلا الرياضي', {
      body: data.body || 'لديك تحديث جديد من النادي', icon: 'images/icon-192.png', badge: 'images/icon-192.png',
      dir: 'rtl', lang: 'ar', data: {url: data.url || './'}
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of clientsList) { if ('focus' in client) { await client.focus(); if ('navigate' in client) await client.navigate(target); return; } }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
const CACHE_NAME = 'shaab-hadramout-v49-almukalla-link';
const MEDIA_CACHE = 'shaab-hadramout-media-v1';
// Pre-cache Font Awesome and its font files so icons work offline.
const ICON_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/webfonts/fa-solid-900.woff2',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/webfonts/fa-regular-400.woff2',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/webfonts/fa-brands-400.woff2'
];
const ASSETS = [
  'index.html',
  'css/style.css',
  'css/style.css?v=almukalla-brand-1',
  'js/app.js',
  'css/madraj.css?v=almukalla-brand-1',
  'js/photo-lossless.js?v=1',
  'js/madraj-common.js?v=almukalla-links-1',
  'js/madraj-cache.js?v=photo-1',
  'js/madraj.js?v=audience-badge-1',
  'js/app.js?v=almukalla-links-1',
  'images/logo.png?v=almukalla-brand-2',
  'welcome-voice.mp3?v=almukalla-1',
  'manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS);
    // Image requests are served from the media cache, even on a first offline visit.
    const media = await caches.open(MEDIA_CACHE);
    await media.addAll(['images/fixture-wait.webp', 'images/store-jersey.webp?v=almukalla-store-1', 'images/store-scarf.webp?v=almukalla-store-1', 'images/store-cap.webp?v=almukalla-store-1']);
    // A CDN failure must not prevent the app shell from installing.
    await Promise.allSettled(ICON_ASSETS.map(url =>
      cache.add(new Request(url, { mode: 'cors', credentials: 'omit' }))
    ));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('shaab-hadramout-v') && key !== CACHE_NAME).map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

const imageInflight = new Map();
const imageRefreshAt = new Map();
function fetchImageOnce(request,cache,immutable) {
  const key = request.url + '|' + request.mode + '|' + request.credentials;
  if (!imageInflight.has(key)) {
    const pending = (async () => {
      try {
        const response = await fetch(request);
        if (response.status === 200 || response.type === 'opaque') {
          if (!immutable) imageRefreshAt.set(request.url,Date.now());
          if (cache) await cache.put(request,response.clone()).catch(() => {});
        }
        return response;
      } catch { return null; }
    })();
    imageInflight.set(key,pending);
    pending.then(() => imageInflight.delete(key), () => imageInflight.delete(key));
  }
  return imageInflight.get(key).then(response => response?.clone() || null);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization') || new URL(request.url).pathname.startsWith('/v1/madraj/')) return;

  // Pick up dashboard and app updates on first visit, with a fallback for the offline app.
  const url = new URL(request.url);
  // Live API responses must not be cached as static files under the official same-origin URL.
  if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/media/')) return;
  if (url.origin === self.location.origin && request.mode === 'navigate' &&
      (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'))) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response.ok) await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return await cache.match(request) || (!url.pathname.includes('/admin/') && await cache.match('index.html')) ||
          new Response('غير متصل بالإنترنت', {status:503});
      }
    })());
    return;
  }
  // Public immutable uploads have unique filenames; serve their local copy without
  // a redundant transfer. Other image URLs can change, so refresh them in the
  // background at a bounded interval. Never cache failed/partial responses.
  if (request.destination === 'image') {
    const cachePromise = caches.open(MEDIA_CACHE).catch(() => null);
    const cachedPromise = cachePromise.then(cache => cache?.match(request)).catch(() => null);
    const refresh = Promise.all([cachePromise,cachedPromise]).then(([cache,cached]) => {
      const immutable = ['shaab-hadramout.pages.dev','almukalla-club.aimanalazzi.workers.dev'].includes(url.hostname) &&
        /^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp|gif)$/i.test(url.pathname);
      if (cached && immutable) return null;
      if (cached && Date.now() - (imageRefreshAt.get(request.url) || 0) < 1800000) return null;
      return fetchImageOnce(request,cache,immutable);
    });
    event.waitUntil(refresh.then(() => undefined, () => undefined));
    event.respondWith(cachedPromise.then(async cached =>
      cached || (await refresh) || new Response('', {status:503,statusText:'Offline media unavailable'})
    ));
    return;
  }

  // Preserve existing video and audio behavior.
  if (request.destination === 'video' || request.destination === 'audio') {
    const refreshMedia = caches.open(MEDIA_CACHE).then((cache) =>
      fetch(request).then((response) => {
        if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone()).catch(() => {});
        return response;
      }).catch(() => null)
    );
    event.waitUntil(refreshMedia.then(() => undefined));
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      return (await refreshMedia) || new Response('', { status: 503, statusText: 'Offline media unavailable' });
    })());
    return;
  }

  // Cache external stylesheets and font files (Font Awesome + Google Fonts)
  // so the app keeps its icons and typography when launched offline.
  if (request.destination === 'style' || request.destination === 'font') {
    const refreshExternalAsset = caches.open(CACHE_NAME).then((cache) =>
      fetch(request).then((response) => {
        if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone()).catch(() => {});
        return response;
      }).catch(() => null)
    );
    event.waitUntil(refreshExternalAsset.then(() => undefined));
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      return (await refreshExternalAsset) || new Response('', { status: 503, statusText: 'Offline style/font unavailable' });
    })());
    return;
  }

  // App shell: prefer the saved copy, while updating it when a connection exists.
  if (new URL(request.url).origin === self.location.origin) {
    const refreshShell = caches.open(CACHE_NAME).then((cache) =>
      fetch(request).then((response) => {
        if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
        return response;
      }).catch(() => null)
    );
    event.waitUntil(refreshShell.then(() => undefined));
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      return (await refreshShell) || new Response('غير متصل بالإنترنت', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
  }
});

