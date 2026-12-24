<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import type { ProgressState, SurahText, WordMark, WordRef } from '../lib/progress'
import { wordInfo } from '../lib/pronunciation'
import { arabicNumber } from '../lib/text'

// Okunmamış kelime aynı genişlikte gizli yer tutucu; okunan açılır, hatalı/atlanan renkli. "Metni göster" yalnız görünümü açar.
const props = defineProps<{ text: SurahText; progress: ProgressState; reveal: boolean; finished: boolean }>()
const root = ref<HTMLElement | null>(null)

// Sonuç listesinden seçilen kelime: ekrana kaydırılır ve kısa süre çerçevelenir.
const shown = ref<WordRef | null>(null)
let shownTimer: ReturnType<typeof setTimeout> | undefined
function show(at: WordRef) {
  shown.value = at
  clearTimeout(shownTimer)
  shownTimer = setTimeout(() => (shown.value = null), 2500)
  root.value
    ?.querySelector(`[data-ayah="${at.ayah}"]`)
    ?.querySelectorAll('[data-word]')
    [at.word - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
onScopeDispose(() => clearTimeout(shownTimer))
defineExpose({ show })

const rows = computed(() => {
  const { fromAyah } = props.progress.passage
  const cur = props.finished ? shown.value : props.progress.current
  return props.progress.marks.map((marks, i) => {
    const ayah = fromAyah + i
    return {
      ayah,
      words: marks.map((mark, w) => ({
        text: props.text.ayahs[ayah - 1]?.[w] ?? '',
        mark,
        current: cur?.ayah === ayah && cur.word === w + 1,
        // Yanlış, şüpheli ya da telaffuz notlu kelimeye dokununca açıklaması açılır.
        info:
          mark === 'wrong' || mark === 'pron' || mark === 'doubt'
            ? wordInfo(props.progress, { surah: props.progress.passage.surah, ayah, word: w + 1 })
            : [],
      })),
    }
  })
})

function wordClass(mark: WordMark, current: boolean): string {
  const show = props.reveal || props.finished
  const base = current ? 'ring-2 ring-primary/50 ' : ''
  switch (mark) {
    case 'read':
      return base + 'text-highlighted'
    case 'wrong':
      return base + 'text-error bg-error/12'
    case 'omitted':
      return base + 'text-error/90 underline decoration-wavy decoration-error decoration-2 underline-offset-[0.4em]'
    case 'pron':
      return base + 'text-info bg-info/12'
    case 'doubt':
      return base + 'text-warning outline-1 -outline-offset-1 outline-dashed outline-warning'
    case 'due':
      return base + (show ? 'text-warning bg-warning/15' : 'text-transparent bg-warning/25 select-none')
    default:
      return base + (show ? 'text-dimmed' : 'text-transparent bg-accented/60 select-none')
  }
}

// Okunan yeri görünür tut: ayet ekranın dışına çıkınca ortaya kaydır.
watch(
  () => props.progress.current?.ayah,
  async (ayah) => {
    if (!ayah || props.finished) return
    await nextTick()
    const el = root.value?.querySelector<HTMLElement>(`[data-ayah="${ayah}"]`)
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.top < 120 || r.bottom > window.innerHeight - 80) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  },
)
</script>

<template>
  <div ref="root" dir="rtl" lang="ar" class="quran text-[1.75rem] sm:text-[2.1rem] leading-[2.3] text-justify">
    <span v-for="row in rows" :key="row.ayah" :data-ayah="row.ayah">
      <template v-for="(w, i) in row.words" :key="i">
        <UPopover v-if="w.info.length" :content="{ side: 'top', sideOffset: 4 }">
          <button
            type="button"
            data-word
            class="rounded-md px-1 transition-colors duration-300 cursor-pointer underline decoration-dotted decoration-1 underline-offset-[0.45em]"
            :class="wordClass(w.mark, w.current)"
          >
            {{ w.text }}
          </button>
          <template #content>
            <ul dir="ltr" lang="tr" class="font-sans text-sm p-3 space-y-1.5 max-w-64" data-test="word-info">
              <li v-for="(n, k) in w.info" :key="k">
                <span class="font-medium text-highlighted">{{ n.label }}</span
                ><template v-if="n.detail"> · {{ n.detail }}</template>
                <span v-if="n.heard" class="quran text-xl text-error ms-1" dir="rtl" lang="ar">{{ n.heard }}</span>
              </li>
            </ul>
          </template>
        </UPopover>
        <span v-else data-word class="rounded-md px-1 transition-colors duration-300" :class="wordClass(w.mark, w.current)">{{
          w.text
        }}</span
        >{{ ' ' }}
      </template>
      <span class="inline-block text-primary/80 text-[0.8em] mx-1 select-none" aria-label="ayet sonu"
        >﴿{{ arabicNumber(row.ayah) }}﴾</span
      >{{ ' ' }}
    </span>
  </div>
</template>
