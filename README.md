# Ezber

Kur'an ezber kontrolü: sureyi ve ayetleri seç, ezberden sesli oku. Ayetler okudukça açılır; yanlış, atlanan ve fazla
kelimeler işaretlenir. Tanıma [Tilawa](https://tilawa.dev) (`@tilawa/core`) ile tamamen tarayıcıda çalışır, ses cihazdan çıkmaz.

Canlı: https://ezber.bekir.dev

## Geliştirme

[Vite+](https://viteplus.dev) (`vp`) + Vue 3 + TypeScript + Nuxt UI v4.

```bash
npm i
npm run dev        # sure metinlerini üretir (public/text) ve vp dev
npm test           # vp test run (src/lib/*.test.ts)
npx vp check       # biçim + lint + tip denetimi
npm run build      # dist/ (Cloudflare Workers statik dosyaları)
npm run deploy     # build + wrangler deploy (ezber.bekir.dev custom domain)
```

## Nasıl çalışır

- `src/composables/useRecitation.ts`: Tilawa oturumu. Model (`tilawa-v3-lite`, ~25 MB), referans (~8.5 MB) ve ORT WASM (~28 MB)
  varsayılan olarak `https://tilawa.dev/v3/`'ten iner (CORS + CORP açık, sha256 denetimli); Tilawa modeli ve referansı Cache API'de tutar.
  Telemetri kapalıdır (`telemetry: false`). v5 kelime doğrulayıcısı (2,2 MB) modelle birlikte iner.
  iOS için `prepareMicrophone()` tıklama anında, ilk `await`'ten önce çağrılır.
- Otomatik bitiş: pasajda gizli kelime kalmayınca (`progress.ts` `isComplete`; okunan, hatalı, eksik ya da borçlu) oturum
  `AUTO_FINISH_MS` (2,5 sn) sonra kendiliğinden biter; bu sürede son kelimenin meddi ve onayları gelir. Bir kelime yeniden
  gizlenirse (`withdrawn`) geri sayım iptal olur. Motorun hiç işaretlemediği gizli kelime kalırsa "Bitir" gerekir.
- Kesinti: Tilawa mikrofonun kesildiğini bildirmez; `useRecitation.ts` `watchMic` ses bağlamını ve kanalı izler. Ses durursa
  (arama, arka plan) "Mikrofon duraklatıldı" ve "Devam et" çıkar, sayfaya dönünce kendiliğinden sürdürülür; kanal tümüyle
  kapanırsa oturum o ana kadarki sonuçla biter. Oturum boyunca ekran açık tutulur (Screen Wake Lock).
- Açılış: model, referans ve ORT WASM'ı aynı anda iner (telde ~35 MB: referans ve WASM sıkışmış gelir). Tilawa WASM'ı ancak
  modelden sonra, ilerleme bildirmeden isterdi; `src/lib/runtime.ts` onu önden indirip ORT'ye hazır verir, inmezse ORT kendisi
  ister. `src/lib/loading.ts` hepsini geri gitmeyen tek yüzdede toplar. Mikrofon reddi indirme beklenmeden gösterilir. `src/lib/failure.ts` teknik hataları Türkçe iletiye çevirir (asıl
  hata konsolda). JS dosyası gelmezse `index.html` içindeki `.boot` notu 4 sn sonra yenilemeyi önerir.
- Telaffuz Modu: kurulum ekranındaki "Telaffuz denetimi" anahtarı (`ezber:pronunciation`, varsayılan kapalı) oturumu
  `pronunciation: true` ile açar. Hareke, harf, şedde, med ve tecvid olayları `progress.ts`'te `notes`'a yazılır, kelime `pron`
  işaretlenir, ezber puanı değişmez. Etiket ve açıklamalar `src/lib/pronunciation.ts`. "Telaffuz kapsamı" med ve tecvid
  notlarını kapatabilir (`ezber:pronunciation-scope`). Yanlış ya da notlu kelimeye dokununca açıklaması açılır.
- Okuma ekranı tarayıcı geçmişinde bir adımdır (`App.vue`): geri tuşu kuruluma döner. Sonuç listesinde hataya dokununca
  metindeki kelimeye gidilir.
- `src/lib/weak.ts`: "Takıldığın yerler". Biten oturumda yanlış/atlanan kelimenin sayacı artar, doğru okunanınki azalır
  (`ezber:weak`, yalnız tarayıcıda).
- Çevrimdışı: `scripts/sw.template.js` derlemede `dist/sw.js` olur (`vite.config.ts` `serviceWorker` eklentisi). Kabuk, 114
  sure metni ve ORT çalışma zamanı (Tilawa onu kendi önbelleğine almaz) saklanır; sayfa önce ağdan gelir, yeni sürüm
  hemen görünür. `public/manifest.webmanifest` ile ana ekrana eklenebilir. Geliştirmede (`vp dev`) worker yoktur.
- `src/lib/progress.ts`: saf modül; Tilawa olaylarından kelime işaretleri (`hidden`, `read`, `wrong`, `omitted`, `due`).
  Kurallar dosyanın başında; 2.1'in `withdrawn` (yanlış başlangıç geri alınır) ve `due` (geçilen eksik erken gösterilir) olayları işlenir.
- `scripts/build-surah-text.ts`: ekran metni Tilawa'nın kendi referansından (Tanzil Uthmani) üretilir; kelime indeksleri motorla birebir aynı.
- `vite.config.ts` `onnxruntime-web/all` takma adı: 28 MB WASM pakete girmez (Workers dosya sınırı 25 MiB). Denetim: `find dist -name '*.wasm'` boş.
- `wrangler.jsonc` `not_found_handling: 404-page`: olmayan `/assets/*` 404 döner (`public/404.html`), HTML JS adı altında
  önbelleğe girmez. Aynı nedenle `_headers`'ta `/assets/*` için `immutable` yoktur; dosyaları service worker saklar.
- `public/_headers`: CSP (`wasm-unsafe-eval`, `blob:` ve `tilawa.dev`), `microphone=(self)`.

## Uçtan uca deneme

Mikrofon yerine WAV çalınır, gerisi gerçek motor:

```bash
npm run build && npx wrangler dev --port 8799 --local
node scripts/e2e-wav.mjs <wav> <sure> <ilk> <son> <bekleme sn> [ekran.png]
EVENTS=olaylar.json node scripts/e2e-wav.mjs ...   # motor olaylarını da kaydet
PRON=1 node scripts/e2e-wav.mjs ...                # Telaffuz Modu açık (notlu kelimeler T)
# Özellikler: ekran kilidi, mikrofon kesintisi, telaffuz ayarı, kelime açıklaması, takıldığın yerler, çevrimdışı (service worker)
node scripts/e2e-features.mjs <tam.wav> <4. ayet atlanmış.wav> <hareke hatalı.wav>   # PART=1 / 2 / 3: tek bölüm (3: açılış hataları, model inmez)
# İki betikte de: BROWSER=webkit Safari motoruyla koşar; TILAWA_CACHE=1 model dosyalarını e2e-wav/.tilawa'da saklar
```

Kayıtlar yerelde `e2e-wav/` altında tutulur (gitignore'da): `fatiha-tam.wav`, `fatiha-4-atlamali.wav`, `fatiha2-hareke.wav`.
Pasaj tamamlanınca oturum kendiliğinden biter; betikler o durumda "Bitir"e basmaz.

## Hata ayıklama kaydı

Adres çubuğunda `?debug=1` hata ayıklama modunu açar (`ezber:debug`, tarayıcıda kalır; `?debug=0` kapatır). Bu modda
motor olayları `window.__ezberEvents`'e yazılır ve sonuç ekranında "Okumayı indir (hata ayıklama)" çıkar: motorun duyduğu
ses (oturumun `onAudio` musluğu, 16 kHz), bütün motor olayları, mikrofonun gerçek ayarları (`getSettings()`) ve
uygulamanın kararları tek bir JSON dosyasında (`src/lib/take.ts`, `ezber.take/1`). Dosya cihazda kalır, hiçbir yere gönderilmez.

```bash
node scripts/take.mjs ezber-104-1-9-....json [klasör]   # audio.wav + events.json, seviye ve kelime kelime zaman çizelgesi
PRON=1 node scripts/e2e-wav.mjs <klasör>/audio.wav 104 1 9 60   # aynı sesi yeniden oynat
TAKE=kayit.json node scripts/e2e-wav.mjs ...                    # e2e sonunda kaydı da indir
```

## Tilawa sürümü yükseltme

`@tilawa/core` ve `onnxruntime-web` tam sürümle sabit. Yükseltirken `node_modules/@tilawa/core/CHANGELOG.md`'yi oku, ORT sürümünü
`https://tilawa.dev/v3/manifest.json` `ort` alanıyla eşle (WASM adresi ve boyutu derlemede npm paketinden okunur), olay şemasındaki değişiklikleri `progress.ts`'e yansıt, `npm test` ve e2e çalıştır.

## Lisanslar

Kod MIT (`LICENSE`). Tilawa (MIT, `node_modules/@tilawa/core/NOTICE.md`), Kur'an metni Tanzil Uthmani (değiştirilmeden, kaynak gösterilerek), Amiri Quran (OFL).
