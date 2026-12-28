<script setup lang="ts">
// Posters or one line per event, for any list of events. Where it goes sets
// its display (inline-flex, or hidden on phones), so nothing here fights it
const viewMode = defineModel<'card' | 'compact'>({ required: true })

const CHOICES = [{ value: 'card', label: 'Posters' }, { value: 'compact', label: 'List' }] as const
</script>

<template>
  <div
    class="rounded-lg ring-[1.5px] ring-ink overflow-hidden"
    role="group"
    aria-label="How events are shown"
  >
    <button
      v-for="choice in CHOICES"
      :key="choice.value"
      type="button"
      class="px-3.5 py-1.5 font-semibold transition-colors"
      :class="viewMode === choice.value
        ? 'bg-ink text-on-ink cursor-default'
        : 'bg-paper text-ink hover:bg-marker hover:text-on-marker'"
      :aria-pressed="viewMode === choice.value"
      @click="viewMode = choice.value"
    >
      {{ choice.label }}
    </button>
  </div>
</template>
