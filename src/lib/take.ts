// Hata ayıklama kaydı ("okumayı indir"): yalnız `ezber:debug` açıkken (adres çubuğunda `?debug=1`). Motorun duyduğu sesi
// (oturumun `onAudio` musluğu: mikrofon, 16 kHz'e çevrilmiş, VAD kapalı olduğu için kesilmemiş) ve bütün motor olaylarını
// aynı saatte (oturum ms) toplar; oturum bitince uygulamanın kararlarıyla (işaretler, hatalar, notlar) tek bir JSON dosyası
// olarak indirilir. Hiçbir şey sunucuya gitmez. Açmak ve özetlemek için: scripts/take.mjs.
import type { TilawaSession } from '@tilawa/core'
import type { Passage, ProgressState } from './progress'

export const TAKE_SCHEMA = 'ezber.take/1'
const RATE = 16000
/** Bu süreden uzun okumanın sonu kaydedilmez (10 dk ≈ 19 MB bellek). */
const MAX_SAMPLES = RATE * 600

export interface MicInfo {
  label: string
  settings: MediaTrackSettings
}

export interface TakeRecorder {
  readonly events: unknown[]
  /** Okumanın sonuna kadar biriken ses, ms. */
  durationMs(): number
  /** Musluğu ve olay aboneliğini kapatır; toplanan veri kalır. */
  stop(): void
  /** İndirilecek dosya. */
  toBlob(result: { progress: ProgressState | null; startedAt: number | null; endedAt: number | null }): Blob
}

export async function micInfo(stream: Promise<MediaStream> | undefined): Promise<MicInfo | null> {
  try {
    const track = (await stream)?.getAudioTracks()[0]
    return track ? { label: track.label, settings: track.getSettings() } : null
  } catch {
    return null
  }
}

export function startTake(
  session: TilawaSession,
  meta: { passage: Passage; pronunciation: unknown; mic: Promise<MicInfo | null> },
): TakeRecorder {
  const chunks: Int16Array[] = []
  const events: unknown[] = []
  let samples = 0
  let firstMs: number | null = null
  let truncated = false
  let mic: MicInfo | null = null
  void meta.mic.then((m) => (mic = m))

  const offAudio = session.onAudio((pcm, startMs) => {
    firstMs ??= startMs
    const room = MAX_SAMPLES - samples
    if (room <= 0) {
      truncated = true
      return
    }
    const n = Math.min(room, pcm.length)
    const out = new Int16Array(n)
    for (let i = 0; i < n; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[i]! * 32767)))
    chunks.push(out)
    samples += n
    if (n < pcm.length) truncated = true
  })
  const offEvents = session.subscribe((e) => {
    events.push(e)
  })

  return {
    events,
    durationMs: () => Math.round((samples / RATE) * 1000),
    stop() {
      offAudio()
      offEvents()
    },
    toBlob({ progress, startedAt, endedAt }) {
      const take = {
        schema: TAKE_SCHEMA,
        createdAt: new Date().toISOString(),
        app: {
          host: location.host,
          build: document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split('/').pop() ?? null,
          userAgent: navigator.userAgent,
        },
        session: {
          id: session.id,
          passage: meta.passage,
          pronunciation: meta.pronunciation,
          startedAt: session.startedAt,
          listeningMs: startedAt && endedAt ? endedAt - startedAt : null,
        },
        mic,
        audio: {
          format: 'wav pcm_s16le',
          sampleRate: RATE,
          /** İlk örneğin oturum saati (olayların `timeMs`'i ile aynı saat). */
          startMs: firstMs ?? 0,
          durationMs: Math.round((samples / RATE) * 1000),
          truncated,
          wavBase64: toBase64(wav(chunks, samples)),
        },
        events,
        result: progress && {
          marks: progress.marks,
          mistakes: progress.mistakes,
          notes: progress.notes,
          gaps: progress.gaps,
        },
      }
      return new Blob([JSON.stringify(take)], { type: 'application/json' })
    },
  }
}

/** Kanonik 44 baytlık başlık, PCM16 LE, mono, 16 kHz. */
function wav(chunks: Int16Array[], samples: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples * 2)
  const v = new DataView(bytes.buffer)
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i))
  }
  text(0, 'RIFF')
  v.setUint32(4, 36 + samples * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true)
  v.setUint32(28, RATE * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, samples * 2, true)
  let at = 44
  for (const c of chunks) {
    bytes.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), at)
    at += c.byteLength
  }
  return bytes
}

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Dosyayı indirir: ad sure, aralık ve saatten (ör. ezber-104-1-9-2026-12-18T22-47.json). */
export function downloadTake(blob: Blob, passage: Passage) {
  const at = new Date().toISOString().slice(0, 16).replace(':', '-')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `ezber-${passage.surah}-${passage.fromAyah}-${passage.toAyah}-${at}.json`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
