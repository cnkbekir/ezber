// Yükleme ilerlemesi. Model, referans ve ORT çalışma zamanı (runtime.ts) aynı anda iner, her biri kendi oranını bildirir; tek
// çubuk için aşamaların son oranları ağırlıklarıyla toplanır. Yüzde hiç geri gitmez.
export type LoadStage = 'model' | 'reference' | 'runtime' | 'warmup'
export interface StageProgress {
  stage: LoadStage
  fraction: number
  fromCache: boolean
}
export interface LoadState {
  percent: number
  /** İndirme bitti, motor başlatılıyor. */
  preparing: boolean
  /** Şimdiye kadar bildirilen aşamaların hepsi önbellekten geldi. */
  fromCache: boolean
}

// Telde inen boyuta yakın: model 39 MB (akış + doğrulayıcı), referans 0,6 MB, çalışma zamanı 7 MB (son ikisi sıkışmış).
const WEIGHT: Record<LoadStage, number> = { model: 0.75, reference: 0.02, runtime: 0.13, warmup: 0.1 }
const DOWNLOADS: LoadStage[] = ['model', 'reference', 'runtime']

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
      preparing: DOWNLOADS.every((s) => fraction(s) >= 1),
      fromCache: [...seen.values()].every((s) => s.fromCache),
    }
  }
}
