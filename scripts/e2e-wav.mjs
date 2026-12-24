// Uçtan uca deneme: mikrofon yerine bir WAV dosyası çalınır (getUserMedia değiştirilir), gerisi gerçek Tilawa.
// PRON=1 Telaffuz Modu'nu açar. Kullanım: npm run build && npx wrangler dev --port 8799 --local
//           node scripts/e2e-wav.mjs <wav> <sure> <ilk> <son> <bekleme sn> [çıktı.png] [adres]
import { readFileSync } from 'node:fs'
import { cacheTilawa, launch, micPermission } from './e2e-env.mjs'

const [wav, surah, from, to, waitSec, png, base = 'http://localhost:8799'] = process.argv.slice(2)
if (!wav || !to) {
  console.error('kullanım: node scripts/e2e-wav.mjs <wav> <sure> <ilk> <son> <bekleme sn> [png] [adres]')
  process.exit(2)
}

const browser = await launch()
// Service worker burada kapalı (e2e-features.mjs'te denenir): WebKit'te onun istekleri betiğe uğramaz.
const ctx = await browser.newContext({
  viewport: { width: 430, height: 932 },
  deviceScaleFactor: 2,
  serviceWorkers: 'block',
  ...micPermission,
})
await cacheTilawa(ctx)
const page = await ctx.newPage()
// Ses ağdan değil betikten gelir.
await page.exposeFunction('__getWav', () => readFileSync(wav).toString('base64'))
await page.addInitScript(
  ([p, pron]) => {
    localStorage.setItem('ezber:last', JSON.stringify(p))
    if (pron) localStorage.setItem('ezber:pronunciation', 'true')
    localStorage.setItem('ezber:debug', '1')
    MediaDevices.prototype.getUserMedia = async () => {
      const ac = new AudioContext()
      const bytes = Uint8Array.from(atob(await window.__getWav()), (c) => c.charCodeAt(0))
      const buf = await ac.decodeAudioData(bytes.buffer)
      const src = ac.createBufferSource()
      src.buffer = buf
      const dest = ac.createMediaStreamDestination()
      src.connect(dest)
      // Ses, model yüklenip dinleme başlayınca çalınır (betik __startAudio'yu "Bitir" görününce çağırır).
      window.__startAudio = () => src.start(ac.currentTime + 0.5)
      return dest.stream
    }
  },
  [{ surah: Number(surah), fromAyah: Number(from), toAyah: Number(to) }, process.env.PRON === '1'],
)
const logs = []
page.on(
  'console',
  (m) =>
    ['error', 'warning'].includes(m.type()) &&
    !/blocked by Playwright/.test(m.text()) &&
    logs.push(`${m.type()}: ${m.text().slice(0, 300)}`),
)
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))

await page.goto(base, { waitUntil: 'networkidle' })
const t0 = Date.now()
await page.getByRole('button', { name: 'Okumaya başla' }).click()
try {
  await page.getByRole('button', { name: 'Bitir' }).waitFor({ timeout: 180000 })
} catch {
  if (png) await page.screenshot({ path: png, fullPage: true })
  console.log('BAŞARISIZ:', (await page.locator('main').innerText()).slice(0, 800))
  console.log(logs.join('\n'))
  await browser.close()
  process.exit(1)
}
console.log('dinlemeye geçiş', ((Date.now() - t0) / 1000).toFixed(1), 'sn')
await page.evaluate(() => window.__startAudio())
await page.waitForTimeout(Number(waitSec) * 1000)
// Pasaj tamamlandıysa oturum kendiliğinden bitmiştir; değilse "Bitir"e basılır.
const auto = await page.getByRole('button', { name: 'Tekrar oku' }).isVisible()
if (!auto) await page.getByRole('button', { name: 'Bitir' }).click()
await page.getByRole('button', { name: 'Tekrar oku' }).waitFor({ timeout: 30000 })
console.log('bitiş:', auto ? 'kendiliğinden' : 'Bitir düğmesi')
const marks = await page.evaluate(() =>
  [...document.querySelectorAll('[data-ayah]')].map((a) => ({
    ayah: a.getAttribute('data-ayah'),
    words: [...a.querySelectorAll('[data-word]')]
      .map((s) => {
        const c = s.className
        if (c.includes('decoration-wavy')) return 'A' // atlandı
        if (c.includes('text-error')) return 'Y' // yanlış
        if (c.includes('outline-dashed')) return 'Ş' // emin değil (doubt)
        if (c.includes('warning')) return 'E' // eksik (due)
        if (c.includes('text-info')) return 'T' // telaffuz notu
        if (c.includes('text-highlighted')) return '.'
        return '_' // okunmadı
      })
      .join(''),
  })),
)
for (const m of marks) console.log(`ayet ${m.ayah}: ${m.words}`)
console.log(
  'sonuç:',
  await page.locator('main h2').first().innerText(),
  '|',
  await page.locator('main h2 + p').first().innerText(),
)
if (png) await page.screenshot({ path: png, fullPage: true })
if (process.env.EVENTS) {
  const ev = await page.evaluate(() => window.__ezberEvents ?? [])
  const { writeFileSync } = await import('node:fs')
  writeFileSync(process.env.EVENTS, JSON.stringify(ev, null, 1))
  console.log('olaylar:', ev.length, '→', process.env.EVENTS)
}
if (process.env.TAKE) {
  // Hata ayıklama kaydı (src/lib/take.ts): sonuç ekranındaki "Okumayı indir" düğmesi.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Okumayı indir/ }).click(),
  ])
  await download.saveAs(process.env.TAKE)
  console.log('kayıt:', download.suggestedFilename(), '→', process.env.TAKE)
}
console.log('konsol:', logs.length ? logs.join('\n') : 'temiz')
await browser.close()
