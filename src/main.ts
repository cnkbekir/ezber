import './style.css'
import ui from '@nuxt/ui/vue-plugin'
import { createApp } from 'vue'
import App from './App.vue'

// Hata ayıklama modu (motor olayları ve "okumayı indir", src/lib/take.ts): `?debug=1` açar, `?debug=0` kapatır.
// Parametre adres çubuğundan silinir; ayar tarayıcıda kalır.
const debugParam = new URLSearchParams(location.search).get('debug')
if (debugParam !== null) {
  try {
    if (debugParam === '1') localStorage.setItem('ezber:debug', '1')
    else localStorage.removeItem('ezber:debug')
  } catch {}
  const url = new URL(location.href)
  url.searchParams.delete('debug')
  history.replaceState(null, '', url)
}

createApp(App).use(ui).mount('#app')

// Çevrimdışı kullanım: kabuk ve sure metinleri (scripts/sw.template.js). Geliştirmede kayıt yok.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
