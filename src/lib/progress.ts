// Tilawa olaylarından okuma ilerlemesi ve hata işaretleri. Saf modül: Tilawa'yı import etmez, Vue'suz test edilir
// (progress.test.ts). Olayların anlamı: node_modules/@tilawa/core/dist/engine/events.d.ts.
// - position.observed[0].word: en son okunan kelime; span.start: o koşunun (kesintisiz okumanın) başladığı kelime.
// - position.withdrawn (2.1): okuyucu bildirilen yerden başka bir ayetten başlayınca, önceden açılmış ama aslında okunmamış
//   kelimeler; yeniden gizlenir.
// - checker: `confirmed` gösterilir; `suspected` + `due` (2.1) eksik kelimenin "borç" olarak erken gösterimidir, `resolved`
//   ya da `uncertain` gelirse geri alınır. WordRef 1 tabanlıdır.
// - `uncertain` (3.0): dinleyici hatayı duydu, doğrulayıcı kesinleştirmedi. Güveni yüksekse (`DOUBT_CONFIDENCE`) kelime doğru
//   gösterilmez, `doubt` ("emin değil") işaretlenir: hata sayılmaz, puanı düşürmez, okuyucu kendisi kontrol eder.
// - Telaffuz Modu (2.2+, oturum `pronunciation: true` ile açılırsa): hareke, harf, şedde, med ve tecvid sınıfları da
//   `checker` olayı olarak gelir. Bunlar ezber hatası değildir: `notes`'a yazılır, kelime `pron` işaretlenir, skor değişmez.

export type WordMark = 'hidden' | 'read' | 'wrong' | 'omitted' | 'due' | 'pron' | 'doubt'
export interface Passage {
  surah: number
  fromAyah: number
  toAyah: number
}
export interface WordRef {
  surah: number
  ayah: number
  word: number
}
/** public/text/<sure>.json (scripts/build-surah-text.ts): kelimeler Tilawa referansının kendi dizisidir. */
export interface SurahText {
  surah: number
  ayahs: string[][]
}
export type MistakeKind = 'wrong' | 'omitted' | 'added' | 'skipped'
export interface Mistake {
  id: string
  kind: MistakeKind
  at: WordRef
  expected?: string
  observed?: string
}
export interface MaddDetail {
  held: number
  expected: { min: number; max: number }
  direction: 'short' | 'long'
  rule: string
}
/** Telaffuz notu: kelime doğru hatırlandı ama bir sesi, şeddesi, meddi ya da tecvidi tutmadı. */
export interface PronNote {
  id: string
  errorClass: string
  at: WordRef
  /** Ses yanlışlarında kelimenin yazılan ve duyulan fonem dizisi; tecvidde sınıf adı. */
  expected?: string
  observed?: string
  madd?: MaddDetail
}
/** Motorun kesinleştiremediği yanlış ya da eksik kelime. */
export interface Doubt extends Mistake {
  /** Şüphe doğduğunda okunmuş koşu sayısı: kelime sonraki bir koşuda yeniden okunursa şüphe kalkar. */
  runs: number
}
/** Onaylanmamış eksik: işaretlenen aralık [from, to] (düz indeks) ve altındaki işaretler. */
export interface Debt {
  mistake: Mistake
  from: number
  to: number
  /** Aralıktaki kelimelerin borç olmasaydı taşıyacağı işaretler; okuyucu geri dönüp okudukça güncellenir. */
  under: WordMark[]
}
export interface ProgressState {
  passage: Passage
  /** [ayah - fromAyah][word - 1] */
  marks: WordMark[][]
  tracking: 'waiting' | 'following' | 'lost'
  /** Onaylanmış ve düzeltilmemiş hatalar, geliş sırasıyla. */
  mistakes: Mistake[]
  /** Onaylanmış telaffuz notları (Telaffuz Modu), geliş sırasıyla. */
  notes: PronNote[]
  /** Kesinleşmemiş ama güveni yüksek hatalar, geliş sırasıyla. */
  doubts: Doubt[]
  /** Henüz onaylanmamış ama okuyucunun geçtiği eksikler (due), olay id'siyle. */
  owed: Record<string, Debt>
  /** En ileri kilitli konumun düz indeksi (ayetler uç uca). */
  last: number | null
  /** Son kilitli kelime (ekranı ona kaydırmak için). */
  current: WordRef | null
  /** İleri sıçramalarda atlanan aralıklar [ilk, son] (düz indeks). */
  gaps: [number, number][]
  /** Kesintisiz okumaların (koşuların) başladığı kelimeler, geliş sırasıyla (düz indeks). */
  runs: number[]
}

interface Candidate {
  word: WordRef
  span?: { start: WordRef }
}
export type TilawaEventLike =
  | {
      type: 'position'
      state: 'acquiring' | 'locked' | 'ambiguous' | 'lost'
      observed: Candidate[]
      withdrawn?: WordRef[]
    }
  | {
      type: 'checker'
      id: string
      state: 'suspected' | 'confirmed' | 'resolved' | 'uncertain'
      errorClass: string
      location: WordRef
      expected?: string
      observed?: string
      due?: true
      confidence?: number
      madd?: MaddDetail
    }
  | { type: string }

const KIND: Record<string, MistakeKind> = {
  wrong_word: 'wrong',
  omitted_word: 'omitted',
  added_word: 'added',
  skipped_passage: 'skipped',
}
/** Bu kadar kelimeye kadar boşluk "motor bir kelimeyi kaçırdı" sayılıp okundu açılır; büyüğü atlanan aralıktır. */
const JUMP_MIN_WORDS = 2
/**
 * `uncertain` olayının "emin değil" gösterilmesi için alt sınır. Ölçüm (3.0.0, README "Ölçüm"): bu sınırın üstünde kalanların
 * çoğu gerçek hata, altındakiler çoğunlukla doğru okunan kelimeler.
 */
export const DOUBT_CONFIDENCE = 0.95
const PRON_CLASS = /^(short_vowel|long_vowel|vowel_length|consonant_\w+|missing_shadda|madd_natural|tafkheem|ghunna|qalqalah)$/
const MARK: Partial<Record<MistakeKind, WordMark>> = { wrong: 'wrong', omitted: 'omitted', skipped: 'omitted' }

export function defaultRange(ayahCount: number): { fromAyah: 1; toAyah: number } {
  return { fromAyah: 1, toAyah: Math.min(10, ayahCount) }
}

export function createProgress(passage: Passage, wordCounts: number[]): ProgressState {
  return {
    passage,
    marks: wordCounts.map((n) => Array.from({ length: n }, () => 'hidden' as WordMark)),
    tracking: 'waiting',
    mistakes: [],
    notes: [],
    doubts: [],
    owed: {},
    last: null,
    current: null,
    gaps: [],
    runs: [],
  }
}

function indexOf(state: ProgressState, ref: WordRef | undefined): number | null {
  if (!ref) return null
  const { surah, fromAyah, toAyah } = state.passage
  if (ref.surah !== surah || ref.ayah < fromAyah || ref.ayah > toAyah) return null
  const a = ref.ayah - fromAyah
  const w = ref.word - 1
  if (w < 0 || w >= (state.marks[a]?.length ?? 0)) return null
  let n = w
  for (let i = 0; i < a; i++) n += state.marks[i]!.length
  return n
}

const total = (state: ProgressState) => state.marks.reduce((n, row) => n + row.length, 0)

/** marks'ı yerinde değiştirir; `only` verilirse yalnız o işaretteki kelimeler değişir. */
function setFlat(marks: WordMark[][], from: number, to: number, mark: WordMark, only?: WordMark) {
  let n = 0
  for (const row of marks) {
    for (let w = 0; w < row.length; w++, n++) {
      if (n < from || n > to || (only && row[w] !== only)) continue
      row[w] = mark
    }
  }
}

const cloneMarks = (marks: WordMark[][]) => marks.map((row) => row.slice())

/** Borçların altındaki `only` işaretli kelimeleri [from, to] aralığında `mark` yapar (ekranda borç görünmeye devam eder). */
function setUnder(owed: ProgressState['owed'], from: number, to: number, mark: WordMark, only: WordMark): ProgressState['owed'] {
  return Object.fromEntries(
    Object.entries(owed).map(([id, d]) => [
      id,
      { ...d, under: d.under.map((m, k) => (m === only && d.from + k >= from && d.from + k <= to ? mark : m)) },
    ]),
  )
}

/** Borcu kapatır: başka borcun örtmediği kelimeler altındaki işarete döner. */
function closeDebt(state: ProgressState, id: string): ProgressState {
  const { [id]: debt, ...owed } = state.owed
  if (!debt) return state
  const marks = cloneMarks(state.marks)
  const others = Object.values(owed)
  debt.under.forEach((mark, k) => {
    const i = debt.from + k
    if (!others.some((d) => i >= d.from && i <= d.to)) setFlat(marks, i, i, mark, 'due')
  })
  return { ...state, marks, owed }
}

/** Hatanın işaretlediği aralık: atlanan pasajda sıçrama boşluğu, diğerlerinde tek kelime. */
function markedRange(state: ProgressState, m: Mistake): [number, number] | null {
  const i = indexOf(state, m.at)
  if (i === null || !MARK[m.kind]) return null
  if (m.kind !== 'skipped') return [i, i]
  // Atlama, konumunda ya da hemen ardından başlayan sıçrama boşluğunun sonuna kadar sürer. Ayetler aynı kelimeyle
  // başlayabildiği için motor atlanan ayetin ilk kelimelerine kilitlenip sonra sıçrayabilir (Mülk 2 ve 3 "ٱلَّذِى").
  const gap = state.gaps.find(([a]) => a >= i && a - i <= JUMP_MIN_WORDS + 2)
  // Boşluk yoksa (sıçrama kısaydı ya da takipçi atlanan kelimelere yanlışlıkla kilitlendi) atlama, okuyucunun bu konumdan
  // önceki son koşusundan sonra başlayan ilk ileri koşuya kadar sürer.
  const resume = gap ? null : resumeAfter(state, i)
  if (!gap && resume === null) return [i, i]
  let end = gap ? gap[1] : resume! - 1
  // Boşluk sonraki bir ayetin ilk kelimelerinde bitiyorsa o kelimeler sıçranılan ayete aittir: önceki ayetin sonunda kes.
  let ayahStart = 0
  for (const row of state.marks) {
    if (ayahStart > i && end >= ayahStart && end - ayahStart < JUMP_MIN_WORDS) {
      end = ayahStart - 1
      break
    }
    ayahStart += row.length
  }
  return [i, end]
}

/** `i`'den sonra okumaya yeniden başlanan kelime: `i`'de ya da öncesinde başlayan son koşudan sonraki ilk ileri koşu. */
function resumeAfter(state: ProgressState, i: number): number | null {
  let last = -1
  state.runs.forEach((start, n) => {
    if (start <= i) last = n
  })
  return state.runs.slice(last + 1).find((start) => start > i) ?? null
}

/** Atlama aralığı ayet başında kesildiyse boşluğun geri kalanı (sıçranılan ayetin ilk kelimeleri) okunmuştur. */
function revealGapRest(state: ProgressState, marks: WordMark[][], m: Mistake, end: number) {
  const i = indexOf(state, m.at)
  const gap = i === null ? undefined : state.gaps.find(([a]) => a >= i && a - i <= JUMP_MIN_WORDS + 2)
  if (gap && gap[1] > end) setFlat(marks, end + 1, gap[1], 'read', 'hidden')
}

function toMistake(e: Extract<TilawaEventLike, { type: 'checker' }>, kind: MistakeKind): Mistake {
  const m: Mistake = { id: e.id, kind, at: e.location }
  if (e.expected !== undefined) m.expected = e.expected
  if (e.observed !== undefined) m.observed = e.observed
  return m
}

function applyPosition(state: ProgressState, event: Extract<TilawaEventLike, { type: 'position' }>): ProgressState {
  if (event.state === 'lost' || event.state === 'ambiguous') {
    return state.tracking === 'lost' ? state : { ...state, tracking: 'lost' }
  }
  if (event.state !== 'locked') return state
  const top = event.observed[0]
  const word = indexOf(state, top?.word)
  if (word === null) return { ...state, tracking: 'following' }
  const start = Math.min(indexOf(state, top?.span?.start) ?? word, word)
  const prev = state.last ?? -1
  const marks = cloneMarks(state.marks)
  let gaps = state.gaps
  // Koşunun başı önceki konuma yakınsa aradaki kelimeleri de aç (motor kısa kelimeyi kaçırmış olabilir); uzaksa aralık
  // atlanmıştır: gizli kalır, skipped_passage onaylanınca işaretlenir. İlk kilitte "önceki konum" pasajın başının öncesidir.
  let from = start
  if (start > prev) {
    if (start - prev - 1 <= JUMP_MIN_WORDS) from = prev + 1
    else gaps = [...gaps, [prev + 1, start - 1]]
  }
  setFlat(marks, from, word, 'read', 'hidden')
  let owed = setUnder(state.owed, from, word, 'read', 'hidden')
  let runs = state.runs.at(-1) === start ? state.runs : [...state.runs, start]
  // 2.1 declaredMove: önce açılan ama okunmamış kelimeler yeniden gizlenir (hata işaretlerine dokunulmaz).
  let last = Math.max(word, prev)
  if (event.withdrawn?.length) {
    for (const ref of event.withdrawn) {
      const i = indexOf(state, ref)
      if (i === null) continue
      setFlat(marks, i, i, 'hidden', 'read')
      owed = setUnder(owed, i, i, 'hidden', 'read')
    }
    // İlerleme artık okuyucunun gerçekten okuduğu koşudan sayılır; geri çekilen bölümdeki eski boşluklar geçersiz.
    last = word
    gaps = gaps.filter(([a]) => a >= start)
    runs = [start]
  }
  // Şüpheli kelime sonradan başlayan bir koşuda yeniden okunduysa şüphe kalkar.
  const reread = (d: Doubt) => {
    const i = indexOf(state, d.at)!
    return runs.length > d.runs && i >= start && i <= word
  }
  const doubts = state.doubts.some(reread) ? state.doubts.filter((d) => !reread(d)) : state.doubts
  return { ...state, marks, tracking: 'following', last, current: top!.word, gaps, runs, owed, doubts }
}

/**
 * Şüpheli kelimeler `doubt`, notu olanlar `pron` olur; şüphesi ya da notu kalmayanlar `read`'e döner. Hata ve borç
 * işaretlerine dokunmaz.
 */
function syncNotes(state: ProgressState): ProgressState {
  const noted = new Set(state.notes.map((n) => indexOf(state, n.at)))
  const doubted = new Set(state.doubts.map((d) => indexOf(state, d.at)))
  let changed = false
  let n = 0
  const marks = state.marks.map((row) =>
    row.map((mark) => {
      const open = mark === 'read' || mark === 'pron' || mark === 'doubt'
      const next = doubted.has(n) && (open || mark === 'hidden') ? 'doubt' : !open ? mark : noted.has(n) ? 'pron' : 'read'
      n++
      if (next !== mark) changed = true
      return next
    }),
  )
  return changed ? { ...state, marks } : state
}

function applyPronunciation(state: ProgressState, event: Extract<TilawaEventLike, { type: 'checker' }>): ProgressState {
  if (indexOf(state, event.location) === null) return state
  const known = state.notes.some((n) => n.id === event.id)
  if (event.state === 'confirmed') {
    if (known) return state
    const note: PronNote = { id: event.id, errorClass: event.errorClass, at: event.location }
    if (event.expected !== undefined) note.expected = event.expected
    if (event.observed !== undefined) note.observed = event.observed
    if (event.madd) note.madd = event.madd
    // 3.0 aynı kelimeye aynı notu ayrı kimlikle yineleyebilir: sonuncusu kalır.
    const at = indexOf(state, note.at)
    const others = state.notes.filter((n) => n.errorClass !== note.errorClass || indexOf(state, n.at) !== at)
    return syncNotes({ ...state, notes: [...others, note] })
  }
  if (known && (event.state === 'resolved' || event.state === 'uncertain')) {
    return syncNotes({ ...state, notes: state.notes.filter((n) => n.id !== event.id) })
  }
  return state
}

function applyChecker(state: ProgressState, event: Extract<TilawaEventLike, { type: 'checker' }>): ProgressState {
  if (PRON_CLASS.test(event.errorClass)) return applyPronunciation(state, event)
  const kind = KIND[event.errorClass]
  if (!kind || indexOf(state, event.location) === null) return state
  const owed = state.owed[event.id]

  if (event.state === 'suspected') {
    if (!event.due || owed || (kind !== 'omitted' && kind !== 'skipped')) return state
    const mistake = toMistake(event, kind)
    const range = markedRange(state, mistake)
    if (!range) return state
    const [from, to] = range
    // Kelime zaten başka bir borcun içindeyse altındaki işaret o borçtan alınır.
    const debts = Object.values(state.owed)
    const under = state.marks
      .flat()
      .slice(from, to + 1)
      .map((mark, k) => {
        const i = from + k
        const debt = mark === 'due' ? debts.find((d) => i >= d.from && i <= d.to) : undefined
        return debt ? debt.under[i - debt.from]! : mark
      })
    const marks = cloneMarks(state.marks)
    setFlat(marks, from, to, 'due')
    return { ...state, marks, owed: { ...state.owed, [event.id]: { mistake, from, to, under } } }
  }

  // Borç kapanır: kelimeler altındaki işarete döner (arada okunan `read`, gerisi yeniden gizli). Tek kelimelik eksik
  // düzeltildiyse o kelime okunmuştur. Atlanan bölümde `resolved` bütün bölümün okunduğunu göstermez (motor onu örtüşen
  // başka bir atlama için de gönderir): yalnız takipçinin gördüğü kelimeler açılır.
  let next = closeDebt(state, event.id)
  if (next.doubts.some((d) => d.id === event.id)) next = { ...next, doubts: next.doubts.filter((d) => d.id !== event.id) }
  if (owed && event.state === 'resolved' && kind === 'omitted') {
    const marks = cloneMarks(next.marks)
    setFlat(marks, owed.from, owed.to, 'read', 'hidden')
    next = { ...next, marks }
  }

  if (event.state === 'confirmed') {
    if (next.mistakes.some((m) => m.id === event.id)) return next
    const mistake = toMistake(event, kind)
    const marks = cloneMarks(next.marks)
    const range = markedRange(next, mistake)
    if (range) {
      setFlat(marks, range[0], range[1], MARK[kind]!)
      if (kind === 'skipped') revealGapRest(next, marks, mistake, range[1])
      // Aralık borçtan bu yana daraldıysa (okuyucu başa döndü) borcun okunmamış kelimeleri de atlanmıştır.
      if (owed && owed.to > range[1]) setFlat(marks, range[1] + 1, owed.to, MARK[kind]!, 'hidden')
    }
    return { ...next, marks, mistakes: [...next.mistakes, mistake] }
  }
  if (event.state === 'resolved') {
    const prev = next.mistakes.find((m) => m.id === event.id)
    if (!prev) return next
    const marks = cloneMarks(next.marks)
    const range = markedRange(next, prev)
    if (range) setFlat(marks, range[0], range[1], 'read')
    return { ...next, marks, mistakes: next.mistakes.filter((m) => m.id !== event.id) }
  }
  if (
    event.state === 'uncertain' &&
    (kind === 'wrong' || kind === 'omitted') &&
    (event.confidence ?? 0) >= DOUBT_CONFIDENCE &&
    !next.mistakes.some((m) => m.id === event.id)
  ) {
    // Aynı kelime için hem yanlış hem eksik şüphesi gelebilir: sonuncusu kalır.
    const at = indexOf(next, event.location)
    const others = next.doubts.filter((d) => indexOf(next, d.at) !== at)
    return { ...next, doubts: [...others, { ...toMistake(event, kind), runs: next.runs.length }] }
  }
  return next
}

export function applyEvent(state: ProgressState, event: TilawaEventLike): ProgressState {
  // Konum ve hata olayları kelimeleri `read`'e çevirebilir: notu olanlar yeniden `pron` olur.
  if (event.type === 'position' && 'observed' in event) return syncNotes(applyPosition(state, event))
  if (event.type === 'checker' && 'location' in event) return syncNotes(applyChecker(state, event))
  return state
}

/** Pasajda gizli kelime kalmadı (okundu, hatalı, eksik ya da borçlu): oturum kendiliğinden bitebilir. */
export function isComplete(state: ProgressState): boolean {
  return state.marks.every((row) => row.every((m) => m !== 'hidden'))
}

/** Ekranda "emin değil" duran kelimelerin şüpheleri (sonradan kesinleşen hatanın altında kalanlar hariç). */
export function openDoubts(state: ProgressState): Doubt[] {
  const flat = state.marks.flat()
  return state.doubts.filter((d) => flat[indexOf(state, d.at)!] === 'doubt')
}

export interface Summary {
  total: number
  read: number
  unread: number
  mistakes: number
  /** Telaffuz notu sayısı; skoru etkilemez. */
  notes: number
  /** "Emin değil" kelime sayısı; skoru etkilemez. */
  doubts: number
  /** Oturumda hiç kelime okunmadı ve hata bulunmadı: ses gelmemiş ya da hemen bitirilmiş. */
  empty: boolean
  /** 0-100: okunan ve hatasız kelimelerin oranı. */
  score: number
}

export function summarize(state: ProgressState): Summary {
  const flat = state.marks.flat()
  const count = (m: WordMark) => flat.filter((x) => x === m).length
  const n = total(state)
  const doubts = count('doubt')
  const read = count('read') + count('pron') + doubts
  return {
    total: n,
    read,
    unread: count('hidden'),
    mistakes: state.mistakes.length,
    notes: state.notes.length,
    doubts,
    empty: !read && !state.mistakes.length,
    score: n ? Math.round((read / n) * 100) : 0,
  }
}
