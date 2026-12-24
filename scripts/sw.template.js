// Service worker şablonu: vite.config.ts'teki `serviceWorker` eklentisi sürüm ve dosya listesi yer tutucularını doldurup
// dist/sw.js olarak yazar. Amaç: uygulama kabuğu ve sure metinleri internetsiz açılsın. Ses modeli ve referansı Tilawa
// kendi Cache API önbelleğinde (`tilawa-models-v6`) tutar; ORT çalışma zamanını (tilawa.dev/.../runtime/ort/<sürüm>/, ~28 MB
// WASM) tutmaz, onu bu worker saklar.
const VERSION = '__VERSION__'
const SHELL = `ezber-shell-${VERSION}`
const TEXT = 'ezber-text'
const ORT = 'ezber-ort'
const ORT_PATH = /^\/v\d+\/runtime\/ort\/[^/]+\//
const PRECACHE = __PRECACHE__
const SURAH_COUNT = 114

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ezber-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(precacheText),
  )
})

// Sure metinleri (toplam ~1,7 MB) arka planda iner; biri inmezse kurulum bozulmaz, sonraki açılışta yeniden denenir.
async function precacheText() {
  const cache = await caches.open(TEXT)
  await Promise.allSettled(
    Array.from({ length: SURAH_COUNT }, async (_, i) => {
      const url = `/text/${i + 1}.json`
      if (!(await cache.match(url))) await cache.add(url)
    }),
  )
}

async function put(cacheName, request, response) {
  if (response.ok) await (await caches.open(cacheName)).put(request, response.clone())
  return response
}

// Sayfa: önce ağ (yeni sürüm hemen gelsin), ağ yoksa önbellekteki kabuk.
async function page(request) {
  try {
    return await put(SHELL, '/', await fetch(request))
  } catch {
    return (await caches.match('/', { cacheName: SHELL })) ?? Response.error()
  }
}

// Adında özet olan dosyalar değişmez: önce önbellek.
async function cacheFirst(request) {
  return (await caches.match(request, { cacheName: SHELL })) ?? put(SHELL, request, await fetch(request))
}

// ORT dosyaları sürümlü yolda durur, değişmez: önce önbellek. Yeni sürüm gelince eskisinin dosyaları silinir.
// Yanıt kaydedilmeyi beklemeden verilir: sayfa indirme ilerlemesini akıştan okur (src/lib/runtime.ts).
async function ortRuntime(request, event) {
  const cache = await caches.open(ORT)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) event.waitUntil(storeOrt(cache, request, response.clone()).catch(() => {}))
  return response
}

async function storeOrt(cache, request, response) {
  const dir = new URL(request.url).pathname.match(ORT_PATH)[0]
  for (const old of await cache.keys()) if (!new URL(old.url).pathname.startsWith(dir)) await cache.delete(old)
  await cache.put(request, response)
}

// Metin: önbellekten hemen ver, arkada yenile.
async function staleWhileRevalidate(request, event) {
  const cached = await caches.match(request, { cacheName: TEXT })
  const fresh = fetch(request).then((r) => put(TEXT, request, r))
  if (!cached) return fresh
  event.waitUntil(fresh.catch(() => {}))
  return cached
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin === 'https://tilawa.dev' && ORT_PATH.test(url.pathname)) return event.respondWith(ortRuntime(request, event))
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') event.respondWith(page(request))
  else if (url.pathname.startsWith('/text/')) event.respondWith(staleWhileRevalidate(request, event))
  else if (PRECACHE.includes(url.pathname) || url.pathname.startsWith('/assets/')) event.respondWith(cacheFirst(request))
})
