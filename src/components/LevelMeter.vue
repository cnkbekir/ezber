<script setup lang="ts">
import { computed } from 'vue'

// Mikrofon seviyesi (dBFS): -60 sessiz, 0 tam. Beş çubuk.
const props = defineProps<{ db: number; active: boolean }>()
const lit = computed(() => (props.active ? Math.round(Math.min(1, Math.max(0, (props.db + 60) / 50)) * 5) : 0))
</script>

<template>
  <div
    class="flex items-end gap-0.5 h-5"
    role="meter"
    aria-label="Mikrofon seviyesi"
    :aria-valuenow="lit"
    aria-valuemin="0"
    aria-valuemax="5"
  >
    <span
      v-for="i in 5"
      :key="i"
      class="w-1 rounded-full transition-all duration-100"
      :class="i <= lit ? 'bg-primary' : 'bg-accented'"
      :style="{ height: `${30 + i * 14}%` }"
    />
  </div>
</template>
