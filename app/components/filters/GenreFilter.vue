<script setup lang="ts">
const props = defineProps<{
  modelValue: string[]
  genres?: string[]
  genreLabels?: Record<string, string>
  facets?: {
    genreCounts: Record<string, number>
  }
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
}>()

const { getGenreLabel } = useGenreLabels()

function isSelected(genre: string): boolean {
  return props.modelValue.includes(genre)
}

function toggleGenre(genre: string) {
  if (isSelected(genre)) {
    emit('update:modelValue', props.modelValue.filter(g => g !== genre))
  } else {
    emit('update:modelValue', [...props.modelValue, genre])
  }
}

function getCount(genre: string): number {
  return props.facets?.genreCounts[genre] || 0
}

// Sort genres by count, then alphabetically
const sortedGenres = computed(() => {
  const genres = props.genres || Object.keys(props.facets?.genreCounts || {})
  return genres
    .filter(g => getCount(g) > 0 || isSelected(g))
    .sort((a, b) => {
      // Selected first
      const aSelected = isSelected(a) ? 1 : 0
      const bSelected = isSelected(b) ? 1 : 0
      if (aSelected !== bSelected) return bSelected - aSelected

      // Then by count
      const countDiff = getCount(b) - getCount(a)
      if (countDiff !== 0) return countDiff

      // Then alphabetically
      const labelA = getGenreLabel(a)
      const labelB = getGenreLabel(b)
      return labelA.localeCompare(labelB)
    })
})
</script>

<template>
  <div class="max-h-64 overflow-y-auto">
    <label
      v-for="genre in sortedGenres"
      :key="genre"
      class="look-check"
    >
      <input
        type="checkbox"
        :checked="isSelected(genre)"
        @change="toggleGenre(genre)"
      >
      <span class="min-w-0 truncate">
        {{ getGenreLabel(genre) }}
      </span>
      <span class="look-check-count">
        {{ getCount(genre) }}
      </span>
    </label>

    <p
      v-if="sortedGenres.length === 0"
      class="py-2 text-sm text-mute"
    >
      No genres available
    </p>
  </div>
</template>
