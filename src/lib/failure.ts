// Oturum açılamayınca kullanıcıya gösterilecek ileti. Tarayıcı ve Tilawa iletileri İngilizce ve tekniktir; asıl hata konsola yazılır.
export type StartFailure = { status: 'mic-denied' } | { status: 'error'; message: string }

/** İletisi zaten kullanıcı için yazılmış hata. */
export class UserFacingError extends Error {
  name = 'UserFacingError'
}

const MIC_NAMES = ['NotFoundError', 'NotReadableError', 'OverconstrainedError', 'AbortError']

export function startFailure(e: unknown): StartFailure {
  const { name, reason, cause } = (e ?? {}) as { name?: string; reason?: string; cause?: unknown }
  if (reason === 'denied' || name === 'NotAllowedError' || name === 'SecurityError') return { status: 'mic-denied' }
  if (name === 'NotFoundError' || (cause as { name?: string } | undefined)?.name === 'NotFoundError')
    return { status: 'error', message: 'Mikrofon bulunamadı. Bir mikrofon ya da kulaklık bağlayıp tekrar deneyin.' }
  if (reason === 'unavailable' || MIC_NAMES.includes(name ?? ''))
    return { status: 'error', message: 'Mikrofon açılamadı. Başka bir uygulama kullanıyorsa onu kapatıp tekrar deneyin.' }
  if (name === 'TilawaLoadError')
    return {
      status: 'error',
      message: 'Ses modeli yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin; sürerse sayfayı yenileyin.',
    }
  if (e instanceof UserFacingError) return { status: 'error', message: e.message }
  return { status: 'error', message: e instanceof Error ? e.message : String(e) }
}
