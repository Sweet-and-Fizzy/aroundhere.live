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
    class="border-b border-line py-3"
  >
    <button
      type="button"
      class="grid w-full grid-cols-[1fr_auto] items-baseline gap-x-3 text-left"
      :aria-expanded="isExpanded"
      :aria-controls="`${uid}-${sectionKey}`"
      :data-sidebar-section="sectionKey"
      @click="handleToggle"
    >
      <span class="font-semibold text-ink">
        {{ title }}
        <UBadge
          v-if="badge !== undefined && badge !== 0 && badge !== ''"
          :color="badgeColor || 'neutral'"
          size="sm"
          variant="soft"
          class="ml-1 align-middle"
        >
          {{ badge }}
        </UBadge>
      </span>
      <span class="text-sm text-mute">{{ isExpanded ? 'Close' : 'Change' }}</span>
      <span
        v-if="summary"
        class="col-span-2 mt-0.5 truncate text-sm"
        :class="summaryMuted ? 'text-mute' : 'text-ink'"
        :title="summary"
      >
        {{ summary }}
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
