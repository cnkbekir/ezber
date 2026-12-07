# Ezber

Kur'an ezber kontrolü: sureyi ve ayetleri seç, ezberden sesli oku. Ayetler okudukça açılır; yanlış, atlanan ve fazla
kelimeler işaretlenir. Tanıma [Tilawa](https://tilawa.dev) (`@tilawa/core`) ile tamamen tarayıcıda çalışır, ses cihazdan çıkmaz.

Canlı: https://ezber.bekir.dev

## Geliştirme

[Vite+](https://viteplus.dev) (`vp`) + Vue 3 + TypeScript + Nuxt UI v4.

```bash
npm i
npm run dev        # sure metinlerini üretir (public/text) ve vp dev
npm test           # vp test run (ilerleme mantığı, src/lib/progress.test.ts)
npx vp check       # biçim + lint + tip denetimi
npm run build      # dist/ (Cloudflare Workers statik dosyaları)
npm run deploy     # build + wrangler deploy (ezber.bekir.dev custom domain)
```

## Nasıl çalışır

- `src/composables/useRecitation.ts`: Tilawa oturumu. Model (`tilawa-v2-lite`, ~25 MB), referans (~8.5 MB) ve ORT WASM (~28 MB)
  varsayılan olarak `https://tilawa.dev/v2/`'den iner (CORS + CORP açık, sha256 denetimli), Tilawa onları Cache API'de tutar.
  iOS için `prepareMicrophone()` tıklama anında, ilk `await`'ten önce çağrılır.
- `src/lib/progress.ts`: saf modül; Tilawa olaylarından kelime işaretleri (`hidden`, `read`, `wrong`, `omitted`, `due`).
  Kurallar dosyanın başında; 2.1'in `withdrawn` (yanlış başlangıç geri alınır) ve `due` (geçilen eksik erken gösterilir) olayları işlenir.
- `scripts/build-surah-text.ts`: ekran metni Tilawa'nın kendi referansından (Tanzil Uthmani) üretilir; kelime indeksleri motorla birebir aynı.
- `vite.config.ts` `onnxruntime-web/all` takma adı: 28 MB WASM pakete girmez (Workers dosya sınırı 25 MiB). Denetim: `find dist -name '*.wasm'` boş.
- `public/_headers`: CSP (`wasm-unsafe-eval`, `blob:` ve `tilawa.dev`), `microphone=(self)`.

## Uçtan uca deneme

Mikrofon yerine WAV çalınır, gerisi gerçek motor:

```bash
npm run build && npx wrangler dev --port 8799 --local
node scripts/e2e-wav.mjs <wav> <sure> <ilk> <son> <bekleme sn> [ekran.png]
EVENTS=olaylar.json node scripts/e2e-wav.mjs ...   # motor olaylarını da kaydet
```

Tarayıcıda `localStorage.setItem('ezber:debug', '1')` motor olaylarını `window.__ezberEvents`'e yazar.

## Tilawa sürümü yükseltme

`@tilawa/core` ve `onnxruntime-web` tam sürümle sabit. Yükseltirken `node_modules/@tilawa/core/CHANGELOG.md`'yi oku, ORT sürümünü
`https://tilawa.dev/v2/manifest.json` `ort` alanıyla eşle, olay şemasındaki değişiklikleri `progress.ts`'e yansıt, `npm test` ve e2e çalıştır.

## Lisanslar

Tilawa (MIT, `node_modules/@tilawa/core/NOTICE.md`), Kur'an metni Tanzil Uthmani (değiştirilmeden, kaynak gösterilerek), Amiri Quran (OFL).
