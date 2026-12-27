// ========== sw.js Service Worker（预缓存最新批次版）==========
// 缓存 JSON 批次和静态资源，并预缓存最新 2 个批次

const CACHE_NAME = 'ylq-cache-v2';  // 版本号改一下，强制更新

// 静态资源预缓存
const PRECACHE = [
  '/',
  '/index.html',
  '/detail.html',
  '/styles.css',
  '/app.js',
  '/detail.js'
];

// 动态生成最新批次预缓存（BATCH_COUNT = 27，最新是 batch_26 和 batch_25）
const LATEST_BATCHES = [
  '/data/batch_26.json',
  '/data/batch_25.json'
];

const ALL_PRECACHE = [...PRECACHE, ...LATEST_BATCHES];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ALL_PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  
  // data/*.json 缓存优先
  if (url.pathname.startsWith('/data/') && url.pathname.endsWith('.json')) {
    e.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match(e.request).then(cached => {
          const fetched = fetch(e.request).then(res => {
            if (res.ok) cache.put(e.request, res.clone());
            return res;
          }).catch(() => cached);
          return cached || fetched;
        })
      )
    );
    return;
  }

  // 其他资源：网络优先，失败回退缓存
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && e.request.method === 'GET') {
        const clone = res.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(e.request, clone));
      }
      return res;
    }).catch(() => caches.match(e.request))
  );
});
