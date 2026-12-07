import { SURAHS } from './surahs'
import type { Passage } from './progress'

/** Türkçe aramada şapka ve büyük/küçük harf farkını yok sayar (Fatiha = Fâtiha, İhlas = ihlâs). */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/['’`-]/g, '')
}

export function surahName(no: number): string {
  return SURAHS[no - 1]?.name ?? `Sure ${no}`
}

export function passageLabel(p: Passage): string {
  const n = SURAHS[p.surah - 1]?.ayahCount
  const range =
    p.fromAyah === 1 && p.toAyah === n ? 'tamamı' : p.fromAyah === p.toAyah ? `${p.fromAyah}. ayet` : `${p.fromAyah}–${p.toAyah}`
  return `${surahName(p.surah)} · ${range}`
}

export const arabicNumber = (n: number) => n.toLocaleString('ar-EG')

/** Aynı uzunlukta sonraki aralık; sure bittiyse null. */
export function nextPassage(p: Passage): Passage | null {
  const n = SURAHS[p.surah - 1]?.ayahCount ?? 0
  if (p.toAyah >= n) return null
  const len = p.toAyah - p.fromAyah + 1
  return { surah: p.surah, fromAyah: p.toAyah + 1, toAyah: Math.min(n, p.toAyah + len) }
}
