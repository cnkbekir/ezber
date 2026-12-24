<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import AppHeader from './components/AppHeader.vue'
import LevelMeter from './components/LevelMeter.vue'
import PassageText from './components/PassageText.vue'
import ResultSummary from './components/ResultSummary.vue'
import SetupPanel from './components/SetupPanel.vue'
import { useRecitation } from './composables/useRecitation'
import { summarize } from './lib/progress'
import type { Passage } from './lib/progress'
import { pronunciationPolicy } from './lib/pronunciation'
import { lastPassage, pronunciation, pronunciationScope, remember, weak } from './lib/storage'
import { updateWeak } from './lib/weak'
import { passageLabel } from './lib/text'

const rec = useRecitation()
const { status, progress, text, level, loadPercent, preparing, fromCache, errorDetail, startedAt, endedAt } = rec
const { completing, interrupted, micLost, take } = rec
const passage = ref<Passage | null>(null)
const reveal = ref(false)
// Oturum hangi modda başladıysa onunla sürer (ayar oturum sırasında değişmez, açıklama doğru kalsın).
const withPronunciation = ref(false)

onMounted(() => rec.preload())

const inSession = computed(() => passage.value !== null)
const finished = computed(() => status.value === 'finished')
const summary = computed(() => (progress.value ? summarize(progress.value) : null))
const done = computed(() => {
  const flat = progress.value?.marks.flat() ?? []
  return flat.length ? Math.round((flat.filter((m) => m !== 'hidden').length / flat.length) * 100) : 0
})
const durationMs = computed(() => (startedAt.value && endedAt.value ? endedAt.value - startedAt.value : null))

// Okuma ekranı tarayıcı geçmişinde bir adımdır: telefonun geri tuşu uygulamayı kapatmaz, kuruluma döner.
const inSessionEntry = () => (history.state as { ezber?: string } | null)?.ezber === 'session'

function start(p: Passage) {
  if (!inSessionEntry()) history.pushState({ ezber: 'session' }, '')
  passage.value = p
  reveal.value = false
  window.scrollTo({ top: 0 })
  withPronunciation.value = pronunciation.value
  void rec.start(p, { pronunciation: pronunciationPolicy(withPronunciation.value, pronunciationScope.value) })
}

function close() {
  rec.reset()
  passage.value = null
}

function home() {
  if (!passage.value) return
  close()
  if (inSessionEntry()) history.back()
}
useEventListener(window, 'popstate', () => passage.value && close())

const passageText = useTemplateRef('passageText')

function again() {
  if (passage.value) start({ ...passage.value })
}

// ONNX çalışma zamanı ve modül yüklemesi bir kez başarısız olunca aynı sayfada yeniden başlamayabilir.
const reload = () => location.reload()

function next(p: Passage) {
  lastPassage.value = p
  start(p)
}

watch(status, (s) => {
  // Hiçbir şey okunmadan bitirilen oturum geçmişe %0 olarak yazılmaz (aynı pasajın önceki sonucunu ezerdi).
  if (s === 'finished' && passage.value && summary.value && !summary.value.empty) {
    remember({ ...passage.value, at: Date.now(), score: summary.value.score, mistakes: summary.value.mistakes })
    if (progress.value) weak.value = updateWeak(weak.value, progress.value, Date.now())
  }
})

type Pill = { color: 'neutral' | 'success' | 'warning' | 'primary'; icon: string; spin: boolean; text: string }
const pill = computed<Pill | null>(() => {
  switch (status.value) {
    case 'loading':
      return {
        color: 'neutral',
        icon: 'i-lucide-loader-circle',
        spin: true,
        text: preparing.value ? 'Hazırlanıyor…' : `Ses modeli yükleniyor %${loadPercent.value}`,
      }
    case 'ready':
      return { color: 'neutral', icon: 'i-lucide-loader-circle', spin: true, text: 'Mikrofon açılıyor…' }
    case 'listening': {
      if (completing.value)
        return { color: 'success', icon: 'i-lucide-circle-check', spin: false, text: 'Pasaj bitti, sonuçlanıyor…' }
      if (interrupted.value) return { color: 'warning', icon: 'i-lucide-mic-off', spin: false, text: 'Mikrofon duraklatıldı' }
      const t = progress.value?.tracking
      if (t === 'following') return { color: 'success', icon: 'i-lucide-audio-lines', spin: false, text: 'Takip ediliyor' }
      if (t === 'lost') return { color: 'warning', icon: 'i-lucide-search', spin: false, text: 'Yer aranıyor…' }
      return { color: 'primary', icon: 'i-lucide-mic', spin: false, text: 'Dinliyor, okumaya başlayın' }
    }
    case 'finishing':
      return { color: 'neutral', icon: 'i-lucide-loader-circle', spin: true, text: 'Sonuçlanıyor…' }
    default:
      return null
  }
})
</script>

<template>
  <UApp>
    <AppHeader @home="home" />

    <main class="max-w-3xl mx-auto px-4 pb-16 pt-4">
      <SetupPanel v-if="!inSession" @start="start" />

      <div v-else class="space-y-4">
        <!-- Oturum çubuğu -->
        <div
          class="sticky top-14 z-10 -mx-4 -mt-4 px-4 py-3 bg-default/85 backdrop-blur-md border-b border-default/60 space-y-2.5"
        >
          <div class="flex items-center gap-2">
            <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" size="sm" aria-label="Geri" @click="home" />
            <h1 class="font-semibold text-highlighted truncate">{{ passage && passageLabel(passage) }}</h1>
            <div class="ms-auto flex items-center gap-2">
              <UButton
                v-if="!finished && progress"
                size="sm"
                color="neutral"
                variant="soft"
                :icon="reveal ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                :label="reveal ? 'Gizle' : 'Metni göster'"
                @click="reveal = !reveal"
              />
              <UButton
                v-if="status === 'listening' || status === 'finishing'"
                size="sm"
                color="error"
                icon="i-lucide-square"
                label="Bitir"
                :loading="status === 'finishing'"
                @click="rec.finish()"
              />
            </div>
          </div>
          <div v-if="pill" class="flex items-center gap-3">
            <UBadge :color="pill.color" variant="subtle" class="gap-1.5">
              <UIcon :name="pill.icon" class="size-4" :class="pill.spin && 'animate-spin'" />
              {{ pill.text }}
            </UBadge>
            <UButton
              v-if="interrupted"
              size="xs"
              color="warning"
              variant="soft"
              icon="i-lucide-mic"
              label="Devam et"
              @click="rec.resume()"
            />
            <LevelMeter v-else-if="status === 'listening'" :db="level" :active="true" />
            <span v-if="progress && !finished" class="ms-auto text-xs text-muted tabular-nums">%{{ done }}</span>
          </div>
          <UProgress v-if="status === 'loading'" :model-value="loadPercent" size="sm" />
          <UProgress v-else-if="progress && !finished" :model-value="done" size="xs" />
        </div>

        <UAlert
          v-if="status === 'loading' && !fromCache"
          icon="i-lucide-download"
          color="neutral"
          variant="soft"
          title="İlk açılış biraz sürebilir"
          description="Ses modeli (~47 MB) bir kez indirilir ve tarayıcınızda saklanır. Sonraki okumalar hemen başlar."
        />
        <UAlert
          v-if="status === 'mic-denied'"
          icon="i-lucide-mic-off"
          color="error"
          variant="subtle"
          title="Mikrofon izni verilmedi"
          description='"Tekrar dene"ye basın, tarayıcı izni yeniden sorabilir. Sormazsa adres çubuğundaki simgeden ya da tarayıcı ayarlarından bu site için mikrofona izin verin.'
          :actions="[{ label: 'Tekrar dene', icon: 'i-lucide-rotate-ccw', onClick: again }]"
        />
        <UAlert
          v-if="status === 'unsupported'"
          icon="i-lucide-monitor-x"
          color="warning"
          variant="subtle"
          title="Bu tarayıcı desteklenmiyor"
          :description="`Güncel Chrome, Safari, Edge ya da Firefox ile açın (eksik: ${errorDetail})`"
        />
        <UAlert
          v-if="status === 'error'"
          icon="i-lucide-triangle-alert"
          color="error"
          variant="subtle"
          title="Okuma başlatılamadı"
          :description="errorDetail ?? 'Bilinmeyen hata'"
          :actions="[
            { label: 'Tekrar dene', icon: 'i-lucide-rotate-ccw', onClick: again },
            { label: 'Sayfayı yenile', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'soft', onClick: reload },
          ]"
        />

        <UAlert
          v-if="finished && micLost"
          icon="i-lucide-mic-off"
          color="warning"
          variant="subtle"
          title="Mikrofon bağlantısı kesildi"
          description="Okuma o ana kadarki sonuçla bitirildi. Mikrofonu ya da kulaklığı kontrol edip tekrar okuyun."
        />
        <ResultSummary
          v-if="finished && progress && text"
          :progress="progress"
          :text="text"
          :duration-ms="durationMs"
          @again="again"
          @next="next"
          @change="home"
          @show="passageText?.show($event)"
        />
        <div v-if="finished && take" class="flex justify-center -mt-2">
          <UButton
            size="xs"
            variant="link"
            color="neutral"
            icon="i-lucide-download"
            label="Okumayı indir (hata ayıklama)"
            @click="rec.saveTake()"
          />
        </div>

        <UCard v-if="progress && text" :ui="{ body: 'px-5 py-6 sm:p-8' }">
          <PassageText ref="passageText" :text="text" :progress="progress" :reveal="reveal" :finished="finished" />
        </UCard>
        <UCard v-else-if="status === 'loading' || status === 'ready'" :ui="{ body: 'space-y-4 sm:p-8' }">
          <USkeleton v-for="i in 4" :key="i" class="h-8" :class="i === 4 ? 'w-2/3 ms-auto' : 'w-full'" />
        </UCard>

        <div v-if="progress && !finished" class="flex flex-wrap justify-center gap-4 text-xs text-muted pt-1">
          <span class="inline-flex items-center gap-1.5"><span class="size-3 rounded-sm bg-error/30" /> Yanlış</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-4 border-b-2 border-error border-dotted" /> Atlandı</span>
          <span class="inline-flex items-center gap-1.5"><span class="size-3 rounded-sm bg-warning/40" /> Eksik (geçildi)</span>
          <span class="inline-flex items-center gap-1.5"
            ><span class="size-3 rounded-sm outline-1 outline-dashed outline-warning" /> Emin değil (dokun)</span
          >
          <span v-if="withPronunciation" class="inline-flex items-center gap-1.5"
            ><span class="size-3 rounded-sm bg-info/30" /> Telaffuz (dokun)</span
          >
        </div>
      </div>
    </main>

    <footer class="max-w-3xl mx-auto px-4 pb-8 text-center text-xs text-dimmed">
      Tanıma: <ULink to="https://tilawa.dev" target="_blank" class="hover:text-muted">Tilawa</ULink> · Metin: Tanzil · Ses
      cihazınızda kalır
    </footer>
  </UApp>
</template>
