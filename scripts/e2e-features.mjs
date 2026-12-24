// Uçtan uca özellik denemesi: telaffuz kapsamı, kelime açıklaması, takıldığın yerler ve çevrimdışı kullanım.
// Mikrofon yerine WAV çalınır (e2e-wav.mjs gibi), gerisi gerçek motor ve gerçek service worker.
// Kullanım: npm run build && npx wrangler dev --port 8799 --local
//           node scripts/e2e-features.mjs <tam.wav> <atlamalı.wav> <hareke.wav> [adres]
// Ortam: BROWSER=webkit, TILAWA_CACHE=1 (e2e-env.mjs), PART=1|2|3.
// tam.wav: Fâtiha 1-7 hatasız; atlamalı.wav: aynısı, 4. ayet yok; hareke.wav: A'lâ 1-2, ilk ayette
// "رَبِّكَ" yerine "رَبَّكَ" (aynı hafızın başka ayetinden doğal ses).
import { readFileSync } from 'node:fs'
import { cacheTilawa, launch, micPermission } from './e2e-env.mjs'

const [fullWav, skipWav, vowelWav, base = 'http://localhost:8799'] = process.argv.slice(2)
if (!vowelWav) {
  console.error('kullanım: node scripts/e2e-features.mjs <tam.wav> <atlamalı.wav> <hareke.wav> [adres]')
  process.exit(2)
}

let failed = 0
function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? 'TAMAM ' : 'HATA  '} ${name}${detail ? ` (${detail})` : ''}`)
}

const browser = await launch()
const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, ...micPermission })
const uncacheTilawa = await cacheTilawa(ctx)
let wav = fullWav
// Ses ağdan değil betikten gelir: çevrimdışı adımda da çalışır.
await ctx.exposeFunction('__getWav', () => readFileSync(wav).toString('base64'))
await ctx.addInitScript(() => {
  localStorage.setItem('ezber:debug', '1')
  // Kesinti denemesi: uygulamanın ses bağlamına ve kanalına dışarıdan erişim; ekran kilidi istekleri sayılır.
  const NativeContext = window.AudioContext
  window.__contexts = []
  window.AudioContext = class extends NativeContext {
    constructor(...args) {
      super(...args)
      window.__contexts.push(this)
    }
  }
  window.__wake = { held: 0, requests: 0 }
  Object.defineProperty(navigator, 'wakeLock', {
    value: {
      request: async () => {
        window.__wake.held++
        window.__wake.requests++
        const lock = new EventTarget()
        lock.type = 'screen'
        lock.release = async () => {
          window.__wake.held--
        }
        return lock
      },
    },
  })
  // Prototipten: WebKit navigator.mediaDevices nesnesine yazılanı koruyamıyor.
  MediaDevices.prototype.getUserMedia = async () => {
    const ac = new AudioContext()
    const bytes = Uint8Array.from(atob(await window.__getWav()), (c) => c.charCodeAt(0))
    const src = ac.createBufferSource()
    src.buffer = await ac.decodeAudioData(bytes.buffer)
    const dest = ac.createMediaStreamDestination()
    src.connect(dest)
    window.__startAudio = () => src.start(ac.currentTime + 0.5)
    window.__track = dest.stream.getAudioTracks()[0]
    return dest.stream
  }
})
const page = await ctx.newPage()
const logs = []
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`${m.type()}: ${m.text().slice(0, 300)}`))
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`))

const marks = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-ayah]')].map((a) =>
      [...a.querySelectorAll('[data-word]')]
        .map((s) => {
          const c = s.className
          if (c.includes('decoration-wavy')) return 'A'
          if (c.includes('text-error')) return 'Y'
          if (c.includes('outline-dashed')) return 'Ş'
          if (c.includes('warning')) return 'E'
          if (c.includes('text-info')) return 'T'
          if (c.includes('text-highlighted')) return '.'
          return '_'
        })
        .join(''),
    ),
  )
const summary = () => page.locator('main h2 + p').first().innerText()

async function home(storage = {}) {
  await page.goto(base, { waitUntil: 'load' })
  await page.evaluate((s) => Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))), storage)
  await page.reload({ waitUntil: 'load' })
  await page.getByRole('button', { name: 'Okumaya başla' }).waitFor()
}
/**
 * Okumayı başlatır ve sesi çalar; `finish()` ile bitirilir. `whileListening` dinleme başlar başlamaz çalışır: kısa pasaj
 * bitince oturum kendiliğinden kapanır, okuma ekranındaki denetimler bekleme sonunu beklememeli.
 */
async function recite(file, seconds, whileListening) {
  wav = file
  await page.getByRole('button', { name: 'Okumaya başla' }).click()
  await page.getByRole('button', { name: 'Bitir' }).waitFor({ timeout: 240000 })
  await whileListening?.()
  await page.evaluate(() => window.__startAudio())
  // Pasaj tamamlanınca oturum kendiliğinden biter: o durumda sürenin kalanı beklenmez.
  await page
    .getByRole('button', { name: 'Tekrar oku' })
    .waitFor({ timeout: seconds * 1000 })
    .catch(() => {})
}
/** Pasaj tamamlandıysa oturum kendiliğinden bitmiştir; değilse "Bitir"e basılır. */
async function finish() {
  if (!(await page.getByRole('button', { name: 'Tekrar oku' }).isVisible()))
    await page.getByRole('button', { name: 'Bitir' }).click()
  await page.getByRole('button', { name: 'Tekrar oku' }).waitFor({ timeout: 30000 })
}
const fatiha = (fromAyah, toAyah) => ({ surah: 1, fromAyah, toAyah })
const ala = { surah: 87, fromAyah: 1, toAyah: 2 }

// Birbirinden bağımsız üç bölüm, ayrı süreçlerde koşabilir: PART=1 (0-2), PART=2 (3-5), PART=3 (6, model inmez, birkaç
// saniye). Boşsa hepsi. 1 ve 2 ~47 MB indirir: tilawa.dev yavaşsa aynı anda koşma, 240 sn'lik bekleme aşılabilir.
const part = process.env.PART
async function part1() {
  // 0. Ekran kilidi, mikrofon kesintisi, boş oturum.
  await home({ 'ezber:last': fatiha(1, 7) })
  await page.evaluate(() => caches.open('tilawa-models')) // Tilawa 2.x'ten kalan önbellek
  await page.getByRole('button', { name: 'Okumaya başla' }).click()
  await page.getByRole('button', { name: 'Bitir' }).waitFor({ timeout: 240000 })
  const kept = await page.evaluate(() => caches.keys())
  check(
    'eski model önbelleği silinir, yenisi kalır',
    !kept.includes('tilawa-models') && kept.includes('tilawa-models-v6'),
    kept.join(', '),
  )
  const wake = () => page.evaluate(() => window.__wake)
  check('okurken ekran açık tutulur', (await wake()).held === 1, JSON.stringify(await wake()))
  // prepareMicrophone() bağlamı getUserMedia'dan önce açar: ilk bağlam uygulamanınki.
  await page.evaluate(() => window.__contexts[0].suspend())
  await page.getByText('Mikrofon duraklatıldı').waitFor({ timeout: 5000 })
  check('ses durunca uyarı çıkar', true)
  await page.getByRole('button', { name: 'Devam et' }).click()
  await page.getByText('Mikrofon duraklatıldı').waitFor({ state: 'detached', timeout: 5000 })
  check('"Devam et" sesi sürdürür', (await page.evaluate(() => window.__contexts[0].state)) === 'running')
  await page.evaluate(() => window.__track.dispatchEvent(new Event('ended')))
  await page.getByText('Mikrofon bağlantısı kesildi').waitFor({ timeout: 30000 })
  check('mikrofon gidince oturum sonuçla biter', await page.getByText('Okuma algılanmadı').isVisible())
  check('bitince ekran kilidi bırakılır', (await wake()).held === 0, JSON.stringify(await wake()))
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('ezber:history') ?? '[]').length)
  check('okunmayan oturum geçmişe yazılmaz', hist === 0, String(hist))

  // 1. Telaffuz ayarı: anahtar kapsam seçimini açar, seçim saklanır.
  await home({ 'ezber:last': ala })
  check('kapsam seçimi anahtar kapalıyken gizli', (await page.getByText('Telaffuz kapsamı').count()) === 0)
  await page.getByRole('switch', { name: 'Telaffuz denetimi' }).click()
  await page.getByText('Telaffuz kapsamı').waitFor()
  await page.getByRole('radio', { name: /Yalnız harf ve hareke/ }).click()
  const stored = await page.evaluate(() => [
    localStorage.getItem('ezber:pronunciation'),
    localStorage.getItem('ezber:pronunciation-scope'),
  ])
  check('telaffuz ayarı saklandı', stored[0] === 'true' && stored[1] === 'letters', stored.join(' / '))

  // 2. Hareke hatası: kelime mavi, dokununca açıklama, sonuçta not; puan değişmez.
  await recite(vowelWav, 18, async () =>
    check('okuma sırasında açıklamada Telaffuz var', await page.getByText('Telaffuz (dokun)').isVisible()),
  )
  await finish()
  const m2 = await marks()
  check('hareke: yalnız 1. ayetin 3. kelimesi telaffuz işaretli', m2.join(' ') === '..T. ...', m2.join(' '))
  const s2 = await summary()
  check('hareke: 7/7 doğru, 0 hata, 1 not', /7\/7 kelime doğru · 0 hata · 1 telaffuz notu/.test(s2), s2)
  await page.locator('[data-ayah] button[data-word]').first().click()
  const tip = await page.locator('[data-test="word-info"]').innerText()
  check('kelimeye dokununca açıklama', /Hareke · kesra yerine fetha/.test(tip), tip.replace(/\s+/g, ' '))
  await page.keyboard.press('Escape')
  const policy = await page.evaluate(() => window.__ezberEvents.filter((e) => e.type === 'checker').map((e) => e.errorClass))
  check(
    'kapsam "harf ve hareke": yalnız o sınıflar geldi',
    policy.every((c) => /vowel|consonant|shadda/.test(c)),
    policy.join(','),
  )
}
async function part2() {
  // 3. Takıldığın yerler: atlanan ayet birikir, seçince aralık dolar, doğru okuyunca silinir.
  await home({ 'ezber:last': fatiha(1, 7), 'ezber:pronunciation': false })
  check('başta takıldığın yer yok', (await page.locator('[data-test="weak"]').count()) === 0)
  await recite(skipWav, 50)
  await finish()
  const m3 = await marks()
  check('atlama: yalnız 4. ayet atlandı', m3.join(' ') === '.... .... .. AAA .... ... .........', m3.join(' '))
  await page.getByRole('button', { name: /Bölüm atlandı/ }).click()
  const target = page.locator('[data-ayah="4"] [data-word]').first()
  check('listedeki hataya dokununca kelime çerçevelenir', /ring-2/.test((await target.getAttribute('class')) ?? ''))
  await page.waitForTimeout(700)
  const box = await target.boundingBox()
  check('kelime ekranda', !!box && box.y > 100 && box.y + box.height < 932, JSON.stringify(box))
  await page.goBack()
  await page.getByRole('button', { name: 'Okumaya başla' }).waitFor({ timeout: 5000 })
  check('geri tuşu kuruluma döner, uygulamadan çıkmaz', page.url().startsWith(base), page.url())
  await page.getByRole('button', { name: 'Okumaya başla' }).click()
  await page.getByRole('button', { name: 'Geri' }).click()
  await page.getByRole('button', { name: 'Okumaya başla' }).waitFor()
  await page.waitForTimeout(200)
  check('ekrandaki geri düğmesi geçmişte artık bırakmaz', (await page.evaluate(() => history.state?.ezber ?? null)) === null)
  const missing = await page.request.get(`${base}/assets/yok-123.js`)
  const missingCache = missing.headers()['cache-control'] ?? ''
  check(
    'olmayan dosya 404 döner ve saklanmaz',
    missing.status() === 404 && !/immutable|max-age=[1-9]/.test(missingCache),
    `${missing.status()} ${missingCache}`,
  )
  await home()
  const weak = page.locator('[data-test="weak"]')
  const weakText = (await weak.innerText()).replace(/\s+/g, ' ')
  check('takıldığın yerler: Fâtiha 4. ayet, 3 hata', /Fâtiha · 4\. ayet 3 hata/.test(weakText), weakText)
  await weak.getByRole('button').first().click()
  await page.getByRole('button', { name: 'Okumaya başla' }).click()
  const title = await page.locator('main h1').innerText()
  check('takıldığın yeri seçince o ayet açılır', title === 'Fâtiha · 4. ayet', title)

  // 4. Çevrimdışı: model ve kabuk önbellekte, ağ kapalıyken sayfa açılır ve okuma çalışır.
  await page.goto(base, { waitUntil: 'load' })
  const sw = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 15000))])
    return { active: !!reg?.active, controlled: !!navigator.serviceWorker.controller }
  })
  check('service worker etkin ve sayfayı yönetiyor', sw.active && sw.controlled, JSON.stringify(sw))
  const texts = await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) {
      const n = (await (await caches.open('ezber-text')).keys()).length
      if (n >= 114) return n
      await new Promise((r) => setTimeout(r, 500))
    }
    return (await (await caches.open('ezber-text')).keys()).length
  })
  check('114 sure metni önbellekte', texts === 114, String(texts))
  // ORT çalışma zamanı ilk kez worker etkinken yüklenince önbelleğe girer: çevrimiçi kısa bir okuma.
  await home({ 'ezber:last': ala })
  await recite(vowelWav, 18)
  await finish()
  const ort = await page.evaluate(async () => (await (await caches.open('ezber-ort')).keys()).map((r) => r.url.split('/').pop()))
  check(
    'ORT çalışma zamanı önbellekte',
    ort.some((f) => f.endsWith('.wasm')) && ort.some((f) => f.endsWith('.mjs')),
    ort.join(', '),
  )
  await uncacheTilawa()
  await ctx.setOffline(true)
  await home({ 'ezber:last': fatiha(1, 7) })
  check('çevrimdışı: sayfa açıldı', await page.getByRole('button', { name: 'Okumaya başla' }).isVisible())
  const icon = await page.evaluate(() => fetch('/manifest.webmanifest').then((r) => r.ok))
  check('çevrimdışı: manifest önbellekten', icon)
  await recite(fullWav, 55)
  await finish()
  const s4 = await summary()
  check('çevrimdışı: tam okuma 29/29, 0 hata', /29\/29 kelime doğru · 0 hata/.test(s4), s4)
  // Daha önce hiç açılmamış bir sure de çevrimdışı açılır (metin önbellekten).
  const mulk = await page.evaluate(() => fetch('/text/67.json').then((r) => r.json()))
  check('çevrimdışı: açılmamış sure metni var', mulk.ayahs?.length === 30)
  await ctx.setOffline(false)

  // 5. Doğru okuyunca takıldığın yer silinir (4. adımda 4. ayet doğru okundu).
  await home()
  const left = await page.locator('[data-test="weak"]').count()
  check('doğru okuyunca takıldığın yer azaldı', left === 0 || /4\. ayet 2 hata/.test(await weak.innerText()))
  const store = await page.evaluate(() => localStorage.getItem('ezber:weak'))
  check('kayıt: kelime başına 3 hatadan 2 kaldı... ya da silindi', store === '{}' || !/"n":3/.test(store), store)
}

/** 6. Açılamayan oturum: her deneme kendi bağlamında, ağ yanıtları betikten. Beklenen konsol hataları sayılmaz. */
async function part3() {
  const fresh = async (setup) => {
    const c = await browser.newContext({ viewport: { width: 430, height: 700 }, serviceWorkers: 'block' })
    const p = await c.newPage()
    await setup(p)
    return p
  }
  const failMic = (p, name) =>
    p.addInitScript((n) => {
      MediaDevices.prototype.getUserMedia = async () => {
        throw new DOMException('raw english', n)
      }
    }, name)
  const okMic = (p) =>
    p.addInitScript(() => {
      MediaDevices.prototype.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream
    })
  const begin = async (p) => {
    await p.goto(base, { waitUntil: 'load' })
    await p.getByRole('button', { name: 'Okumaya başla' }).click()
  }
  const sees = (p, text, timeout = 8000) =>
    p
      .getByText(text)
      .first()
      .waitFor({ timeout })
      .then(() => true)
      .catch(() => false)

  // Model hiç gelmese de (yanıtsız istek) izin reddi hemen görünür.
  let p = await fresh(async (p) => {
    await p.route('https://tilawa.dev/**', () => {})
    await failMic(p, 'NotAllowedError')
  })
  await begin(p)
  check('mikrofon reddi indirme beklenmeden görünür', await sees(p, 'Mikrofon izni verilmedi'))
  await p.context().close()

  p = await fresh(async (p) => {
    await p.route('https://tilawa.dev/**', () => {})
    await failMic(p, 'NotFoundError')
  })
  await begin(p)
  check('mikrofon yoksa Türkçe ileti', await sees(p, 'Mikrofon bulunamadı'))
  await p.context().close()

  p = await fresh(async (p) => {
    await p.route('https://tilawa.dev/**', (r) => r.abort())
    await okMic(p)
  })
  await begin(p)
  check('model inmezse Türkçe ileti', await sees(p, 'Ses modeli yüklenemedi'))
  check('hata ekranında yenileme düğmesi', await p.getByRole('button', { name: 'Sayfayı yenile' }).isVisible())
  await p.context().close()

  p = await fresh(async (p) => {
    await p.route('https://tilawa.dev/**', () => {})
    await p.route('**/text/*.json', (r) => r.fulfill({ status: 503, body: '' }))
    await okMic(p)
  })
  await begin(p)
  check('sure metni gelmezse Türkçe ileti', await sees(p, 'Sure metni yüklenemedi'))
  await p.context().close()

  p = await fresh((p) => p.route('**/assets/index*.js', (r) => r.fulfill({ status: 404, body: '' })))
  await p.goto(base, { waitUntil: 'load' })
  const opacity = () => p.locator('.boot').evaluate((e) => Number(getComputedStyle(e).opacity))
  const early = await opacity()
  await p.waitForTimeout(5000)
  check('uygulama dosyası gelmezse yenileme notu', early === 0 && (await opacity()) === 1, `${early} → ${await opacity()}`)
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT })
  await p.context().close()

  // Listeden seçilen pasaj: form ekranın dışındaysa görünür olur.
  p = await fresh((p) =>
    p.addInitScript(() => {
      const entry = (surah) => ({ surah, fromAyah: 1, toAyah: 3, at: 1, score: 100, mistakes: 0 })
      localStorage.setItem('ezber:history', JSON.stringify([108, 110, 112].map(entry)))
    }),
  )
  await p.goto(base, { waitUntil: 'load' })
  check('açılınca yükleniyor notu silinir', (await p.locator('.boot').count()) === 0)
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await p.getByRole('button', { name: /İhlâs/ }).click()
  await p.waitForTimeout(1200)
  const top = (await p.getByText('Sure', { exact: true }).boundingBox())?.y ?? -1
  check('listeden seçince form görünür', top > 56 && top < 700, `sure alanı y=${Math.round(top)}`)
  await p.context().close()
}

try {
  if (!part || part === '3') await part3()
  if (!part || part === '1') await part1()
  if (!part || part === '2') await part2()
} catch (e) {
  failed++
  console.log('İSTİSNA:', e.message.split('\n')[0])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true }).catch(() => {})
}
console.log('konsol:', logs.length ? logs.join('\n') : 'temiz')
await browser.close()
console.log(failed ? `${failed} denetim başarısız` : 'hepsi geçti')
process.exit(failed ? 1 : 0)
