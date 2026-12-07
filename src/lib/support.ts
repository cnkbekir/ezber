// Ezber Kontrol: Tilawa'nın tarayıcı gereksinimleri (güvenli bağlam, getUserMedia, AudioWorklet, WASM, Cache API).
// Model indirilmeden önce denetlenir; WASM SIMD eksikliği Tilawa yüklenirken hata olarak yakalanır.
export type SupportResult = { ok: true } | { ok: false; missing: string[] }

export function detectSupport(g: typeof globalThis = globalThis): SupportResult {
  const missing: string[] = []
  if (!g.isSecureContext) missing.push('isSecureContext')
  if (typeof g.navigator?.mediaDevices?.getUserMedia !== 'function') missing.push('getUserMedia')
  if (typeof g.AudioWorkletNode !== 'function') missing.push('AudioWorklet')
  if (!g.WebAssembly) missing.push('WebAssembly')
  if (!g.caches) missing.push('CacheStorage')
  return missing.length ? { ok: false, missing } : { ok: true }
}
