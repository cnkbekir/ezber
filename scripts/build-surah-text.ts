// Ekranda gösterilen Arapça metin: Tilawa'nın kendi referansından (Tanzil Uthmani) sure başına küçük JSON üretir.
// Kelimeler motorun yüklediği dizinin aynısıdır (`loadReferenceIndex`), yani WordRef.word (1 tabanlı) indeksleriyle birebir.
// Çıktı: public/text/<sure>.json → { surah, ayahs: string[][] } (src/lib/progress.ts SurahText). `npm run text`.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadReferenceIndex, REFERENCE } from '@tilawa/core'

const file = join('node_modules/@tilawa/core/assets', REFERENCE.path.split('/').pop()!)
const { version, words, wordText } = loadReferenceIndex(JSON.parse(await readFile(file, 'utf8')))
if (!wordText || wordText.length !== words.length) throw new Error(`${version}: kelime metni eksik`)
const outDir = join('public', 'text')
await mkdir(outDir, { recursive: true })

const bySurah = new Map<number, string[][]>()
words.forEach(({ surah, ayah, word }, i) => {
  const ayahs = bySurah.get(surah) ?? []
  if (word === 1) ayahs.push([])
  const row = ayahs.at(-1)
  const text = wordText[i]
  if (!row || ayah !== ayahs.length || word !== row.length + 1 || !text)
    throw new Error(`Sıra dışı kelime: ${surah}:${ayah}:${word}`)
  row.push(text)
  bySurah.set(surah, ayahs)
})
let total = 0
for (const [surah, ayahs] of bySurah) {
  total += ayahs.length
  await writeFile(join(outDir, `${surah}.json`), JSON.stringify({ surah, ayahs }))
}
if (bySurah.size !== 114 || total !== 6236) throw new Error(`${bySurah.size} sure, ${total} ayet (beklenen 114 / 6236)`)
console.log(`${bySurah.size} sure, ${total} ayet (${version}) → ${outDir}`)
