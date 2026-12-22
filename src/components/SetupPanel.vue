<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { SURAHS } from '../lib/surahs'
import { fold, passageLabel } from '../lib/text'
import { history, lastPassage, pronunciation, pronunciationScope, weak } from '../lib/storage'
import { weakAyahs } from '../lib/weak'
import { surahName } from '../lib/text'
import type { Passage } from '../lib/progress'

const emit = defineEmits<{ start: [passage: Passage] }>()

const surah = ref(lastPassage.value.surah)
const fromAyah = ref(lastPassage.value.fromAyah)
const toAyah = ref(lastPassage.value.toAyah)
const search = ref('')

const info = computed(() => SURAHS[surah.value - 1]!)
const items = computed(() => {
  const q = fold(search.value.trim())
  const list = SURAHS.map((s) => ({
    label: `${s.no}. ${s.name}`,
    value: s.no,
    ayahCount: s.ayahCount,
    key: fold(`${s.no} ${s.name}`),
  }))
  return q ? list.filter((s) => s.key.includes(q)) : list
})

function clamp(v: number | null | undefined, min: number, max: number) {
  const n = Math.round(Number(v) || min)
  return Math.min(max, Math.max(min, n))
}

// Sure değişince aralık sıfırlanır (geçmişten seçilen hariç: onu choose() ayarlar).
let keepRange = false
watch(surah, () => {
  if (keepRange) {
    keepRange = false
    return
  }
  fromAyah.value = 1
  toAyah.value = Math.min(10, info.value.ayahCount)
})

const passage = computed<Passage>(() => {
  const n = info.value.ayahCount
  const from = clamp(fromAyah.value, 1, n)
  return { surah: surah.value, fromAyah: from, toAyah: clamp(toAyah.value, from, n) }
})
const ayahTotal = computed(() => passage.value.toAyah - passage.value.fromAyah + 1)

function normalize() {
  fromAyah.value = passage.value.fromAyah
  toAyah.value = passage.value.toAyah
}

function setRange(kind: 'all' | 'first10' | 'next') {
  const n = info.value.ayahCount
  if (kind === 'all') {
    fromAyah.value = 1
    toAyah.value = n
  } else if (kind === 'first10') {
    fromAyah.value = 1
    toAyah.value = Math.min(10, n)
  } else {
    const len = ayahTotal.value
    const from = Math.min(n, passage.value.toAyah + 1)
    fromAyah.value = from
    toAyah.value = Math.min(n, from + len - 1)
  }
}

const form = useTemplateRef('form')
// Listeden seçilen pasaj forma yazılır; form ekranın dışındaysa görünür olsun.
function choose(p: Passage) {
  if (p.surah !== surah.value) keepRange = true
  surah.value = p.surah
  fromAyah.value = p.fromAyah
  toAyah.value = p.toAyah
  form.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

function submit() {
  normalize()
  lastPassage.value = { ...passage.value }
  emit('start', { ...passage.value })
}

const weakList = computed(() => weakAyahs(weak.value))
const scopeItems = [
  { label: 'Tümü', description: 'Hareke, harf, şedde, med ve tecvid', value: 'all' },
  { label: 'Yalnız harf ve hareke', description: 'Med ve tecvid notları gösterilmez', value: 'letters' },
]

const scoreColor = (s: number) => (s >= 90 ? 'success' : s >= 60 ? 'warning' : 'error')
</script>

<template>
  <div class="space-y-6">
    <section class="text-center space-y-3 pt-4 sm:pt-8">
      <h1 class="text-3xl sm:text-4xl font-semibold tracking-tight text-highlighted text-balance">
        Ezberini sesli oku, hatalarını anında gör
      </h1>
      <p class="text-muted text-pretty max-w-xl mx-auto">
        Sureyi ve ayetleri seç, ezberden oku. Ayetler okudukça açılır; yanlış ya da atlanan kelimeler işaretlenir.
      </p>
    </section>

    <div ref="form" class="scroll-mt-18">
      <UCard :ui="{ body: 'space-y-5 sm:p-6' }">
        <UFormField label="Sure" size="lg">
          <USelectMenu
            v-model="surah"
            v-model:search-term="search"
            :items="items"
            value-key="value"
            ignore-filter
            virtualize
            size="xl"
            class="w-full"
            icon="i-lucide-book-open"
            :ui="{ itemTrailing: 'self-center' }"
            :search-input="{ placeholder: 'Sure adı ya da numarası…', icon: 'i-lucide-search' }"
          >
            <template #item-trailing="{ item }">
              <span class="text-xs text-dimmed tabular-nums">{{ item.ayahCount }} ayet</span>
            </template>
          </USelectMenu>
        </UFormField>

        <div class="grid grid-cols-2 gap-3">
          <UFormField label="İlk ayet" size="lg">
            <UInputNumber v-model="fromAyah" :min="1" :max="info.ayahCount" size="xl" class="w-full" @blur="normalize" />
          </UFormField>
          <UFormField label="Son ayet" size="lg">
            <UInputNumber v-model="toAyah" :min="1" :max="info.ayahCount" size="xl" class="w-full" @blur="normalize" />
          </UFormField>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-sm">
          <UButton size="sm" color="neutral" variant="soft" label="İlk 10" @click="setRange('first10')" />
          <UButton size="sm" color="neutral" variant="soft" :label="`Tamamı (${info.ayahCount})`" @click="setRange('all')" />
          <UButton
            v-if="passage.toAyah < info.ayahCount"
            size="sm"
            color="neutral"
            variant="soft"
            trailing-icon="i-lucide-arrow-right"
            label="Sonraki ayetler"
            @click="setRange('next')"
          />
          <span class="ms-auto text-muted tabular-nums">{{ ayahTotal }} ayet</span>
        </div>

        <USwitch
          v-model="pronunciation"
          label="Telaffuz denetimi"
          description="Hareke, harf, şedde, med ve tecvid notları da gösterilir. Notlar ezber puanını etkilemez."
        />
        <URadioGroup
          v-if="pronunciation"
          v-model="pronunciationScope"
          :items="scopeItems"
          legend="Telaffuz kapsamı"
          variant="card"
          size="sm"
          :ui="{ fieldset: 'w-full', item: 'w-full' }"
        />

        <UButton block size="xl" icon="i-lucide-mic" class="py-3.5 text-base font-semibold" @click="submit">
          Okumaya başla
        </UButton>
      </UCard>
    </div>

    <section v-if="weakList.length" class="space-y-2" data-test="weak">
      <h2 class="text-sm font-medium text-muted px-1">Takıldığın yerler</h2>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="w in weakList"
          :key="`${w.surah}-${w.ayah}`"
          color="neutral"
          variant="outline"
          size="sm"
          @click="choose({ surah: w.surah, fromAyah: w.ayah, toAyah: w.ayah })"
        >
          {{ surahName(w.surah) }} · {{ w.ayah }}. ayet
          <template #trailing>
            <UBadge color="error" variant="subtle" size="sm" class="tabular-nums">{{ w.count }} hata</UBadge>
          </template>
        </UButton>
      </div>
    </section>

    <section v-if="history.length" class="space-y-2">
      <h2 class="text-sm font-medium text-muted px-1">Son okumalar</h2>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="h in history"
          :key="`${h.surah}-${h.fromAyah}-${h.toAyah}`"
          color="neutral"
          variant="outline"
          size="sm"
          @click="choose(h)"
        >
          {{ passageLabel(h) }}
          <template #trailing>
            <UBadge :color="scoreColor(h.score)" variant="subtle" size="sm" class="tabular-nums">%{{ h.score }}</UBadge>
          </template>
        </UButton>
      </div>
    </section>

    <section class="grid sm:grid-cols-3 gap-3 text-sm">
      <div class="flex gap-3 items-start p-4 rounded-lg bg-elevated/50">
        <UIcon name="i-lucide-shield-check" class="size-5 shrink-0 text-primary" />
        <p>
          <span class="font-medium text-highlighted">Ses cihazda kalır.</span> Tanıma tarayıcınızda yapılır, kayıt gönderilmez.
        </p>
      </div>
      <div class="flex gap-3 items-start p-4 rounded-lg bg-elevated/50">
        <UIcon name="i-lucide-eye-off" class="size-5 shrink-0 text-primary" />
        <p><span class="font-medium text-highlighted">Metin gizli başlar.</span> Okudukça açılır; takılırsanız "Metni göster".</p>
      </div>
      <div class="flex gap-3 items-start p-4 rounded-lg bg-elevated/50">
        <UIcon name="i-lucide-download" class="size-5 shrink-0 text-primary" />
        <p>
          <span class="font-medium text-highlighted">İlk açılışta ~60 MB.</span> Ses modeli bir kez iner, sonra önbellekten
          açılır.
        </p>
      </div>
    </section>
  </div>
</template>
