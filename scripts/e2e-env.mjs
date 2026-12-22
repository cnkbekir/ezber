// Uçtan uca betiklerin ortak tarayıcı kurulumu.
// BROWSER=webkit   Safari motoru (varsayılan chromium).
// TILAWA_CACHE=1   tilawa.dev dosyaları (~64 MB) ilk inişte e2e-wav/.tilawa altına yazılır, sonra oradan verilir: sunucu
//                  yavaşken bekleme sınırları aşılmaz. Tilawa yükseltilince klasörü sil (referans özeti tutmazsa yükleme hata verir).
//                  WebKit'te service worker'ın istekleri buradan geçmez, onlar yine ağdan gelir.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'

const isWebkit = process.env.BROWSER === 'webkit'
const cacheDir = fileURLToPath(new URL('../e2e-wav/.tilawa', import.meta.url))
const TYPES = { json: 'application/json', mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm' }

export const launch = () =>
  isWebkit ? webkit.launch() : chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
/** WebKit 'microphone' iznini tanımaz; mikrofon zaten betikten gelir. */
export const micPermission = isWebkit ? {} : { permissions: ['microphone'] }

/** Dönen işlev önbelleği devreden çıkarır (çevrimdışı denemede yanıtı uygulamanın kendi önbelleği vermeli). */
export async function cacheTilawa(ctx) {
  if (process.env.TILAWA_CACHE !== '1') return async () => {}
  const pattern = 'https://tilawa.dev/**'
  await ctx.route(pattern, async (route) => {
    const { pathname } = new URL(route.request().url())
    const file = join(cacheDir, pathname)
    if (!file.startsWith(cacheDir)) return route.continue()
    if (!existsSync(file)) {
      const res = await route.fetch({ timeout: 0 })
      if (!res.ok()) return route.fulfill({ response: res })
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}`
      writeFileSync(tmp, await res.body())
      renameSync(tmp, file)
    }
    await route.fulfill({
      body: readFileSync(file),
      contentType: TYPES[pathname.split('.').pop()] ?? 'application/octet-stream',
      headers: { 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' },
    })
  })
  return () => ctx.unroute(pattern)
}
