declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, unknown>
  export default component
}

/** vite.config.ts `define`: kurulu onnxruntime-web'in tilawa.dev'deki WASM'ı. */
declare const __ORT_WASM__: { url: string; bytes: number }
