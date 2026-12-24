// ONNX çalışma zamanının WASM'ı (28 MB, sıkışmış ~7 MB). Tilawa onu ancak model indikten sonra, ilerleme bildirmeden ister;
// burada modelle aynı anda indirilir ve hazır bayt olarak ORT'ye verilir (tarayıcı ikinci kez indirmez).
// Adres ve boyut derlemede kurulu onnxruntime-web'den gelir (vite.config.ts).
import type { cacheStorage } from '@tilawa/core/web'

type Storage = ReturnType<typeof cacheStorage>

/** Akışı `total` baytlık diziye okur; boyut tutmazsa hata verir. */
export async function readExactly(
  body: ReadableStream<Uint8Array>,
  total: number,
  onProgress: (fraction: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(total)
  const reader = body.getReader()
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (n + value.length > total) {
      void reader.cancel().catch(() => {})
      throw new Error(`beklenen ${total} bayttan büyük`)
    }
    out.set(value, n)
    n += value.length
    onProgress(n / total)
  }
  if (n !== total) throw new Error(`${total} bayttan ${n} geldi`)
  return out
}

/** Olmazsa null: ORT dosyayı kendisi ister, yükleme eskisi gibi sürer. */
export async function fetchRuntime(onProgress: (fraction: number) => void): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const res = await fetch(__ORT_WASM__.url)
    if (!res.ok || !res.body) throw new Error(`${res.status} ${res.url}`)
    return await readExactly(res.body, __ORT_WASM__.bytes, onProgress)
  } catch (e) {
    console.warn('[ezber] çalışma zamanı önden inmedi', e)
    return null
  }
}

/**
 * Tilawa akış modelini, sonra doğrulayıcıyı alır ve hemen ORT'yi başlatır: son dosyanın (doğrulayıcı) teslimi `ready` tamamlanana
 * kadar bekletilir. Akış modeli bekletilmez, yoksa doğrulayıcının indirilmesi de gecikirdi.
 */
export function holdModelUntil(storage: Storage, ready: Promise<unknown>): Storage {
  const isLast = (key: string) => key.endsWith('/verifier.onnx')
  return {
    ...storage,
    async get(key) {
      const bytes = await storage.get(key)
      if (bytes && isLast(key)) await ready
      return bytes
    },
    async put(key, bytes) {
      await storage.put(key, bytes)
      if (isLast(key)) await ready
    },
  }
}
