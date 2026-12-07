import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { defineConfig, lazyPlugins } from 'vite-plus'

export default defineConfig({
  fmt: {
    semi: false,
    singleQuote: true,
    printWidth: 130,
    ignorePatterns: ['public/text/**', 'auto-imports.d.ts', 'components.d.ts'],
  },
  lint: {
    ignorePatterns: ['dist/**', 'public/**', 'auto-imports.d.ts', 'components.d.ts'],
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
  },
})
