// SPDX-License-Identifier: GPL-3.0-or-later
const CACHE_NAME = 'labflow-v8.1-shell-cache';
const STATIC_ICON_ASSETS = ['/manifest.json', '/icon.svg', '/pwa-192x192.png'];

const BYPASS_PREFIXES = [
  '/api/',
  '/ws/',
  '/src/',
  '/@vite/',
  '/@fs/',
  '/@react-refresh',
  '/node_modules/',
];

const BYPASS_CODE_EXT_RE = /\.(ts|tsx|js|mjs|jsx|css)$/i;
const STATIC_ICON_RE = /^(\/manifest\.json|\/icon\.svg|.*\.png)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ICON_ASSETS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const { pathname } = url;

  // Strictly bypass (never cache) API, WebSocket, Vite dev/HMR, node_modules, and code/style modules
  if (
    BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    BYPASS_CODE_EXT_RE.test(pathname)
  ) {
    return;
  }

  // HTML navigation requests: strict Network-First (always fetch latest online; offline fallback only)
  const acceptsHtml = (request.headers.get('accept') || '').includes('text/html');
  if (request.mode === 'navigate' || acceptsHtml) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put('/', copy))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(request).then((m) => m || caches.match('/')))
    );
    return;
  }

  // Only cache static PWA manifest and icon assets (/manifest.json, /icon.svg, *.png) via Network-First
  if (STATIC_ICON_RE.test(pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches
              .open(CACHE_NAME)
              .then((cache) => cache.put(request, copy))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
  }
});
