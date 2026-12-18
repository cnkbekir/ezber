// "Takıldığın yerler": oturumlar arasında tekrar eden ezber hataları. Saf modül (progress.test.ts dener).
// Biten her oturumda yanlış ya da atlanan kelimenin sayacı artar, doğru okunan kelimeninki azalır (sıfırda silinir);
// okunmayan kelimelere dokunulmaz. Telaffuz notları sayılmaz.
import type { ProgressState } from './progress'

/** Anahtar `sure:ayet:kelime` (1 tabanlı). `n`: açık hata sayısı, `at`: son hatanın zamanı. */
export type WeakStore = Record<string, { n: number; at: number }>
export interface WeakAyah {
  surah: number
  ayah: number
  /** Ayetteki kelimelerin toplam hata sayısı. */
  count: number
  at: number
}

const MAX_WORDS = 400

export function updateWeak(weak: WeakStore, state: ProgressState, now: number): WeakStore {
  const next: WeakStore = { ...weak }
  const { surah, fromAyah } = state.passage
  state.marks.forEach((row, a) =>
    row.forEach((mark, w) => {
      const key = `${surah}:${fromAyah + a}:${w + 1}`
      const prev = next[key]
      if (mark === 'wrong' || mark === 'omitted') next[key] = { n: (prev?.n ?? 0) + 1, at: now }
      else if (prev && (mark === 'read' || mark === 'pron')) {
        if (prev.n > 1) next[key] = { n: prev.n - 1, at: prev.at }
        else delete next[key]
      }
    }),
  )
  const keys = Object.keys(next)
  if (keys.length <= MAX_WORDS) return next
  // Depolama sınırı: en eski kayıtlar düşer.
  keys.sort((x, y) => next[y]!.at - next[x]!.at)
  return Object.fromEntries(keys.slice(0, MAX_WORDS).map((k) => [k, next[k]!]))
}

/** En çok hata yapılan ayetler; eşitlikte en yeni önce. */
export function weakAyahs(weak: WeakStore, limit = 6): WeakAyah[] {
  const byAyah = new Map<string, WeakAyah>()
  for (const [key, v] of Object.entries(weak)) {
    const [surah, ayah] = key.split(':').map(Number)
    if (!surah || !ayah || !(v?.n > 0)) continue
    const id = `${surah}:${ayah}`
    const cur = byAyah.get(id)
    if (cur) {
      cur.count += v.n
      cur.at = Math.max(cur.at, v.at)
    } else byAyah.set(id, { surah, ayah, count: v.n, at: v.at })
  }
  return [...byAyah.values()].sort((x, y) => y.count - x.count || y.at - x.at).slice(0, limit)
}
