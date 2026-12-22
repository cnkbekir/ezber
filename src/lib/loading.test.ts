import { describe, expect, it } from 'vite-plus/test'
import { startFailure, UserFacingError } from './failure'
import { createLoadTracker } from './loading'

describe('yükleme ilerlemesi', () => {
  it('dosyalar aynı anda inerken yüzde geri gitmez', () => {
    const track = createLoadTracker()
    const seen = [
      track({ stage: 'model', fraction: 0.01, fromCache: false }),
      track({ stage: 'reference', fraction: 0.1, fromCache: false }),
      track({ stage: 'model', fraction: 0.02, fromCache: false }),
      track({ stage: 'reference', fraction: 1, fromCache: false }),
      track({ stage: 'runtime', fraction: 0.5, fromCache: false }),
      track({ stage: 'model', fraction: 0.5, fromCache: false }),
      track({ stage: 'model', fraction: 1, fromCache: false }),
      track({ stage: 'runtime', fraction: 1, fromCache: false }),
      track({ stage: 'warmup', fraction: 0, fromCache: false }),
      track({ stage: 'warmup', fraction: 1, fromCache: false }),
    ].map((s) => s.percent)
    expect(seen).toEqual([1, 1, 2, 6, 16, 48, 80, 90, 90, 100])
  })

  it('hazırlık ancak bütün indirmeler bitince başlar', () => {
    const track = createLoadTracker()
    track({ stage: 'runtime', fraction: 1, fromCache: false })
    track({ stage: 'model', fraction: 1, fromCache: false })
    expect(track({ stage: 'warmup', fraction: 0, fromCache: false }).preparing).toBe(false)
    expect(track({ stage: 'reference', fraction: 0.5, fromCache: false }).preparing).toBe(false)
    expect(track({ stage: 'reference', fraction: 1, fromCache: false }).preparing).toBe(true)
  })

  it('biri ağdan geliyorsa önbellekten sayılmaz', () => {
    const track = createLoadTracker()
    expect(track({ stage: 'reference', fraction: 1, fromCache: true }).fromCache).toBe(true)
    expect(track({ stage: 'model', fraction: 0.1, fromCache: false }).fromCache).toBe(false)
    expect(track({ stage: 'reference', fraction: 1, fromCache: true }).fromCache).toBe(false)
  })
})

describe('açılış hatası', () => {
  const named = (name: string, extra: object = {}) => Object.assign(new Error('raw english'), { name, ...extra })

  it('izin reddi: tarayıcıdan da Tilawa üzerinden de', () => {
    expect(startFailure(named('NotAllowedError'))).toEqual({ status: 'mic-denied' })
    expect(startFailure(named('MicrophoneError', { reason: 'denied' }))).toEqual({ status: 'mic-denied' })
  })

  it.each([
    [named('NotFoundError'), 'Mikrofon bulunamadı'],
    [named('MicrophoneError', { reason: 'unavailable', cause: named('NotFoundError') }), 'Mikrofon bulunamadı'],
    [named('NotReadableError'), 'Mikrofon açılamadı'],
    [named('MicrophoneError', { reason: 'unavailable' }), 'Mikrofon açılamadı'],
    [named('TilawaLoadError', { stage: 'model' }), 'Ses modeli yüklenemedi'],
    [new UserFacingError('Sure metni yüklenemedi.'), 'Sure metni yüklenemedi'],
    [new Error('beklenmeyen'), 'beklenmeyen'],
  ])('%s', (e, text) => {
    expect(startFailure(e)).toEqual({ status: 'error', message: expect.stringContaining(text) })
  })
})
