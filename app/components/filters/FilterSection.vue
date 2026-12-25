<script setup lang="ts">
import { useId } from 'vue'
const props = defineProps<{
  title: string
  sectionKey: string
  isExpanded: boolean
  badge?: string | number
  badgeColor?: 'primary' | 'success' | 'warning' | 'error' | 'info' | 'neutral'
  // The section's current answer, shown on the header whether open or folded
  summary?: string
  // The answer is what nothing chosen gives
  summaryMuted?: boolean
  // In a phone sheet the section is always open, with no header to fold it;
  // its title shows as a plain heading when the sheet holds more than one
  bare?: 'titled' | 'plain'
}>()

// Unique, since the sidebar can be on the page twice
const uid = useId()

const emit = defineEmits<{
  toggle: [sectionKey: string]
}>()

function handleToggle() {
  emit('toggle', props.sectionKey)
}
</script>

<template>
  <div
    v-if="bare"
    class="py-2"
    :data-sidebar-section="sectionKey"
  >
    <h3
      v-if="bare === 'titled'"
      class="text-base font-semibold mb-2"
    >
      {{ title }}
    </h3>
    <slot />
  </div>
  <div
    v-else
    class="border-b border-gray-200 py-3"
  >
    <button
      type="button"
      class="flex w-full items-center justify-between gap-2 text-left rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
      :aria-expanded="isExpanded"
      :aria-controls="`${uid}-${sectionKey}`"
      :data-sidebar-section="sectionKey"
      @click="handleToggle"
    >
      <span class="text-sm font-medium text-gray-900 shrink-0">
        {{ title }}
      </span>
      <span class="flex items-center gap-2 min-w-0">
        <span
          v-if="summary"
          class="truncate text-xs"
          :class="summaryMuted ? 'text-gray-500' : 'font-medium text-primary-700'"
          :title="summary"
        >
          {{ summary }}
        </span>
        <UBadge
          v-if="badge !== undefined && badge !== 0 && badge !== ''"
          :color="badgeColor || 'primary'"
          size="sm"
          variant="soft"
        >
          {{ badge }}
        </UBadge>
        <UIcon
          :name="isExpanded ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
          class="h-5 w-5 shrink-0 text-gray-400"
          aria-hidden="true"
        />
      </span>
    </button>
    <div
      v-show="isExpanded"
      :id="`${uid}-${sectionKey}`"
      class="mt-3"
    >
      <slot />
    </div>
  </div>
</template>
