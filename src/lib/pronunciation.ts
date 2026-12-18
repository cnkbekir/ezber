// Telaffuz notlarının Türkçe etiketi ve açıklaması. Saf modül (progress.test.ts dener).
// Ses yanlışlarında `expected`/`observed` kelimenin fonem dizisidir: Arap harfleri, kısa ünlüler `a i u`, uzunlar `A I U`
// (node_modules/@tilawa/core/dist/engine/pronunciation.js, MAKHARIJ_TABLE).
import type { PronunciationErrorClass } from '@tilawa/core'
import type { Mistake, PronNote, ProgressState, WordRef } from './progress'

/** `all`: bütün sınıflar. `letters`: yalnız hareke, uzun ünlü, harf ve şedde (med ve tecvid notları gösterilmez). */
export type PronunciationScope = 'all' | 'letters'
const LETTER_CLASSES: readonly PronunciationErrorClass[] = [
  'short_vowel',
  'long_vowel',
  'vowel_length',
  'consonant_h_ha',
  'consonant_ain_hamza',
  'consonant_sad_sin',
  'consonant_dad_dal',
  'consonant_ta_ta',
  'consonant_qaf_kaf',
  'consonant_dhal_zay',
  'consonant_tha_sin',
  'consonant_zha_dhal',
  'consonant_kha_ha',
  'consonant_shin_sin',
  'missing_shadda',
]

/** Tilawa `SessionPolicy.pronunciation` değeri. */
export function pronunciationPolicy(
  enabled: boolean,
  scope: PronunciationScope,
): boolean | { classes: readonly PronunciationErrorClass[] } {
  if (!enabled) return false
  return scope === 'letters' ? { classes: LETTER_CLASSES } : true
}

const LABEL: Record<string, string> = {
  short_vowel: 'Hareke',
  long_vowel: 'Uzun ünlü',
  vowel_length: 'Uzatma',
  missing_shadda: 'Şedde',
  madd_natural: 'Med',
  tafkheem: 'Kalın/ince',
  ghunna: 'Gunne',
  qalqalah: 'Kalkale',
}

export function noteLabel(errorClass: string): string {
  return LABEL[errorClass] ?? (errorClass.startsWith('consonant_') ? 'Harf' : 'Telaffuz')
}

const SOUND: Record<string, string> = {
  a: 'fetha',
  i: 'kesra',
  u: 'ötre',
  A: 'uzun elif (â)',
  I: 'uzun yâ (î)',
  U: 'uzun vâv (û)',
}
const sound = (p: string) => SOUND[p] ?? p

/** İki fonem dizisi arasındaki tek farkı bulur: değişen ses ya da okunmayan tek ses. Birden çok fark varsa null. */
function singleDiff(expected: string, observed: string): { want: string; got: string | null } | null {
  const e = Array.from(expected)
  const o = Array.from(observed)
  if (e.length === o.length) {
    const at = e.flatMap((p, i) => (p === o[i] ? [] : [i]))
    return at.length === 1 ? { want: e[at[0]!]!, got: o[at[0]!]! } : null
  }
  if (e.length === o.length + 1) {
    let i = 0
    while (i < o.length && e[i] === o[i]) i++
    return e.slice(i + 1).join('') === o.slice(i).join('') ? { want: e[i]!, got: null } : null
  }
  return null
}

const TAJWEED: Record<string, string> = {
  'tafkheem:mofakham': 'Kalın okunmalı',
  'tafkheem:low_mofakham': 'Kalın okunmalı',
  'tafkheem:moraqaq': 'İnce okunmalı',
  'ghunna:held': 'Gunne tutulmalı',
  'ghunna:nasal': 'Genizden okunmalı',
  'qalqalah:sughra': 'Kalkale yapılmalı',
  'qalqalah:kubra': 'Kalkale yapılmalı',
}

/** Notun kısa açıklaması; çıkarılamıyorsa boş dize (yalnız etiket gösterilir). */
export function noteDetail(note: PronNote): string {
  if (note.madd) {
    const { held, expected, direction } = note.madd
    const h = Math.round(held * 10) / 10
    return direction === 'short'
      ? `Kısa tutuldu: yaklaşık ${h} hareke, en az ${expected.min} olmalı`
      : `Uzun tutuldu: yaklaşık ${h} hareke, en çok ${expected.max} olmalı`
  }
  if (note.errorClass === 'missing_shadda') return 'Şedde okunmadı'
  const tajweed = TAJWEED[`${note.errorClass}:${note.expected}`]
  if (tajweed) return tajweed
  if (note.expected === undefined || note.observed === undefined) return ''
  const d = singleDiff(note.expected, note.observed)
  if (!d) return ''
  return d.got === null ? `${sound(d.want)} okunmadı` : `${sound(d.want)} yerine ${sound(d.got)}`
}

const same = (a: WordRef, b: WordRef) => a.surah === b.surah && a.ayah === b.ayah && a.word === b.word

export interface WordInfo {
  label: string
  detail: string
  /** Yanlış kelimede duyulan söz (Arapça). */
  heard?: string
}

/** Bir kelimeye dokununca gösterilecek açıklamalar: yanlış kelimede ne duyulduğu ve telaffuz notları. */
export function wordInfo(state: Pick<ProgressState, 'mistakes' | 'notes'>, at: WordRef): WordInfo[] {
  const wrong: WordInfo[] = state.mistakes
    .filter((m: Mistake) => m.kind === 'wrong' && same(m.at, at))
    .map((m) => (m.observed ? { label: 'Yanlış', detail: 'Şöyle duyuldu:', heard: m.observed } : { label: 'Yanlış', detail: '' }))
  const notes = state.notes.filter((n) => same(n.at, at)).map((n) => ({ label: noteLabel(n.errorClass), detail: noteDetail(n) }))
  return [...wrong, ...notes]
}
