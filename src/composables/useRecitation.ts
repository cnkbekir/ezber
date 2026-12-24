// Tilawa oturumu. Tilawa ve onnxruntime-web dinamik import ile yüklenir (ilk ekranı ağırlaştırmaz). Akış modeli, doğrulayıcı,
// referans ve ORT WASM varsayılan olarak https://tilawa.dev/v6/'dan iner (CORS + CORP açık, sha256 denetimli). İlk üçünü
// Tilawa Cache API'de, ORT çalışma zamanını service worker (scripts/sw.template.js) tutar: ikinci açılışta indirme yok.
import { useWakeLock } from '@vueuse/core'
import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Microphone, PreparedMicrophone, Tilawa } from '@tilawa/core/web'
import type { SessionPolicy, TilawaSession } from '@tilawa/core'
import { applyEvent, createProgress, isComplete } from '../lib/progress'
import type { Passage, ProgressState, SurahText, TilawaEventLike } from '../lib/progress'
import { startFailure, UserFacingError } from '../lib/failure'
import { createLoadTracker } from '../lib/loading'
import type { StageProgress } from '../lib/loading'
import { fetchRuntime, holdModelUntil } from '../lib/runtime'
import { detectSupport } from '../lib/support'
import { downloadTake, micInfo, startTake } from '../lib/take'
import type { TakeRecorder } from '../lib/take'

export type Status =
  | 'idle'
  | 'unsupported'
  | 'loading'
  | 'ready'
  | 'listening'
  | 'finishing'
  | 'finished'
  | 'mic-denied'
  | 'error'

let tilawaPromise: Promise<Tilawa> | null = null
let webModule: typeof import('@tilawa/core/web') | null = null
const webModulePromise = () =>
  import('@tilawa/core/web').then(
    (m) => {
      webModule = m
      return m
    },
    (e) => {
      // Yayın sırasında ya da bağlantı kopunca; tarayıcı başarısız modülü yeniden istemeyebilir, yenilemek gerekir.
      console.error('[ezber]', e)
      throw new UserFacingError('Uygulama dosyaları yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.')
    },
  )

const textCache = new Map<number, Promise<SurahText>>()
export function loadText(surah: number): Promise<SurahText> {
  let p = textCache.get(surah)
  if (!p) {
    p = fetch(`/text/${surah}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.url}`)
        return r.json() as Promise<SurahText>
      })
      .catch((e) => {
        console.error('[ezber]', e)
        throw new UserFacingError('Sure metni yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.')
      })
    p.catch(() => textCache.delete(surah))
    textCache.set(surah, p)
  }
  return p
}

/** localStorage `ezber:debug` = 1 ise motor olayları `window.__ezberEvents`'e yazılır (hata ayıklama ve e2e). */
function isDebug(): boolean {
  try {
    return localStorage.getItem('ezber:debug') === '1'
  } catch {
    return false
  }
}

/**
 * Bütün kelimeler açıldıktan sonra oturum bu kadar bekleyip kendiliğinden biter: son kelimenin sesi (ayet sonu meddi)
 * ve onayları gelsin. Bekleme tamamlanma anından sayılır; pasajın ötesine okumak onu uzatmaz.
 */
const AUTO_FINISH_MS = 2500

export function useRecitation() {
  const status = ref<Status>('idle')
  const level = ref(-100)
  const loadPercent = ref(0)
  /** İndirme bitti, motor başlatılıyor. */
  const preparing = ref(false)
  const fromCache = ref(false)
  const progress = shallowRef<ProgressState | null>(null)
  const text = shallowRef<SurahText | null>(null)
  const errorDetail = ref<string | null>(null)
  const startedAt = ref<number | null>(null)
  const endedAt = ref<number | null>(null)
  /** Pasaj bitti, oturum AUTO_FINISH_MS sonra kendiliğinden kapanacak. */
  const completing = ref(false)
  /** Dinlerken ses akışı durdu (telefon araması, arka plana geçiş, sistemin sessize alması); dönünce sürer. */
  const interrupted = ref(false)
  /** Mikrofon oturum sırasında tümüyle gitti (izin kaldırıldı, kulaklık çıktı): oturum o ana kadarki sonuçla bitti. */
  const micLost = ref(false)
  /** Hata ayıklama kaydı (`ezber:debug`): son oturumun sesi ve olayları, sonuç ekranından indirilir. */
  const take = shallowRef<TakeRecorder | null>(null)

  // Her start() bir nesil alır; reset() ve kapanış nesli artırır. Bir await'ten dönen eski nesil açtığını kapatıp çıkar.
  let generation = 0
  let session: TilawaSession | null = null
  let mic: Microphone | null = null
  let unsubscribe: (() => void) | null = null
  let autoFinish: ReturnType<typeof setTimeout> | null = null
  let micWatch: { resume: () => void; stop: () => void } | null = null

  function cancelAutoFinish() {
    if (autoFinish) clearTimeout(autoFinish)
    autoFinish = null
    completing.value = false
  }

  // Son kelime açılınca geri sayım başlar; bir kelime yeniden gizlenirse (withdrawn) iptal olur.
  watch([progress, status], ([p, s]) => {
    const due = s === 'listening' && !!p && isComplete(p)
    if (!due) {
      if (autoFinish) cancelAutoFinish()
      return
    }
    if (autoFinish) return
    const gen = generation
    completing.value = true
    autoFinish = setTimeout(() => {
      autoFinish = null
      if (gen === generation) void finish()
    }, AUTO_FINISH_MS)
  })

  /** Tilawa mikrofonun kesildiğini bildirmez: ses bağlamı ve kanal buradan izlenir. */
  function watchMic(context: AudioContext, track: MediaStreamTrack | undefined) {
    const off = new AbortController()
    const { signal } = off
    const update = () => {
      interrupted.value = context.state !== 'running' || !!track?.muted
    }
    const resume = () => {
      if (context.state !== 'running') void context.resume().catch(() => {})
    }
    context.addEventListener('statechange', update, { signal })
    track?.addEventListener('mute', update, { signal })
    track?.addEventListener('unmute', update, { signal })
    const lost = () => {
      micLost.value = true
      void finish()
    }
    track?.addEventListener('ended', lost, { signal })
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && resume(), { signal })
    micWatch = {
      resume,
      stop: () => {
        off.abort()
        interrupted.value = false
      },
    }
    update()
    if (track?.readyState === 'ended') lost()
  }

  function unwatchMic() {
    micWatch?.stop()
    micWatch = null
  }

  function loadTilawa(): Promise<Tilawa> {
    if (tilawaPromise) return tilawaPromise
    const track = createLoadTracker()
    loadPercent.value = 0
    preparing.value = false
    let failed = false
    const report = (p: StageProgress) => {
      if (failed) return // arkada süren eski indirme yeni denemenin yüzdesini bozmasın
      const s = track(p)
      loadPercent.value = s.percent
      preparing.value = s.preparing
      fromCache.value = s.fromCache
    }
    tilawaPromise = webModulePromise()
      .then(async ({ createTilawa, cacheStorage }) => {
        const ort = await import('onnxruntime-web/all') // Tilawa'nın kullandığı aynı modül; onunla yüklendi
        // Kaynağı (ağ mı önbellek mi) bilinmez; "ilk açılış" notunu model ve referans belirler.
        const runtime = fetchRuntime((fraction) => report({ stage: 'runtime', fraction, fromCache: true })).then((bytes) => {
          report({ stage: 'runtime', fraction: 1, fromCache: true })
          if (bytes) ort.env.wasm.wasmBinary = bytes
        })
        const tilawa = await createTilawa({
          tier: 'lite',
          threads: 1,
          providers: ['wasm'],
          // 2.3'te varsayılan açık geldi; uygulama tilawa.dev'e kullanım verisi göndermez.
          telemetry: false,
          storage: holdModelUntil(cacheStorage(), runtime),
          onProgress: report,
        })
        ort.env.wasm.wasmBinary = undefined // derlendi; 28 MB bellekte kalmasın
        // Tilawa 2.x'in önbelleği (~36 MB): 3.0 başka ad kullanır, eskisini kendisi silmez.
        void globalThis.caches?.delete('tilawa-models').catch(() => {})
        return tilawa
      })
      .catch((e) => {
        failed = true
        tilawaPromise = null
        throw e
      })
    return tilawaPromise
  }

  function teardown() {
    cancelAutoFinish()
    unwatchMic()
    unsubscribe?.()
    unsubscribe = null
    const m = mic
    const s = session
    mic = null
    session = null
    if (m) void m.stop().catch(() => {})
    else if (s) void s.end().catch(() => {})
  }

  /** Açılışta yalnız JS modülü; böylece start() içinde prepareMicrophone() tıklamayla eşzamanlı çağrılabilir (iOS). */
  function preload(): void {
    if (!webModule && detectSupport().ok) void webModulePromise().catch(() => {})
  }

  const busy = () => ['loading', 'ready', 'listening', 'finishing'].includes(status.value)

  // Okuyan ekrana dokunmaz: ekran kapanırsa telefon mikrofonu da keser. İndirme dahil oturum boyunca ekran açık kalır.
  const wakeLock = useWakeLock()
  watch(busy, async (on) => {
    try {
      if (!on) return await wakeLock.release()
      await wakeLock.request('screen')
      if (!busy()) await wakeLock.release()
    } catch {} // pil tasarrufu vb. izin vermeyebilir; okuma yine çalışır
  })

  /**
   * "Başla" tıklamasında çağrılır. iOS Safari mikrofonu yalnız dokunma anında açar: prepareMicrophone() ilk await'ten
   * ÖNCE çağrılmalı (modül preload() ile önceden yüklenir).
   */
  async function start(passage: Passage, options: { pronunciation?: SessionPolicy['pronunciation'] } = {}): Promise<void> {
    if (busy()) return
    const support = detectSupport()
    if (!support.ok) {
      status.value = 'unsupported'
      errorDetail.value = support.missing.join(', ')
      return
    }
    teardown()
    const gen = ++generation
    const stale = () => gen !== generation
    errorDetail.value = null
    status.value = 'loading'
    startedAt.value = null
    endedAt.value = null
    micLost.value = false
    take.value?.stop()
    take.value = null
    let prepared: PreparedMicrophone | null = null
    try {
      prepared = (webModule ?? (await webModulePromise())).prepareMicrophone()
      // Mikrofon reddedilirse ~47 MB'lık indirme beklenmeden söylenir; indirme arkada sürer, yeniden denemede hazır olur.
      // İzin sorusu yanıtlanmadıysa yükleme beklemez (listen() bekler).
      const micFailure = prepared.stream.then(() => new Promise<never>(() => {}))
      const [tilawa, surahText] = await Promise.race([Promise.all([loadTilawa(), loadText(passage.surah)]), micFailure])
      if (stale()) return
      text.value = surahText
      const counts = surahText.ayahs.slice(passage.fromAyah - 1, passage.toAyah).map((a) => a.length)
      progress.value = createProgress(passage, counts)
      const s = tilawa.startMemorization(passage, options.pronunciation ? { pronunciation: options.pronunciation } : undefined)
      session = s
      const debug = isDebug() ? ((window as unknown as { __ezberEvents: unknown[] }).__ezberEvents = [] as unknown[]) : null
      if (debug) {
        take.value = startTake(s, {
          passage,
          pronunciation: options.pronunciation ?? false,
          mic: micInfo(prepared?.stream),
        })
      }
      unsubscribe = s.subscribe((e) => {
        debug?.push(e)
        if (!stale() && progress.value) progress.value = applyEvent(progress.value, e as TilawaEventLike)
      })
      status.value = 'ready'
      const p = prepared
      prepared = null // listen() sahiplenir
      const m = await tilawa.listen(s, {
        prepared: p,
        onLevel: (db) => {
          level.value = db
        },
      })
      if (stale()) {
        void m.stop().catch(() => {})
        return
      }
      mic = m
      const track = (await p.stream).getAudioTracks()[0]
      if (stale()) return // teardown() mikrofonu kapattı
      startedAt.value = Date.now()
      status.value = 'listening'
      watchMic(p.context, track)
    } catch (e) {
      if (stale()) return
      teardown()
      const failure = startFailure(e)
      status.value = failure.status
      if (failure.status === 'error') {
        errorDetail.value = failure.message
        console.error('[ezber]', e)
      }
    } finally {
      prepared?.release()
    }
  }

  async function finish(): Promise<void> {
    if (status.value !== 'listening') return
    cancelAutoFinish()
    unwatchMic()
    const gen = generation
    status.value = 'finishing'
    const m = mic
    mic = null
    session = null
    try {
      await m?.stop() // son olaylar (onaylar) abonelere gider
    } catch (e) {
      console.error('[ezber]', e)
    } finally {
      if (gen === generation) {
        unsubscribe?.()
        unsubscribe = null
        take.value?.stop()
        endedAt.value = Date.now()
        status.value = 'finished'
      }
    }
  }

  function reset() {
    generation++
    teardown()
    take.value?.stop()
    take.value = null
    micLost.value = false
    progress.value = null
    status.value = 'idle'
  }

  /** Son oturumun kaydını (ses + olaylar + uygulamanın kararları) JSON olarak indirir. */
  function saveTake() {
    const t = take.value
    const p = progress.value
    if (!t || !p) return
    downloadTake(t.toBlob({ progress: p, startedAt: startedAt.value, endedAt: endedAt.value }), p.passage)
  }

  onScopeDispose(() => {
    generation++
    teardown()
  })

  return {
    status,
    level,
    loadPercent,
    preparing,
    fromCache,
    progress,
    text,
    errorDetail,
    startedAt,
    endedAt,
    completing,
    interrupted,
    micLost,
    take,
    saveTake,
    preload,
    start,
    finish,
    /** Kesilen sesi sürdürür; iOS bunu yalnız dokunma anında kabul edebilir. */
    resume: () => micWatch?.resume(),
    reset,
  }
}
