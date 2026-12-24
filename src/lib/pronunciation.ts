// Telaffuz notlarının Türkçe etiketi ve açıklaması. Saf modül (progress.test.ts dener).
// `expected`/`observed` kelimenin fonem dizisidir (tilawa-hafs-v6-45): Arap harfleri, kısa ünlüler `a i u`, uzunlar `ā ī ū`,
// kalın lâm/râ `ɫ ʀ`, gizlenen nûn/mîm `ŋ ɱ`, kalkaleli harfler `Q T B J D`, konuşma dışı ses `§`
// (node_modules/@tilawa/core/dist/engine/pronunciation.js).
import type { PronunciationErrorClass } from '@tilawa/core'
import { openDoubts } from './progress'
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
  'consonant_other',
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
  ā: 'uzun elif (â)',
  ī: 'uzun yâ (î)',
  ū: 'uzun vâv (û)',
}
/** Okunuş çeşitlerinin yazıdaki harfi. */
const LETTER: Record<string, string> = { ɫ: 'ل', ʀ: 'ر', ŋ: 'ن', ɱ: 'م', Q: 'ق', T: 'ط', B: 'ب', J: 'ج', D: 'د' }
const sound = (p: string) => SOUND[p] ?? LETTER[p] ?? p

const VOWEL: Record<string, string> = { a: '\u064E', i: '\u0650', u: '\u064F', ā: '\u064Eا', ī: '\u0650ي', ū: '\u064Fو' }
/** Fonem dizisini harekeli Arapça yazıya çevirir ("duyulan" sözü göstermek için; imlâ değil, okunuş). */
export function phonemesToArabic(phonemes: string): string {
  let out = ''
  let prev = '' // son ünsüz; ünlüden sonra boş
  for (const p of phonemes) {
    if (p === '§') continue
    const vowel = VOWEL[p]
    if (vowel) {
      out += (prev ? '' : 'ا') + vowel
      prev = ''
      continue
    }
    const letter = LETTER[p] ?? p
    out += letter === prev ? '\u0651' : letter
    prev = letter
  }
  return out
}

interface Diff {
  /** null: fazladan ses. */
  want: string | null
  got: string | null
}
/**
 * Beklenen ve duyulan dizinin tek farkı. `expected` kelimenin bağlı okunuşudur; okuyucu kelimede durduysa `observed` son
 * harekesiz halden türer, o yüzden sondan en çok iki ses eksik de denenir.
 */
function findDiff(expected: string, observed: string): Diff | null {
  for (const cut of [0, 1, 2]) {
    const d = singleDiff(cut ? expected.slice(0, -cut) : expected, observed)
    if (d) return d
  }
  return null
}

/** İki fonem dizisi arasındaki tek farkı bulur: değişen, okunmayan ya da fazladan tek ses. Birden çok fark varsa null. */
function singleDiff(expected: string, observed: string): Diff | null {
  const e = Array.from(expected)
  const o = Array.from(observed)
  if (e.length === o.length) {
    const at = e.flatMap((p, i) => (p === o[i] ? [] : [i]))
    return at.length === 1 ? { want: e[at[0]!]!, got: o[at[0]!]! } : null
  }
  if (e.length === o.length + 1) return missing(e, o, (p) => ({ want: p, got: null }))
  if (o.length === e.length + 1) return missing(o, e, (p) => ({ want: null, got: p }))
  return null
}

/** `short`, `long`'dan tek ses çıkarılmışsa o ses. */
function missing(long: string[], short: string[], diff: (p: string) => Diff): Diff | null {
  let i = 0
  while (i < short.length && long[i] === short[i]) i++
  return long.slice(i + 1).join('') === short.slice(i).join('') ? diff(long[i]!) : null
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
  // 3.0 süreyi ölçü olarak vermez ve yalnız eksik tutulanı bildirir.
  if (note.errorClass === 'madd_natural') return 'Med kısa tutuldu'
  if (note.errorClass === 'ghunna') return 'Gunne yeterince tutulmadı'
  if (note.expected === undefined || note.observed === undefined) return ''
  const d = findDiff(note.expected, note.observed)
  if (!d) return ''
  if (d.want === null) return `Fazladan ${sound(d.got!)}`
  if (note.errorClass === 'tafkheem') return `${sound(d.want)} ${'ɫʀ'.includes(d.want) ? 'kalın' : 'ince'} okunmalı`
  if (note.errorClass === 'qalqalah') return `${sound(d.want)} ${'QTBJD'.includes(d.want) ? 'kalkaleli' : 'kalkalesiz'} okunmalı`
  return d.got === null ? `${sound(d.want)} okunmadı` : `${sound(d.want)} yerine ${sound(d.got)}`
}

const same = (a: WordRef, b: WordRef) => a.surah === b.surah && a.ayah === b.ayah && a.word === b.word

export interface WordInfo {
  label: string
  detail: string
  /** Yanlış kelimede duyulan söz (Arapça). */
  heard?: string
}

/** Bir kelimeye dokununca gösterilecek açıklamalar: yanlış ya da şüpheli kelimede ne duyulduğu ve telaffuz notları. */
export function wordInfo(state: ProgressState, at: WordRef): WordInfo[] {
  const wrong: WordInfo[] = state.mistakes
    .filter((m: Mistake) => m.kind === 'wrong' && same(m.at, at))
    .map((m) =>
      m.observed
        ? { label: 'Yanlış', detail: 'Şöyle duyuldu:', heard: phonemesToArabic(m.observed) }
        : { label: 'Yanlış', detail: '' },
    )
  const doubts: WordInfo[] = openDoubts(state)
    .filter((d) => same(d.at, at))
    .map((d) =>
      d.kind === 'wrong' && d.observed
        ? { label: 'Emin değil', detail: 'Yanlış okunmuş olabilir, şöyle duyuldu:', heard: phonemesToArabic(d.observed) }
        : { label: 'Emin değil', detail: 'Atlanmış ya da yanlış okunmuş olabilir' },
    )
  const notes = state.notes.filter((n) => same(n.at, at)).map((n) => ({ label: noteLabel(n.errorClass), detail: noteDetail(n) }))
  return [...wrong, ...doubts, ...notes]
}
