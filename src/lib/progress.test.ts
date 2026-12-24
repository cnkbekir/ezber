import { describe, expect, test } from 'vite-plus/test'
import { applyEvent, createProgress, defaultRange, isComplete, openDoubts, summarize } from './progress'
import type { ProgressState, TilawaEventLike } from './progress'
import { noteDetail, noteLabel, phonemesToArabic, pronunciationPolicy, wordInfo } from './pronunciation'
import { updateWeak, weakAyahs } from './weak'
import { detectSupport } from './support'
import { SURAHS } from './surahs'
import humezeTake from './fixtures/humeze-bilerek-hatali.json'

const S = 67 // Mülk: 1-3. ayetler 9, 11, 18 kelime
const ref = (ayah: number, word: number) => ({ surah: S, ayah, word })
const pos = (state: 'acquiring' | 'locked' | 'ambiguous' | 'lost', ayah?: number, word?: number): TilawaEventLike => ({
  type: 'position',
  state,
  observed: ayah && word ? [{ word: ref(ayah, word) }] : [],
})
const run_ = (
  ayah: number,
  word: number,
  fromAyah: number,
  fromWord: number,
  withdrawn?: [number, number][],
): TilawaEventLike => ({
  type: 'position',
  state: 'locked',
  observed: [{ word: ref(ayah, word), span: { start: ref(fromAyah, fromWord) } }],
  ...(withdrawn ? { withdrawn: withdrawn.map(([a, w]) => ref(a, w)) } : {}),
})
const chk = (
  id: string,
  state: 'suspected' | 'confirmed' | 'resolved' | 'uncertain',
  errorClass: string,
  ayah: number,
  word: number,
  extra: { expected?: string; observed?: string; due?: true; confidence?: number } = {},
): TilawaEventLike => ({ type: 'checker', id, state, errorClass, location: ref(ayah, word), ...extra })
const run = (s: ProgressState, ...events: TilawaEventLike[]) => events.reduce(applyEvent, s)
const two = () => createProgress({ surah: S, fromAyah: 1, toAyah: 2 }, [9, 11])
const three = () => createProgress({ surah: S, fromAyah: 1, toAyah: 3 }, [9, 11, 18])
const all = (row: string[] | undefined, mark: string) => !!row && row.every((m) => m === mark)

describe('başlangıç', () => {
  test('varsayılan aralık', () => {
    expect(defaultRange(30)).toEqual({ fromAyah: 1, toAyah: 10 })
    expect(defaultRange(7)).toEqual({ fromAyah: 1, toAyah: 7 })
  })
  test('hepsi gizli, bekliyor', () => {
    const s = two()
    expect(s.marks.flat().every((m) => m === 'hidden')).toBe(true)
    expect(s.tracking).toBe('waiting')
    expect(s.marks.map((a) => a.length)).toEqual([9, 11])
  })
})

describe('konum', () => {
  test('en son okunan kelime dahil öncesi açılır (baştan kısa boşluk)', () => {
    const start = two()
    const s = run(start, pos('locked', 1, 3))
    expect(s.marks[0]!.slice(0, 4)).toEqual(['read', 'read', 'read', 'hidden'])
    expect(s.tracking).toBe('following')
    expect(s.current).toEqual(ref(1, 3))
    expect(start.marks[0]![0]).toBe('hidden') // saf
  })
  test('geri gitme açılanı kapatmaz', () => {
    const s = run(two(), pos('locked', 1, 3), pos('locked', 1, 1))
    expect(s.marks[0]!.slice(0, 4)).toEqual(['read', 'read', 'read', 'hidden'])
  })
  test('koşu ayet sınırını geçer', () => {
    const s = run(two(), run_(1, 3, 1, 1), run_(2, 2, 1, 1))
    expect(all(s.marks[0], 'read')).toBe(true)
    expect(s.marks[1]!.slice(0, 3)).toEqual(['read', 'read', 'hidden'])
  })
  test('kaçırılan kısa kelime açılır', () => {
    const s = run(two(), run_(1, 3, 1, 1), run_(1, 6, 1, 5))
    expect(s.marks[0]!.slice(0, 7)).toEqual(['read', 'read', 'read', 'read', 'read', 'read', 'hidden'])
  })
  test('uzak sıçrama gizli kalır, boşluk kaydedilir', () => {
    const s = run(two(), run_(1, 3, 1, 1), run_(2, 3, 2, 1))
    expect(s.marks[0]!.slice(3)).toEqual(Array(6).fill('hidden'))
    expect(s.gaps).toEqual([[3, 8]])
  })
  test('takip kopması ve dönüş', () => {
    let s = run(two(), pos('locked', 1, 3), pos('lost'))
    expect(s.tracking).toBe('lost')
    expect(s.marks[0]!.slice(0, 4)).toEqual(['read', 'read', 'read', 'hidden'])
    s = run(s, pos('ambiguous'))
    expect(s.tracking).toBe('lost')
    s = run(s, pos('locked', 1, 4))
    expect(s.tracking).toBe('following')
  })
  test('locked olmayan konum açmaz', () => {
    expect(run(two(), pos('acquiring', 1, 5)).marks[0]![0]).toBe('hidden')
  })
  test('withdrawn: bildirilen başlangıç yerine 3. ayetten başlandı', () => {
    // Motor önce 1:1-2'yi açtı, sonra okuyucunun 3. ayette olduğunu anladı ve 1:1-2'yi geri çekti.
    const s = run(
      three(),
      run_(1, 2, 1, 1),
      run_(3, 4, 3, 1, [
        [1, 1],
        [1, 2],
      ]),
    )
    expect(all(s.marks[0], 'hidden')).toBe(true)
    expect(s.marks[2]!.slice(0, 5)).toEqual(['read', 'read', 'read', 'read', 'hidden'])
    expect(s.last).toBe(9 + 11 + 3)
  })
  test('withdrawn hata işaretine dokunmaz', () => {
    const s = run(
      three(),
      run_(1, 2, 1, 1),
      chk('w', 'confirmed', 'wrong_word', 1, 2),
      run_(3, 2, 3, 1, [
        [1, 1],
        [1, 2],
      ]),
    )
    expect(s.marks[0]!.slice(0, 2)).toEqual(['hidden', 'wrong'])
  })
})

describe('tamamlanma', () => {
  test('son kelime açılınca tamam', () => {
    expect(isComplete(two())).toBe(false)
    expect(isComplete(run(two(), run_(2, 10, 1, 1)))).toBe(false)
    expect(isComplete(run(two(), run_(2, 11, 1, 1)))).toBe(true)
  })
  test('atlanan aralık gizliyken tamam değil, onaylanınca tamam', () => {
    const s = run(two(), run_(1, 3, 1, 1), run_(2, 11, 2, 1))
    expect(isComplete(s)).toBe(false)
    expect(isComplete(run(s, chk('k', 'confirmed', 'skipped_passage', 1, 4)))).toBe(true)
  })
  test('withdrawn tamamlanmayı geri alır', () => {
    const s = run(two(), run_(2, 11, 1, 1))
    expect(isComplete(run(s, run_(2, 11, 2, 1, [[1, 1]])))).toBe(false)
  })
})

describe('hatalar', () => {
  test('onay ve düzeltme', () => {
    let s = run(two(), run_(1, 4, 1, 1), chk('e1', 'confirmed', 'wrong_word', 1, 5, { expected: 'عَلَىٰ', observed: 'فِى' }))
    expect(s.marks[0]![4]).toBe('wrong')
    expect(s.mistakes).toEqual([{ id: 'e1', kind: 'wrong', at: ref(1, 5), expected: 'عَلَىٰ', observed: 'فِى' }])
    s = run(s, chk('e1', 'resolved', 'wrong_word', 1, 5))
    expect(s.marks[0]![4]).toBe('read')
    expect(s.mistakes).toHaveLength(0)
  })
  test('atlanan kelime ve pasaj', () => {
    expect(run(two(), chk('e2', 'confirmed', 'omitted_word', 2, 3)).marks[1]![2]).toBe('omitted')
    const p = run(two(), chk('e3', 'confirmed', 'skipped_passage', 2, 1))
    expect(p.marks[1]![0]).toBe('omitted')
    expect(p.mistakes[0]!.kind).toBe('skipped')
  })
  test('fazla kelime yalnız listede', () => {
    const s = run(two(), chk('e4', 'confirmed', 'added_word', 1, 2))
    expect(s.marks[0]![1]).toBe('hidden')
    expect(s.mistakes[0]!.kind).toBe('added')
  })
  test('yok sayılanlar', () => {
    const start = two()
    expect(run(start, chk('e5', 'suspected', 'wrong_word', 1, 1))).toEqual(start)
    expect(run(start, chk('e5', 'uncertain', 'wrong_word', 1, 1))).toEqual(start)
    expect(run(start, chk('e6', 'confirmed', 'wrong_word', 3, 1))).toEqual(start)
    expect(
      run(start, { ...chk('e7', 'confirmed', 'wrong_word', 1, 1), location: { surah: 2, ayah: 1, word: 1 } } as TilawaEventLike),
    ).toEqual(start)
    expect(run(start, chk('e8', 'confirmed', 'bilinmeyen_sinif', 1, 1))).toEqual(start)
    expect(run(start, chk('e5', 'suspected', 'wrong_word', 1, 1, { due: true }))).toEqual(start) // due yalnız eksikler için
    const twice = run(start, chk('e9', 'confirmed', 'wrong_word', 1, 1), chk('e9', 'confirmed', 'wrong_word', 1, 1))
    expect(twice.mistakes).toHaveLength(1)
  })
  test('okuma hatayı ezmez', () => {
    const s = run(two(), chk('e10', 'confirmed', 'omitted_word', 1, 2), run_(1, 5, 1, 1))
    expect(s.marks[0]!.slice(0, 3)).toEqual(['read', 'omitted', 'read'])
  })
})

describe('borç (due)', () => {
  const owedThenRead = () =>
    run(two(), run_(1, 2, 1, 1), chk('d', 'suspected', 'omitted_word', 1, 3, { due: true, expected: 'x' }), run_(1, 6, 1, 4))
  test('due eksik borç olarak görünür, okuma ezmez', () => {
    const s = owedThenRead()
    expect(s.marks[0]!.slice(0, 7)).toEqual(['read', 'read', 'due', 'read', 'read', 'read', 'hidden'])
    expect(Object.keys(s.owed)).toEqual(['d'])
    expect(s.mistakes).toHaveLength(0)
  })
  test('onaylanınca atlandı olur', () => {
    const s = run(owedThenRead(), chk('d', 'confirmed', 'omitted_word', 1, 3, { expected: 'x' }))
    expect(s.marks[0]![2]).toBe('omitted')
    expect(s.owed).toEqual({})
    expect(s.mistakes).toHaveLength(1)
  })
  test('düzeltilince okundu olur', () => {
    const s = run(owedThenRead(), chk('d', 'resolved', 'omitted_word', 1, 3))
    expect(s.marks[0]![2]).toBe('read')
    expect(s.owed).toEqual({})
  })
  test('belirsizde önceki duruma döner', () => {
    const s = run(two(), chk('d', 'suspected', 'omitted_word', 1, 3, { due: true }), chk('d', 'uncertain', 'omitted_word', 1, 3))
    expect(s.marks[0]![2]).toBe('hidden')
    expect(s.owed).toEqual({})
  })
  test('aynı due iki kez tek kayıt', () => {
    const e = chk('d', 'suspected', 'omitted_word', 1, 3, { due: true })
    const s = run(two(), e)
    expect(run(s, e)).toBe(s)
  })
  // 2. ayet atlanıp 3. ayetten devam edildi, motor 2. ayeti borç olarak gösterdi.
  const owedAyah = () =>
    run(three(), run_(1, 9, 1, 1), run_(3, 2, 3, 1), chk('k', 'suspected', 'skipped_passage', 2, 1, { due: true }))
  test.each(['resolved', 'uncertain'] as const)('atlanan ayete dönülüp okundu, %s: ayet okundu kalır', (state) => {
    const s = run(owedAyah(), run_(2, 11, 2, 1), chk('k', state, 'skipped_passage', 2, 1))
    expect(all(s.marks[1], 'read')).toBe(true)
    expect(s.owed).toEqual({})
  })
  test.each(['resolved', 'uncertain'] as const)('atlanan ayetin yalnız başı okundu, %s: gerisi yeniden gizlenir', (state) => {
    const s = run(owedAyah(), run_(2, 4, 2, 1), chk('k', state, 'skipped_passage', 2, 1))
    expect(all(s.marks[1]!.slice(0, 4), 'read')).toBe(true)
    expect(all(s.marks[1]!.slice(4), 'hidden')).toBe(true)
  })
  test('borçtan sonra sıçrama aralığı büyürse işaretler bozulmaz', () => {
    const owed = run(two(), run_(1, 3, 1, 1), chk('k', 'suspected', 'skipped_passage', 1, 5, { due: true }), run_(2, 9, 2, 8))
    const s = run(owed, chk('k', 'uncertain', 'skipped_passage', 1, 5))
    expect(s.marks[0]).toEqual(['read', 'read', 'read', ...Array(6).fill('hidden')])
    expect(s.marks[1]!.slice(0, 7)).toEqual(Array(7).fill('hidden'))
    expect(isComplete(s)).toBe(false)
  })
  test('başa dönülse de onaylanan atlama borcun tamamını kapsar', () => {
    const s = run(owedAyah(), run_(1, 2, 1, 1), chk('k', 'confirmed', 'skipped_passage', 2, 1))
    expect(all(s.marks[1], 'omitted')).toBe(true)
  })
  test('örtüşen borçlardan biri kapanınca diğeri görünür kalır', () => {
    const both = run(owedAyah(), chk('d', 'suspected', 'omitted_word', 2, 3, { due: true }))
    const s = run(both, chk('k', 'uncertain', 'skipped_passage', 2, 1))
    expect(s.marks[1]!.slice(0, 4)).toEqual(['hidden', 'hidden', 'due', 'hidden'])
    expect(run(s, chk('d', 'uncertain', 'omitted_word', 2, 3)).marks[1]![2]).toBe('hidden')
  })
})

describe('atlanan pasaj', () => {
  test('sıçrama boşluğunun tamamı işaretlenir, düzeltmede okunur', () => {
    let s = run(three(), run_(1, 9, 1, 1), run_(3, 3, 3, 1))
    expect(all(s.marks[1], 'hidden')).toBe(true)
    s = run(s, chk('s1', 'confirmed', 'skipped_passage', 2, 1))
    expect(all(s.marks[1], 'omitted')).toBe(true)
    expect(s.marks[2]!.slice(0, 3)).toEqual(['read', 'read', 'read'])
    expect(all(s.marks[0], 'read')).toBe(true)
    expect(s.mistakes).toHaveLength(1)
    s = run(s, chk('s1', 'resolved', 'skipped_passage', 2, 1))
    expect(all(s.marks[1], 'read')).toBe(true)
  })
  test('gerçek kayıt: Mülk 1-3, 2. ayet atlandı (2 ve 3 aynı kelimeyle başlar)', () => {
    const trace: TilawaEventLike[] = [
      pos('ambiguous'),
      ...[4, 5, 6, 7, 8, 9].map((w) => run_(1, w, 1, 1)),
      run_(2, 1, 1, 1),
      run_(2, 2, 1, 1),
      run_(2, 3, 1, 1),
      chk('t1', 'suspected', 'skipped_passage', 2, 1),
      ...[3, 4, 5, 6, 18].map((w) => run_(3, w, 3, 2)),
      chk('t1', 'confirmed', 'skipped_passage', 2, 1),
    ]
    const s = run(three(), ...trace)
    expect(all(s.marks[1], 'omitted')).toBe(true)
    expect(all(s.marks[2], 'read')).toBe(true)
    expect(all(s.marks[0], 'read')).toBe(true)
  })
  test('aralığın ortasından başlama: baştaki ayet atlanır', () => {
    const s = run(three(), run_(2, 4, 2, 1), chk('m1', 'confirmed', 'skipped_passage', 1, 1))
    expect(all(s.marks[0], 'omitted')).toBe(true)
    expect(s.marks[1]!.slice(0, 5)).toEqual(['read', 'read', 'read', 'read', 'hidden'])
  })
  test('baştan başlayan ilk kilit boşluksuz', () => {
    expect(run(three(), run_(1, 4, 1, 1)).gaps).toEqual([])
  })
  test('atlama konumundan önceki eski boşluk kullanılmaz', () => {
    const s = run(
      three(),
      pos('locked', 1, 2),
      run_(2, 5, 2, 5),
      pos('locked', 1, 6),
      chk('o1', 'confirmed', 'skipped_passage', 1, 7),
    )
    expect(s.marks[1]!.filter((m) => m === 'omitted')).toHaveLength(0)
    expect(s.marks[0]![6]).toBe('omitted')
  })
  test('kısa sıçramada atlama, okumaya yeniden başlanan kelimeye kadar sürer', () => {
    // 2:1-2 okundu, takipçi 2:3'e yanlış kilitlendi, okuyucu 2:6'dan devam etti: 2 kelimelik sıçrama, boşluk kaydı yok.
    const s = run(three(), run_(1, 9, 1, 1), run_(2, 3, 2, 1), run_(2, 7, 2, 6))
    expect(s.gaps).toEqual([])
    expect(s.marks[1]!.slice(0, 7)).toEqual(Array(7).fill('read'))
    const t = run(s, chk('k', 'confirmed', 'skipped_passage', 2, 3))
    expect(t.marks[1]!.slice(0, 7)).toEqual(['read', 'read', 'omitted', 'omitted', 'omitted', 'read', 'read'])
  })
  test('gerçek kayıt: Hümeze, bilerek hatalı okuma (Whisper ile doğrulandı)', () => {
    // Okunan: 2. ayet, "ويل لكل", 2. ayet, "أن ماله أخلده", "كلا ×3 لينبذن", 5. ayet, "نار الله", 7. ayet, 9. ayet.
    // Takipçi iki atlamada da kısa sıçradı ya da atlanan kelimeye yanlış kilitlendi: boşluk kaydı yok.
    const s = run(
      createProgress({ surah: 104, fromAyah: 1, toAyah: 9 }, [4, 4, 4, 4, 4, 3, 4, 3, 3]),
      ...(humezeTake as TilawaEventLike[]),
    )
    expect(s.marks[3]).toEqual(['read', 'read', 'omitted', 'omitted']) // "في الحطمة" atlandı
    expect(s.marks[4]![0]).toBe('read') // "وما" okundu (ayet başında kesilir)
    expect(all(s.marks[7], 'omitted')).toBe(true) // 8. ayetin tamamı
    expect(s.mistakes.map((m) => `${m.kind} ${m.at.ayah}:${m.at.word}`)).toEqual([
      'omitted 1:3',
      'omitted 3:1',
      'skipped 4:3',
      'omitted 6:3',
      'skipped 8:1',
    ])
    expect(summarize(s).score).toBe(73)
  })
  test('boşluksuz atlama yalnız kendi kelimesi', () => {
    const s = run(three(), pos('locked', 2, 2), run_(2, 4, 2, 4), chk('s2', 'confirmed', 'skipped_passage', 2, 3))
    expect(s.marks[1]!.slice(2, 4)).toEqual(['omitted', 'read'])
  })
})

test('özet', () => {
  const s = run(two(), run_(1, 9, 1, 1), chk('e', 'confirmed', 'wrong_word', 1, 5))
  expect(summarize(s)).toEqual({ total: 20, read: 8, unread: 11, mistakes: 1, notes: 0, doubts: 0, empty: false, score: 40 })
  expect(summarize(two()).empty).toBe(true)
  expect(summarize(run(two(), chk('e', 'confirmed', 'skipped_passage', 1, 1))).empty).toBe(false)
})

test('sure listesi', () => {
  expect(SURAHS).toHaveLength(114)
  expect(SURAHS.reduce((n, x) => n + x.ayahCount, 0)).toBe(6236)
  expect(SURAHS[66]).toEqual({ no: 67, name: 'Mülk', ayahCount: 30 })
  expect(SURAHS.every((x, i) => x.no === i + 1)).toBe(true)
})

test('tarayıcı desteği', () => {
  const none = detectSupport({} as typeof globalThis)
  expect(none.ok).toBe(false)
  const fake = {
    isSecureContext: true,
    WebAssembly: {},
    AudioWorkletNode: function () {},
    caches: {},
    navigator: { mediaDevices: { getUserMedia() {} } },
  } as unknown as typeof globalThis
  expect(detectSupport(fake)).toEqual({ ok: true })
  expect(detectSupport({ ...fake, isSecureContext: false } as typeof globalThis)).toEqual({
    ok: false,
    missing: ['isSecureContext'],
  })
})

describe('telaffuz notları', () => {
  const read = () => run(two(), run_(1, 5, 1, 1))
  test('onaylanan not kelimeyi işaretler, skor ve hata sayısı değişmez', () => {
    const s = run(read(), chk('p1', 'confirmed', 'short_vowel', 1, 2, { expected: 'ءalHamdu', observed: 'ءalHamda' }))
    expect(s.marks[0]![1]).toBe('pron')
    expect(s.mistakes).toEqual([])
    expect(summarize(s)).toMatchObject({ read: 5, mistakes: 0, notes: 1 })
    expect(summarize(s).score).toBe(summarize(read()).score)
  })
  test('şüphe gösterilmez; belirsizlikte ya da düzeltmede not kalkar', () => {
    expect(run(read(), chk('p1', 'suspected', 'ghunna', 1, 2)).notes).toEqual([])
    const s = run(read(), chk('p1', 'confirmed', 'ghunna', 1, 2), chk('p1', 'uncertain', 'ghunna', 1, 2))
    expect(s.notes).toEqual([])
    expect(s.marks[0]![1]).toBe('read')
  })
  test('aynı kelimede aynı sınıf yinelenirse tek not', () => {
    const s = run(read(), chk('p1', 'confirmed', 'ghunna', 1, 2), chk('p2', 'confirmed', 'ghunna', 1, 2))
    expect(s.notes.map((n) => n.id)).toEqual(['p2'])
  })
  test('aynı kelimede iki not: biri kalkınca işaret kalır', () => {
    const s = run(
      read(),
      chk('p1', 'confirmed', 'missing_shadda', 1, 2),
      chk('p2', 'confirmed', 'tafkheem', 1, 2),
      chk('p1', 'resolved', 'missing_shadda', 1, 2),
    )
    expect(s.notes.map((n) => n.id)).toEqual(['p2'])
    expect(s.marks[0]![1]).toBe('pron')
  })
  test('ezber hatası notun önüne geçer, düzeltilince not işareti geri gelir', () => {
    const noted = run(read(), chk('p1', 'confirmed', 'qalqalah', 1, 2))
    const wrong = run(noted, chk('e1', 'confirmed', 'wrong_word', 1, 2))
    expect(wrong.marks[0]![1]).toBe('wrong')
    expect(run(wrong, chk('e1', 'resolved', 'wrong_word', 1, 2)).marks[0]![1]).toBe('pron')
  })
  test('etiket ve açıklama', () => {
    const at = ref(1, 2)
    expect(noteLabel('consonant_sad_sin')).toBe('Harf')
    const detail = (errorClass: string, expected: string, observed: string) =>
      noteDetail({ id: 'a', errorClass, at, expected, observed })
    expect(detail('short_vowel', 'ءaلحaمدu', 'ءaلحaمدa')).toBe('ötre yerine fetha')
    expect(detail('short_vowel', 'كaتaبa', 'كaتبa')).toBe('fetha okunmadı')
    expect(detail('consonant_sad_sin', 'صiʀāط', 'سiʀāط')).toBe('ص yerine س')
    expect(detail('long_vowel', 'لعāلaمīن', 'لعāلaمūن')).toBe('uzun yâ (î) yerine uzun vâv (û)')
    expect(detail('consonant_other', 'زaيaنa', 'زaيaنسa')).toBe('Fazladan س')
    // Kelimede durulmuş: duyulan dizi son harekesiz biçimden türer.
    expect(detail('short_vowel', 'كaتaبa', 'كiتaب')).toBe('fetha yerine kesra')
    expect(detail('tafkheem', 'ʀaبi', 'رaبi')).toBe('ر kalın okunmalı')
    expect(detail('tafkheem', 'لiلāهi', 'لiɫāهi')).toBe('ل ince okunmalı')
    expect(detail('qalqalah', 'ءaحaD', 'ءaحaد')).toBe('د kalkaleli okunmalı')
    expect(noteDetail({ id: 'g', errorClass: 'ghunna', at, expected: 'x', observed: 'x' })).toBe('Gunne yeterince tutulmadı')
    expect(noteDetail({ id: 'h', errorClass: 'madd_natural', at, expected: 'x', observed: 'x' })).toBe('Med kısa tutuldu')
    expect(noteDetail({ id: 'd', errorClass: 'missing_shadda', at })).toBe('Şedde okunmadı')
    expect(
      noteDetail({
        id: 'e',
        errorClass: 'madd_natural',
        at,
        madd: { held: 2.44, expected: { min: 6, max: 6 }, direction: 'short', rule: 'lazim' },
      }),
    ).toBe('Kısa tutuldu: yaklaşık 2.4 hareke, en az 6 olmalı')
    expect(noteDetail({ id: 'f', errorClass: 'long_vowel', at, expected: 'abc', observed: 'xyz' })).toBe('')
  })
})

test('fonemden Arapça yazı', () => {
  expect(phonemesToArabic('ʀaبuكa')).toBe('رَبُكَ')
  expect(phonemesToArabic('لإiنن')).toBe('لإِنّ')
  expect(phonemesToArabic('§aذāB')).toBe('اَذَاب')
})

describe('emin değil (doubt)', () => {
  const sure = { confidence: 0.98, expected: 'x', observed: 'y' }
  const read = () => run(two(), run_(1, 5, 1, 1))
  const doubted = () => run(read(), chk('u', 'uncertain', 'wrong_word', 1, 3, sure))
  test('güveni yüksek belirsiz hata işaretlenir, puan ve hata sayısı değişmez', () => {
    const s = doubted()
    expect(s.marks[0]!.slice(0, 5)).toEqual(['read', 'read', 'doubt', 'read', 'read'])
    expect(s.mistakes).toEqual([])
    expect(summarize(s)).toMatchObject({ read: 5, mistakes: 0, doubts: 1, score: summarize(read()).score })
    expect(wordInfo(s, ref(1, 3))[0]).toMatchObject({ label: 'Emin değil', heard: 'y' })
    expect(updateWeak({}, s, 1)).toEqual({})
  })
  test('düşük güven, güvensiz olay ve diğer sınıflar yok sayılır', () => {
    for (const e of [
      chk('u', 'uncertain', 'wrong_word', 1, 3, { confidence: 0.94 }),
      chk('u', 'uncertain', 'wrong_word', 1, 3),
      chk('u', 'uncertain', 'added_word', 1, 3, sure),
      chk('u', 'uncertain', 'skipped_passage', 1, 3, sure),
      chk('u', 'uncertain', 'short_vowel', 1, 3, sure),
    ])
      expect(run(read(), e).marks).toEqual(read().marks)
  })
  test('kesinleşince hataya döner, düzeltilince kalkar', () => {
    const wrong = run(doubted(), chk('u', 'confirmed', 'wrong_word', 1, 3))
    expect(wrong.marks[0]![2]).toBe('wrong')
    expect(openDoubts(wrong)).toEqual([])
    const fixed = run(doubted(), chk('u', 'resolved', 'wrong_word', 1, 3))
    expect(fixed.marks[0]![2]).toBe('read')
    expect(fixed.doubts).toEqual([])
  })
  test('başka olayla kesinleşen hatanın altında listelenmez', () => {
    const s = run(doubted(), chk('e', 'confirmed', 'omitted_word', 1, 3))
    expect(s.marks[0]![2]).toBe('omitted')
    expect(openDoubts(s)).toEqual([])
  })
  test('aynı koşu sürerken kalır, geri dönüp yeniden okununca kalkar', () => {
    const on = run(doubted(), run_(1, 6, 1, 1))
    expect(on.marks[0]![2]).toBe('doubt')
    expect(run(on, run_(1, 4, 1, 2)).marks[0]!.slice(0, 6)).toEqual(Array(6).fill('read'))
  })
  test('gizli kelimeyi açar: pasaj tamamlanabilir', () => {
    const s = run(two(), run_(1, 9, 1, 1), run_(2, 10, 1, 1), chk('u', 'uncertain', 'omitted_word', 2, 11, sure))
    expect(isComplete(s)).toBe(true)
  })
  test('borç kapanınca şüphe olarak kalır', () => {
    const s = run(
      read(),
      chk('d', 'suspected', 'omitted_word', 1, 4, { due: true }),
      chk('d', 'uncertain', 'omitted_word', 1, 4, sure),
    )
    expect(s.marks[0]![3]).toBe('doubt')
    expect(s.owed).toEqual({})
  })
  test('telaffuz notlu kelimede şüphe öne geçer', () => {
    const s = run(doubted(), chk('p', 'confirmed', 'ghunna', 1, 3))
    expect(s.marks[0]![2]).toBe('doubt')
    expect(wordInfo(s, ref(1, 3)).map((x) => x.label)).toEqual(['Emin değil', 'Gunne'])
  })
})

test('telaffuz kapsamı', () => {
  expect(pronunciationPolicy(false, 'all')).toBe(false)
  expect(pronunciationPolicy(true, 'all')).toBe(true)
  const letters = pronunciationPolicy(true, 'letters') as { classes: string[] }
  expect(letters.classes).toContain('short_vowel')
  expect(letters.classes).toContain('missing_shadda')
  for (const c of ['madd_natural', 'tafkheem', 'ghunna', 'qalqalah']) expect(letters.classes).not.toContain(c)
})

test('kelime açıklaması', () => {
  const s = run(
    two(),
    run_(1, 5, 1, 1),
    chk('e1', 'confirmed', 'wrong_word', 1, 3, { observed: 'ʀaحīم' }),
    chk('p1', 'confirmed', 'missing_shadda', 1, 2),
    chk('p2', 'confirmed', 'ghunna', 1, 2),
  )
  expect(wordInfo(s, ref(1, 2))).toEqual([
    { label: 'Şedde', detail: 'Şedde okunmadı' },
    { label: 'Gunne', detail: 'Gunne yeterince tutulmadı' },
  ])
  expect(wordInfo(s, ref(1, 3))).toEqual([{ label: 'Yanlış', detail: 'Şöyle duyuldu:', heard: 'رَحِيم' }])
  expect(wordInfo(s, ref(1, 1))).toEqual([])
})

describe('takıldığın yerler', () => {
  const session = (...events: TilawaEventLike[]) => run(two(), run_(1, 9, 1, 1), ...events)
  test('yanlış ve atlanan sayılır, okunmayan ve telaffuz notu sayılmaz', () => {
    const s = session(
      chk('e1', 'confirmed', 'wrong_word', 1, 3),
      chk('e2', 'confirmed', 'omitted_word', 1, 5),
      chk('p1', 'confirmed', 'short_vowel', 1, 7),
    )
    expect(updateWeak({}, s, 10)).toEqual({ '67:1:3': { n: 1, at: 10 }, '67:1:5': { n: 1, at: 10 } })
  })
  test('tekrar hata artırır, doğru okuma azaltır ve sıfırda siler', () => {
    const bad = session(chk('e1', 'confirmed', 'wrong_word', 1, 3))
    const twice = updateWeak(updateWeak({}, bad, 10), bad, 20)
    expect(twice).toEqual({ '67:1:3': { n: 2, at: 20 } })
    const once = updateWeak(twice, session(), 30)
    expect(once).toEqual({ '67:1:3': { n: 1, at: 20 } })
    expect(updateWeak(once, session(), 40)).toEqual({})
    expect(twice).toEqual({ '67:1:3': { n: 2, at: 20 } }) // saf
  })
  test('başka pasajın kayıtlarına ve okunmayan kelimelere dokunmaz', () => {
    const store = { '1:5:2': { n: 3, at: 1 }, '67:2:4': { n: 1, at: 1 } }
    expect(updateWeak(store, session(), 50)).toEqual(store) // 2. ayet okunmadı
  })
  test('ayetlere göre sıralama', () => {
    const store = {
      '67:1:3': { n: 1, at: 5 },
      '67:1:8': { n: 2, at: 9 },
      '1:5:2': { n: 3, at: 1 },
      '2:255:4': { n: 1, at: 7 },
      bozuk: { n: 4, at: 1 },
    }
    expect(weakAyahs(store)).toEqual([
      { surah: 67, ayah: 1, count: 3, at: 9 },
      { surah: 1, ayah: 5, count: 3, at: 1 },
      { surah: 2, ayah: 255, count: 1, at: 7 },
    ])
    expect(weakAyahs(store, 1)).toHaveLength(1)
  })
  test('depolama sınırı en yenileri tutar', () => {
    const store = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [`2:${i + 1}:1`, { n: 1, at: i }]))
    const next = updateWeak(store, session(), 999)
    expect(Object.keys(next)).toHaveLength(400)
    expect(next['2:450:1']).toBeDefined()
    expect(next['2:1:1']).toBeUndefined()
  })
})
