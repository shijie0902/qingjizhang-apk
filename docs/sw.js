/* 钱途无量 - Service Worker v3
 * 网络优先：有网拿最新，断网用缓存。
 * 自动更新：install 时 skipWaiting，activate 时清理旧缓存并 claim 客户端。
 */
var CACHE_VERSION = 'qingjizhang-v12';
var CACHE_NAME = CACHE_VERSION + '-cache';
var SHELL = [
  './',
  './index.html',
  './css/app.css',
  './css/preview-drawer.css',
  './js/core.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then(function (c) { return c.addAll(SHELL); }).catch(function () {})
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('qingjizhang-') === 0 && k !== CACHE_NAME;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* 网络优先 + 后台刷新缓存 */
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.status === 200) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (cached) {
        if (cached) return cached;
        if (e.request.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});

/* 页面可见时主动检查更新 */
self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'CHECK_UPDATE') {
    self.registration.update().catch(function () {});
  }
});
