<script setup lang="ts">
import { computed } from 'vue'
import { openDoubts, summarize } from '../lib/progress'
import type { Mistake, ProgressState, SurahText, WordRef } from '../lib/progress'
import { noteDetail, noteLabel, phonemesToArabic, wordInfo } from '../lib/pronunciation'
import { nextPassage } from '../lib/text'
import type { Passage } from '../lib/progress'

const props = defineProps<{ progress: ProgressState; text: SurahText; durationMs: number | null }>()
/** `show`: listedeki hatanın kelimesini metinde göster. */
const emit = defineEmits<{ again: []; next: [passage: Passage]; change: []; show: [at: WordRef] }>()

const s = computed(() => summarize(props.progress))
const doubts = computed(() => openDoubts(props.progress))
const next = computed(() => nextPassage(props.progress.passage))
const color = computed(() => (s.value.score >= 90 ? 'success' : s.value.score >= 60 ? 'warning' : 'error'))
const title = computed(() => {
  if (s.value.empty) return 'Okuma algılanmadı'
  if (!s.value.mistakes && !s.value.unread && s.value.doubts) return 'Emin olunamayan kelime var'
  if (!s.value.mistakes && !s.value.unread) return s.value.notes ? 'Ezber tam, telaffuza dikkat' : 'Maşallah, hatasız!'
  if (s.value.score >= 90) return 'Çok iyi'
  if (s.value.score >= 60) return 'İyi gidiyor'
  return 'Biraz daha tekrar'
})
const duration = computed(() => {
  const ms = props.durationMs
  if (!ms) return null
  const sec = Math.round(ms / 1000)
  return sec < 60 ? `${sec} sn` : `${Math.floor(sec / 60)} dk ${sec % 60} sn`
})

const KIND: Record<Mistake['kind'], { label: string; icon: string }> = {
  wrong: { label: 'Yanlış', icon: 'i-lucide-x' },
  omitted: { label: 'Atlandı', icon: 'i-lucide-minus' },
  skipped: { label: 'Bölüm atlandı', icon: 'i-lucide-skip-forward' },
  added: { label: 'Fazla', icon: 'i-lucide-plus' },
}
// Atlanan bölümün kapsamı: işaretlenen (omitted) kelimeler hatanın konumundan itibaren ardışık.
function skippedLabel(m: Mistake): string {
  const { fromAyah } = props.progress.passage
  let last = m.at.ayah
  for (let a = m.at.ayah; a < fromAyah + props.progress.marks.length; a++) {
    const row = props.progress.marks[a - fromAyah]!
    if (row.some((x) => x === 'omitted')) last = a
    else break
  }
  return last > m.at.ayah ? `${m.at.ayah}–${last}. ayetler` : `${m.at.ayah}. ayet`
}
const word = (m: Pick<Mistake, 'at' | 'expected'>) => props.text.ayahs[m.at.ayah - 1]?.[m.at.word - 1] ?? m.expected ?? ''
</script>

<template>
  <UCard :ui="{ body: 'space-y-5 sm:p-6' }">
    <div class="flex items-center gap-5">
      <div class="relative size-20 shrink-0">
        <svg viewBox="0 0 36 36" class="size-20 -rotate-90">
          <circle cx="18" cy="18" r="15.5" fill="none" class="stroke-accented" stroke-width="3" />
          <circle
            v-if="s.score"
            cx="18"
            cy="18"
            r="15.5"
            fill="none"
            stroke-width="3"
            stroke-linecap="round"
            :style="{ stroke: `var(--ui-${color})` }"
            :stroke-dasharray="`${(s.score / 100) * 97.4} 97.4`"
          />
        </svg>
        <span class="absolute inset-0 grid place-items-center text-lg font-semibold tabular-nums text-highlighted"
          >%{{ s.score }}</span
        >
      </div>
      <div class="space-y-1">
        <h2 class="text-xl font-semibold text-highlighted">{{ title }}</h2>
        <p class="text-sm text-muted tabular-nums">
          <template v-if="s.empty">Mikrofona yakın ve normal hızda okuyun. Bu deneme son okumalara yazılmadı.</template>
          <template v-else
            >{{ s.read }}/{{ s.total }} kelime doğru · {{ s.mistakes }} hata<template v-if="s.unread">
              · {{ s.unread }} okunmadı</template
            ><template v-if="s.doubts"> · {{ s.doubts }} emin değil</template
            ><template v-if="s.notes"> · {{ s.notes }} telaffuz notu</template
            ><template v-if="duration"> · {{ duration }}</template></template
          >
        </p>
      </div>
    </div>

    <ul v-if="progress.mistakes.length" class="divide-y divide-default rounded-lg border border-default">
      <li v-for="m in progress.mistakes" :key="m.id">
        <button
          type="button"
          class="w-full flex items-center gap-3 px-3 py-2.5 text-start cursor-pointer hover:bg-elevated/50 transition-colors"
          @click="emit('show', m.at)"
        >
          <UBadge :icon="KIND[m.kind].icon" color="error" variant="subtle" :label="KIND[m.kind].label" class="shrink-0" />
          <span class="text-sm text-muted tabular-nums shrink-0">{{
            m.kind === 'skipped' ? skippedLabel(m) : `${m.at.ayah}. ayet`
          }}</span>
          <span
            v-if="m.kind !== 'skipped'"
            class="quran text-2xl leading-loose ml-auto text-highlighted min-w-0"
            dir="rtl"
            lang="ar"
          >
            <template v-if="m.kind === 'wrong' && m.observed">
              {{ word(m) }} <span class="text-sm text-dimmed font-sans" dir="ltr">yerine</span> <span class="text-error">{{
                phonemesToArabic(m.observed)
              }}</span>
            </template>
            <template v-else-if="m.kind === 'added'">
              <span class="text-error">{{ m.observed ? phonemesToArabic(m.observed) : '…' }}</span>
            </template>
            <template v-else>{{ word(m) }}</template>
          </span>
        </button>
      </li>
    </ul>

    <div v-if="doubts.length" class="space-y-2">
      <h3 class="text-sm font-medium text-muted">Emin değil, kendiniz kontrol edin (puanı etkilemez)</h3>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-for="d in doubts" :key="d.id">
          <button
            type="button"
            class="w-full flex items-center gap-3 px-3 py-2.5 text-start cursor-pointer hover:bg-elevated/50 transition-colors"
            @click="emit('show', d.at)"
          >
            <UBadge icon="i-lucide-circle-help" color="warning" variant="subtle" label="Emin değil" class="shrink-0" />
            <span class="text-sm text-muted min-w-0">
              <span class="tabular-nums">{{ d.at.ayah }}. ayet</span
              ><template v-for="(n, k) in wordInfo(progress, d.at).slice(0, 1)" :key="k">
                · {{ n.detail }} <span v-if="n.heard" class="quran text-xl" dir="rtl" lang="ar">{{ n.heard }}</span></template
              >
            </span>
            <span class="quran text-2xl leading-loose ml-auto text-warning shrink-0" dir="rtl" lang="ar">{{ word(d) }}</span>
          </button>
        </li>
      </ul>
    </div>

    <div v-if="progress.notes.length" class="space-y-2">
      <h3 class="text-sm font-medium text-muted">Telaffuz notları</h3>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-for="n in progress.notes" :key="n.id">
          <button
            type="button"
            class="w-full flex items-center gap-3 px-3 py-2.5 text-start cursor-pointer hover:bg-elevated/50 transition-colors"
            @click="emit('show', n.at)"
          >
            <UBadge color="info" variant="subtle" :label="noteLabel(n.errorClass)" class="shrink-0" />
            <span class="text-sm text-muted min-w-0">
              <span class="tabular-nums">{{ n.at.ayah }}. ayet</span
              ><template v-if="noteDetail(n)"> · {{ noteDetail(n) }}</template>
            </span>
            <span class="quran text-2xl leading-loose ml-auto text-info shrink-0" dir="rtl" lang="ar">{{ word(n) }}</span>
          </button>
        </li>
      </ul>
    </div>

    <div class="flex flex-wrap gap-2">
      <UButton icon="i-lucide-rotate-ccw" size="lg" label="Tekrar oku" @click="emit('again')" />
      <UButton
        v-if="next"
        icon="i-lucide-arrow-right"
        size="lg"
        color="neutral"
        variant="soft"
        :label="`Sonraki: ${next.fromAyah}–${next.toAyah}`"
        @click="emit('next', next)"
      />
      <UButton icon="i-lucide-book-open" size="lg" color="neutral" variant="ghost" label="Başka sure" @click="emit('change')" />
    </div>
  </UCard>
</template>
