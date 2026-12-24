// Tilawa sürümlerini aynı seslerle karşılaştırır: motor Node'da koşar, işaretleri uygulamanın kendi progress.ts'i verir.
//   python3 scripts/bench-set.py dev
//   npm i --prefix e2e-wav/bench/3.0.0 @tilawa/core@3.0.0 onnxruntime-node@1.30.0
//   for i in 0 1 2 3; do echo $i; done | xargs -P 4 -I{} node scripts/bench.mjs run 3.0.0 dev {}/4
//   node scripts/bench.mjs report 3.0.0-dev                 # olaylar kayıtlı: progress.ts değişince motoru yeniden koşma
// PHONE=1: telefon benzeri ses (dar bant, düşük seviye, gürültü). PRON=1: Telaffuz Modu, yalnız temiz okumalar.
// Seti hazırlayan ve türleri açıklayan: scripts/bench-set.py.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { applyEvent, createProgress, summarize } from '../src/lib/progress.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const bench = `${root}e2e-wav/bench/`
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const [mode, ...args] = process.argv.slice(2)
const passageOf = (m) => ({ surah: m.surah, fromAyah: m.fromAyah, toAyah: m.toAyah })
const wordCounts = (m) =>
  json(`${root}public/text/${m.surah}.json`)
    .ayahs.slice(m.fromAyah - 1, m.toAyah)
    .map((a) => a.length)

/** Dar bant (~300-3000 Hz'e yakın), -12 dB ve sabit gürültü; her koşuda aynı. */
function phone(pcm) {
  const out = new Float32Array(pcm.length)
  let seed = 7
  let low = 0
  let high = 0
  let prev = 0
  for (let i = 0; i < pcm.length; i++) {
    low += 0.55 * (pcm[i] * 0.25 - low)
    high = 0.93 * (high + low - prev)
    prev = low
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    out[i] = high + (seed / 0x7fffffff - 0.5) * 0.012
  }
  return out
}

async function run(version, set, shard = '0/1') {
  const [index, shards] = shard.split('/').map(Number)
  const { createTilawa } = await import(`${bench}${version}/node_modules/@tilawa/core/dist/node.js`)
  const tilawa = await createTilawa({ tier: 'lite', telemetry: false, cacheDir: `${bench}models` })
  const policy = process.env.PRON === '1' ? { pronunciation: true } : undefined
  const out = []
  const list = json(`${bench}${set}.json`).filter((m) => !policy || m.kind === 'clean')
  for (const m of list.filter((_, i) => i % shards === index)) {
    const raw = readFileSync(`${bench}${set}/${m.id}.pcm`)
    let pcm = Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw.readInt16LE(i * 2) / 32768)
    if (process.env.PHONE === '1') pcm = phone(pcm)
    const session = tilawa.startMemorization(passageOf(m), policy)
    const events = []
    let at = 0
    session.subscribe((e) => events.push({ at, ...e }))
    const t0 = performance.now()
    for (let i = 0; i < pcm.length; i += 1280) {
      at = Math.round((Math.min(i + 1280, pcm.length) / 16000) * 1000)
      await session.pushAudio(pcm.subarray(i, i + 1280), 16000)
    }
    await session.end()
    out.push({ ...m, cpu: (performance.now() - t0) / 1000, events })
  }
  await tilawa.dispose()
  mkdirSync(`${bench}out`, { recursive: true })
  const tag = `${version}-${set}${process.env.PHONE === '1' ? '-phone' : ''}${policy ? '-pron' : ''}`
  writeFileSync(`${bench}out/${tag}.${index}.json`, JSON.stringify(out))
}

function report(tag) {
  const table = {}
  const details = []
  const lags = []
  let sec = 0
  let cpu = 0
  let notes = 0
  for (const file of readdirSync(`${bench}out`).filter((f) => f.startsWith(`${tag}.`)))
    for (const r of json(`${bench}out/${file}`)) {
      sec += r.sec
      cpu += r.cpu
      let state = createProgress(passageOf(r), wordCounts(r))
      const shown = {}
      for (const e of r.events) {
        state = applyEvent(state, e)
        if (r.kind === 'clean')
          state.marks.forEach((row, a) => row.forEach((k, w) => k !== 'hidden' && (shown[`${a + r.fromAyah}:${w + 1}`] ??= e.at)))
      }
      for (const [id, at] of Object.entries(shown)) if (r.wordEnd[id]) lags.push(at - r.wordEnd[id])
      const row = (table[r.kind] ??= {
        kayıt: 0,
        yakalanan: 0,
        'emin değil': 0,
        kaçan: 0,
        'yanlış alarm': 0,
        'yanlış emin değil': 0,
        açılmayan: 0,
      })
      row.kayıt++
      notes += summarize(state).notes
      const t = r.truth
      const inTruth = (a, w) => !!t && a === t.ayah && w >= t.word && w <= (t.to ?? t.word)
      let sure = 0
      let doubt = 0
      state.marks.forEach((marks, i) =>
        marks.forEach((k, w) => {
          const [a, n] = [i + r.fromAyah, w + 1]
          const bad = k === 'wrong' || k === 'omitted' || k === 'due'
          if (inTruth(a, n)) {
            if (bad) sure++
            else if (k === 'doubt') doubt++
            return
          }
          if (bad) row['yanlış alarm']++
          else if (k === 'doubt') row['yanlış emin değil']++
          else if (k === 'hidden') row.açılmayan++
          if (bad || k === 'doubt') details.push(`${r.id} ${a}:${n} ${k}`)
        }),
      )
      if (!t) continue
      if (sure * 2 >= (t.to ?? t.word) - t.word + 1) row.yakalanan++
      else if (sure || doubt) row['emin değil']++
      else {
        row.kaçan++
        details.push(`${r.id} ${t.ayah}:${t.word} kaçtı`)
      }
    }
  lags.sort((a, b) => a - b)
  const lag = (q) => lags[Math.floor(lags.length * q)]
  console.log(
    `\n${tag}: ${Math.round(sec / 60)} dk ses, gerçek zamanın ${(sec / cpu).toFixed(1)} katı hız, ${notes} telaffuz notu`,
  )
  console.log(`kelime, okunuşunun bitişine göre açılma: medyan ${lag(0.5)} ms, %90 ${lag(0.9)} ms`)
  console.table(table)
  if (process.env.DETAILS) console.log(details.join('\n'))
}

if (mode === 'run' && args.length >= 2) await run(...args)
else if (mode === 'report' && args.length) args.forEach(report)
else {
  console.error('kullanım: node scripts/bench.mjs run <sürüm klasörü> <set> [parça/toplam] | report <sürüm-set>...')
  process.exit(2)
}
