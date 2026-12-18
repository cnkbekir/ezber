// "Okumayı indir" dosyasını (src/lib/take.ts, ezber.take/1) açar: sesi ve olayları ayırır, özet ve zaman çizelgesi yazar.
// Kullanım: node scripts/take.mjs <ezber-....json> [çıktı klasörü]
//   çıktı: audio.wav (motorun duyduğu ses; e2e-wav.mjs ile yeniden oynatılabilir), events.json
// Kelime metni public/text/<sure>.json'dan gelir (`npm run text`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const [file, outArg] = process.argv.slice(2)
if (!file) {
  console.error('kullanım: node scripts/take.mjs <ezber-....json> [çıktı klasörü]')
  process.exit(2)
}
const take = JSON.parse(readFileSync(file, 'utf8'))
if (take.schema !== 'ezber.take/1') throw new Error(`beklenmeyen şema: ${take.schema}`)
const out = outArg ?? basename(file, '.json')
mkdirSync(out, { recursive: true })
const wav = Buffer.from(take.audio.wavBase64, 'base64')
writeFileSync(join(out, 'audio.wav'), wav)
writeFileSync(join(out, 'events.json'), JSON.stringify(take.events, null, 1))

const { surah, fromAyah, toAyah } = take.session.passage
const textFile = `public/text/${surah}.json`
const ayahs = existsSync(textFile) ? JSON.parse(readFileSync(textFile, 'utf8')).ayahs : null
const word = (r) => (r ? `${r.ayah}:${r.word} ${ayahs?.[r.ayah - 1]?.[r.word - 1] ?? ''}` : '-')
const sec = (ms) => (ms / 1000).toFixed(2).padStart(6)

// Ses seviyesi: PCM16, 44 baytlık başlık. Yarım saniyelik pencerelerde RMS (dBFS).
const pcm = new Int16Array(wav.buffer, wav.byteOffset + 44, (wav.length - 44) >> 1)
const db = (from, to) => {
  let e = 0
  for (let i = from; i < to; i++) e += (pcm[i] / 32768) ** 2
  return 10 * Math.log10(e / Math.max(1, to - from) + 1e-12)
}
let peak = 0
for (const v of pcm) peak = Math.max(peak, Math.abs(v))
const win = 8000
const windows = []
for (let i = 0; i + win <= pcm.length; i += win) windows.push(db(i, i + win))
const loud = windows.filter((d) => d > -60).sort((a, b) => a - b)
const median = loud.length ? loud[loud.length >> 1] : -Infinity

console.log(`dosya: ${file} → ${out}/`)
console.log(`uygulama: ${take.app.host} ${take.app.build ?? ''}`)
console.log(`tarayıcı: ${take.app.userAgent}`)
console.log(`mikrofon: ${take.mic?.label || '?'} ${JSON.stringify(take.mic?.settings ?? {})}`)
console.log(`pasaj: ${surah} ${fromAyah}-${toAyah}, telaffuz: ${JSON.stringify(take.session.pronunciation)}`)
console.log(
  `ses: ${(take.audio.durationMs / 1000).toFixed(1)} sn, başlangıç ${take.audio.startMs} ms${take.audio.truncated ? ', KESİK' : ''}`,
)
console.log(
  `seviye: tepe ${(20 * Math.log10(peak / 32768 + 1e-12)).toFixed(1)} dBFS, konuşma (0,5 sn RMS medyanı) ${median.toFixed(1)} dBFS`,
)
console.log(
  `seviye/sn: ${windows
    .map((d, i) => (i % 2 ? '' : `${i / 2}:${Math.round(d)}`))
    .filter(Boolean)
    .join(' ')}`,
)

console.log('\nzaman çizelgesi (oturum sn):')
let lastLock = null
for (const e of take.events) {
  if (e.type === 'position') {
    const top = e.observed?.[0]
    const key = `${e.state} ${word(top?.word)}`
    if (key === lastLock && !e.withdrawn?.length) continue
    lastLock = key
    const span = top?.span?.start ? ` (koşu ${word(top.span.start)})` : ''
    const withdrawn = e.withdrawn?.length ? `  geri çekilen: ${e.withdrawn.map(word).join(', ')}` : ''
    console.log(`${sec(e.timeMs)}  konum  ${e.state.padEnd(9)} ${word(top?.word)}${span}${withdrawn}`)
  } else if (e.type === 'checker') {
    const extra = [e.due && 'due', e.expected && `beklenen ${e.expected}`, e.observed && `duyulan ${e.observed}`]
      .filter(Boolean)
      .join(', ')
    console.log(
      `${sec(e.timeMs)}  denetim ${e.state.padEnd(9)} ${e.errorClass.padEnd(16)} ${word(e.location)}${extra ? `  (${extra})` : ''}  #${e.id}`,
    )
  } else if (e.type !== 'capabilities') {
    console.log(`${sec(e.timeMs ?? 0)}  ${e.type}`)
  }
}

const r = take.result
if (r) {
  console.log('\nsonuç:')
  for (const m of r.mistakes) console.log(`  hata  ${m.kind.padEnd(8)} ${word(m.at)}`)
  for (const n of r.notes) console.log(`  not   ${n.errorClass.padEnd(8)} ${word(n.at)}`)
  r.marks.forEach((row, i) => console.log(`  ayet ${fromAyah + i}: ${row.join(' ')}`))
}
