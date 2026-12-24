import { MODEL_REGISTRY, modelKey, verifierKey } from '@tilawa/core'
import { describe, expect, it } from 'vite-plus/test'
import { holdModelUntil, readExactly } from './runtime'

const stream = (...parts: number[][]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(Uint8Array.from(p))
      c.close()
    },
  })

describe('çalışma zamanı indirme', () => {
  it('parçaları birleştirir, oranı bildirir', async () => {
    const seen: number[] = []
    expect([...(await readExactly(stream([1, 2], [3, 4]), 4, (f) => seen.push(f)))]).toEqual([1, 2, 3, 4])
    expect(seen).toEqual([0.5, 1])
  })

  it('eksik ya da fazla baytı kabul etmez', async () => {
    await expect(readExactly(stream([1, 2]), 4, () => {})).rejects.toThrow('4 bayttan 2')
    await expect(readExactly(stream([1, 2, 3], [4, 5]), 4, () => {})).rejects.toThrow('büyük')
  })
})

describe('modelin bekletilmesi', () => {
  const fake = () => {
    const m = new Map<string, Uint8Array>()
    return {
      get: async (k: string) => m.get(k) ?? null,
      put: async (k: string, b: Uint8Array) => void m.set(k, b),
      delete: async (k: string) => void m.delete(k),
      keys: async () => [...m.keys()],
    }
  }
  const settled = async (p: Promise<unknown>) => {
    let done = false
    void p.then(() => (done = true))
    await new Promise((r) => setTimeout(r, 5))
    return done
  }

  // Anahtarlar kurulu paketten gelir: Tilawa dosya adını değiştirirse test düşer.
  const verifier = verifierKey(MODEL_REGISTRY.verifier!)
  const model = modelKey(MODEL_REGISTRY.tiers[0]!)

  it('son inen dosya (doğrulayıcı) çalışma zamanını bekler; model, referans ve olmayan kayıt beklemez', async () => {
    let open = () => {}
    const s = holdModelUntil(fake(), new Promise<void>((r) => (open = r)))
    expect(await settled(s.get(verifier))).toBe(true)
    expect(await settled(s.put(model, new Uint8Array(1)))).toBe(true)
    expect(await settled(s.put('reference/ref.json', new Uint8Array(1)))).toBe(true)
    const put = s.put(verifier, new Uint8Array(1))
    expect(await settled(put)).toBe(false)
    const get = s.get(verifier)
    expect(await settled(get)).toBe(false)
    open()
    await put
    expect(await get).toHaveLength(1)
  })
})
