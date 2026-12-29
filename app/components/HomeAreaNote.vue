<script setup lang="ts">
import { nextTick } from 'vue'
import { areaNoteText, onlyAreaShown } from '~/lib/area'
import { defaultAreaShown } from '~/lib/sidebar'

// Above the list for someone new, whose area was guessed: which area this is and
// how to change it. It goes once they choose an area or dismiss it.
const { filters, mapNarrows, needsArea } = useEventFilters()
const { current, areaSlug, canChange, note, dismissNote } = useArea()

const text = computed(() => {
  const area = current.value
  if (!area || !canChange.value) return null
  // Only while the list shows that area: a link to another one speaks for itself
  if (mapNarrows.value || onlyAreaShown(filters.value, defaultAreaShown(needsArea(), areaSlug.value)) !== area.slug) return null
  return areaNoteText(note.value, area)
})

// The button that was pressed goes with the note, so its place takes the focus
// and the keyboard carries on from here
const place = ref<HTMLElement | null>(null)
async function keepPlace() {
  await nextTick()
  // After the box, which hands the focus back to a link that is gone
  setTimeout(() => place.value?.focus({ preventScroll: true }), 0)
}
function dismiss() {
  dismissNote()
  keepPlace()
}
</script>

<template>
  <div
    ref="place"
    tabindex="-1"
    class="outline-none"
  >
    <div
      v-if="text"
      class="look-on-soft mb-4 flex items-start justify-between gap-3 rounded-md bg-soft px-3 py-2 text-[15px]"
    >
      <p>
        {{ text.before }} <ChangeArea
          :label="text.change"
          @changed="keepPlace"
        />
      </p>
      <button
        type="button"
        class="-m-1.5 shrink-0 p-1.5"
        aria-label="Dismiss"
        @click="dismiss"
      >
        <UIcon
          name="i-heroicons-x-mark-16-solid"
          class="block size-4"
          aria-hidden="true"
        />
      </button>
    </div>
  </div>
</template>
