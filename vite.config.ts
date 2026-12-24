import ui from '@nuxt/ui/vite'
import { DEFAULTS } from '@tilawa/core'
import vue from '@vitejs/plugin-vue'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, lazyPlugins } from 'vite-plus'
import type { Plugin } from 'vite-plus'

// dist/sw.js: scripts/sw.template.js'e derlemenin dosya listesi ve sürümü (listenin özeti) yazılır. Yalnız build'de;
// geliştirmede service worker yoktur. Eski tarayıcılar için olan .woff yedekleri önbelleğe alınmaz.
const SHELL_EXTRA = ['/', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png']
function serviceWorker(): Plugin {
  return {
    name: 'ezber-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && !f.endsWith('.woff'))
        .map((f) => `/${f}`)
        .sort()
      const precache = [...SHELL_EXTRA, ...files]
      const version = createHash('sha256').update(JSON.stringify(precache)).digest('hex').slice(0, 12)
      const source = readFileSync(new URL('./scripts/sw.template.js', import.meta.url), 'utf8')
        .replaceAll('__VERSION__', version)
        .replaceAll('__PRECACHE__', JSON.stringify(precache))
      if (/__[A-Z]+__/.test(source)) this.error('sw.template.js: doldurulmamış yer tutucu')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// Tilawa'nın sunduğu ORT WASM'ı npm paketindekiyle aynı dosya (README "Tilawa sürümü yükseltme"): adres, sürüm ve boyut paketlerden okunur.
const ortDir = new URL('./node_modules/onnxruntime-web/', import.meta.url)
const ORT_WASM = 'ort-wasm-simd-threaded.jsep.wasm'
const ortVersion = (JSON.parse(readFileSync(new URL('package.json', ortDir), 'utf8')) as { version: string }).version

export default defineConfig({
  define: {
    __ORT_WASM__: JSON.stringify({
      url: `${DEFAULTS.assetBase}runtime/ort/${ortVersion}/${ORT_WASM}`,
      bytes: statSync(new URL(`dist/${ORT_WASM}`, ortDir)).size,
    }),
  },
  fmt: {
    semi: false,
    singleQuote: true,
    printWidth: 130,
    ignorePatterns: ['public/text/**', 'auto-imports.d.ts', 'components.d.ts'],
  },
  lint: {
    ignorePatterns: ['dist/**', 'public/**', 'scripts/sw.template.js', 'auto-imports.d.ts', 'components.d.ts'],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
  plugins: lazyPlugins(() => [
    vue(),
    ui({
      router: false,
      // İkonlar pakete gömülür (iconify API'ye istek yok; CSP connect-src yalnız tilawa.dev).
      icon: { clientBundle: { scan: true } },
      ui: {
        colors: { primary: 'emerald', neutral: 'stone' },
      },
      theme: { colors: ['primary', 'neutral', 'success', 'warning', 'error', 'info'] },
      experimental: { componentDetection: true },
    }),
    serviceWorker(),
  ]),
  resolve: {
    alias: {
      // Tilawa `onnxruntime-web/all` import eder; varsayılan giriş 28 MB'lık WASM'ı pakete kopyalar (Workers statik dosya sınırı
      // 25 MiB). Bu giriş WASM'ı gömmez; Tilawa onu çalışma anında wasmPaths'ten (tilawa.dev) yükler.
      // Denetim: build sonrası `find dist -name '*.wasm'` boş olmalı.
      'onnxruntime-web/all': fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort.all.min.mjs', import.meta.url)),
    },
  },
  build: {
    // Tilawa motoru ve onnxruntime-web ayrı parçada; ilk ekran onları beklemez.
    chunkSizeWarningLimit: 1200,
    // Ad kalıbı varsayılandan (`[name]-[hash]`) bilerek farklı: 22.12.2026 yayınında bazı tarayıcılar eski adlar altında HTML'yi
    // bir yıllığına saklamış olabilir. Varsayılana döndürme; içerik aynı kalırsa o adlar geri gelir.
    rolldownOptions: {
      output: {
        entryFileNames: 'assets/[name].[hash].js',
        chunkFileNames: 'assets/[name].[hash].js',
        assetFileNames: 'assets/[name].[hash][extname]',
      },
    },
  },
})
