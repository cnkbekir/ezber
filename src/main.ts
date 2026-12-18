import './style.css'
import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import App from './App.vue'

createApp(App).use(ui).mount('#app')

// Çevrimdışı kullanım: kabuk ve sure metinleri (scripts/sw.template.js). Geliştirmede kayıt yok.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
