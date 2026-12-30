<script setup lang="ts">
import { nextTick } from 'vue'
import { areaNoteText } from '~/lib/area'

// Above a list for someone new, whose area was guessed: which area this is and
// how to change it. It goes, everywhere, once they choose an area or dismiss it.
const props = defineProps<{
  list: 'events' | 'venues'
  /** The list shows the visitor's area and nothing else decides where it looks */
  shown: boolean
}>()
const { current, canChange, note, dismissNote } = useArea()

const text = computed(() => props.shown && canChange.value ? areaNoteText(note.value, current.value, props.list) : null)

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
