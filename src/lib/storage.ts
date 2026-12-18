// Son seçim ve geçmiş, tarayıcı depolamasında. Depolama engelliyse (gizli mod, çerez engeli) getter SecurityError
// fırlatabilir: sessizce bellekte kalır.
import { useStorage } from '@vueuse/core'
import type { Passage } from './progress'
import type { PronunciationScope } from './pronunciation'
import type { WeakStore } from './weak'

export interface HistoryEntry extends Passage {
  at: number
  score: number
  mistakes: number
}

const opts = { onError: () => {} }

export const lastPassage = useStorage<Passage>('ezber:last', { surah: 1, fromAyah: 1, toAyah: 7 }, undefined, opts)
/** Telaffuz Modu: hareke, harf, şedde, med ve tecvid notları. Varsayılan kapalı. */
export const pronunciation = useStorage<boolean>('ezber:pronunciation', false, undefined, opts)
export const pronunciationScope = useStorage<PronunciationScope>('ezber:pronunciation-scope', 'all', undefined, opts)
/** Takıldığın yerler (src/lib/weak.ts). */
export const weak = useStorage<WeakStore>('ezber:weak', {}, undefined, opts)
export const history = useStorage<HistoryEntry[]>('ezber:history', [], undefined, opts)

export function remember(entry: HistoryEntry) {
  const same = (h: Passage) => h.surah === entry.surah && h.fromAyah === entry.fromAyah && h.toAyah === entry.toAyah
  history.value = [entry, ...history.value.filter((h) => !same(h))].slice(0, 8)
}
