<script setup lang="ts">
import { useId } from 'vue'
import { showSection, stillPreferred } from '~/lib/scrollToShow'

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

// Opening one section closes another, so both slide: the headings can be
// followed as they move
const sectionEl = ref<HTMLElement | null>(null)

function slide(el: HTMLElement, opening: boolean, done: () => void) {
  if (stillPreferred()) return done()
  const height = `${el.offsetHeight}px`
  const frames = [{ height: '0px', overflow: 'hidden' }, { height, overflow: 'hidden' }]
  const animation = el.animate(opening ? frames : frames.reverse(), { duration: 180, easing: 'ease-out' })
  animation.onfinish = done
  animation.oncancel = done
}

function onOpened() {
  if (sectionEl.value) showSection(sectionEl.value)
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
    ref="sectionEl"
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
    <Transition
      :css="false"
      @enter="(el, done) => slide(el as HTMLElement, true, done)"
      @leave="(el, done) => slide(el as HTMLElement, false, done)"
      @after-enter="onOpened"
    >
      <div
        v-show="isExpanded"
        :id="`${uid}-${sectionKey}`"
        class="pt-3"
      >
        <slot />
      </div>
    </Transition>
  </div>
</template>
