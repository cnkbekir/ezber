// Yükleme ilerlemesi. Tilawa modeli ve referansı aynı anda indirir ve her aşamanın kendi oranını ayrı bildirir; tek çubuk
// için aşamaların son oranları ağırlıklarıyla toplanır. Yüzde hiç geri gitmez.
export type LoadStage = 'model' | 'reference' | 'warmup'
export interface StageProgress {
  stage: LoadStage
  fraction: number
  fromCache: boolean
}
export interface LoadState {
  percent: number
  /** İndirme bitti, motor başlatılıyor (ORT çalışma zamanı bu sırada iner, ilerlemesi bildirilmez). */
  preparing: boolean
  /** Şimdiye kadar bildirilen aşamaların hepsi önbellekten geldi. */
  fromCache: boolean
}

const WEIGHT: Record<LoadStage, number> = { model: 0.6, reference: 0.15, warmup: 0.25 }

/** Bir yükleme denemesi için; yeniden denemede yenisi açılır. */
export function createLoadTracker(): (p: StageProgress) => LoadState {
  const seen = new Map<LoadStage, StageProgress>()
  const fraction = (s: LoadStage) => seen.get(s)?.fraction ?? 0
  let percent = 0
  return (p) => {
    seen.set(p.stage, p)
    const sum = (Object.keys(WEIGHT) as LoadStage[]).reduce((n, s) => n + WEIGHT[s] * fraction(s), 0)
    percent = Math.max(percent, Math.min(100, Math.round(sum * 100)))
    return {
      percent,
      preparing: fraction('model') >= 1 && fraction('reference') >= 1,
      fromCache: [...seen.values()].every((s) => s.fromCache),
    }
  }
}
