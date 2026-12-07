// Ekranda gösterilen Arapça metin: Tilawa referansından (ref-v3.json, Tanzil Uthmani) sure başına küçük JSON üretir.
// Kelimeler referansın kendi `w` dizisidir, yani Tilawa'nın WordRef.word (1 tabanlı) indeksleriyle birebir aynıdır.
// Çıktı: public/text/<sure>.json → { surah, ayahs: string[][] } (src/lib/progress.ts SurahText). `npm run text`.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface RefAyah {
  s: number
  a: number
  w: string[]
}

const ref = JSON.parse(await readFile('node_modules/@tilawa/core/assets/ref-v3.json', 'utf8')) as {
  version: string
  ayahs: RefAyah[]
}
const outDir = join('public', 'text')
await mkdir(outDir, { recursive: true })

const bySurah = new Map<number, string[][]>()
for (const { s, a, w } of ref.ayahs) {
  const ayahs = bySurah.get(s) ?? []
  if (a !== ayahs.length + 1) throw new Error(`Sıra dışı ayet: ${s}:${a}`)
  if (!w.length) throw new Error(`Boş ayet: ${s}:${a}`)
  ayahs.push(w)
  bySurah.set(s, ayahs)
}
let total = 0
for (const [surah, ayahs] of bySurah) {
  total += ayahs.length
  await writeFile(join(outDir, `${surah}.json`), JSON.stringify({ surah, ayahs }))
}
if (bySurah.size !== 114 || total !== 6236) throw new Error(`${bySurah.size} sure, ${total} ayet (beklenen 114 / 6236)`)
console.log(`${bySurah.size} sure, ${total} ayet (${ref.version}) → ${outDir}`)
