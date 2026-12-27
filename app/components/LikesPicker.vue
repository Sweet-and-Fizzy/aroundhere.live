<script setup lang="ts">
// A list a person builds by searching: the artists they follow, their venues.
// Results are plain buttons under the box, so Tab reaches them like anything else.
import { nextTick } from 'vue'
import { keepLatest } from '~/lib/keepLatest'

export interface PickerItem {
  id: string
  name: string
  to: string
  /** A few words that tell two of the same name apart */
  note?: string
}

const props = defineProps<{
  headingId: string
  /** What the box finds, such as "an artist" */
  what: string
  chosen: PickerItem[]
  empty: string
  search: (q: string) => Promise<PickerItem[]>
  /** Ids being added or removed */
  busy: Set<string>
}>()
const emit = defineEmits<{ add: [item: PickerItem]; remove: [item: PickerItem] }>()

const query = ref('')
const asked = ref('')
const { value: found, failed, refresh } = keepLatest(async () => {
  const q = query.value.trim()
  const items = q.length < 2 ? [] : await props.search(q)
  asked.value = q
  return items
})

let timer: ReturnType<typeof setTimeout> | undefined
watch(query, () => {
  clearTimeout(timer)
  timer = setTimeout(refresh, 300)
})
onBeforeUnmount(() => clearTimeout(timer))

const searching = computed(() => query.value.trim().length >= 2)
const results = computed(() => {
  const have = new Set(props.chosen.map(item => item.id))
  return searching.value ? (found.value ?? []).filter(item => !have.has(item.id)) : []
})
const said = computed(() => {
  if (!searching.value || failed.value || asked.value !== query.value.trim()) return ''
  if (results.value.length > 0) return `${results.value.length} found`
  return (found.value ?? []).length > 0 ? 'Already on your list' : 'Nothing found by that name'
})

const box = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)

async function add(item: PickerItem) {
  emit('add', item)
  query.value = ''
  // The button pressed is gone, so focus goes back to the box
  await nextTick()
  box.value?.querySelector('input')?.focus()
}

function remove(item: PickerItem, index: number) {
  emit('remove', item)
  const stop = watch(() => props.chosen.some(c => c.id === item.id), async (still) => {
    if (still) return
    stop()
    // Focus moves to the next one along, or the box when none is left,
    // unless the person has moved on themselves
    await nextTick()
    if (document.activeElement && document.activeElement !== document.body) return
    const buttons = list.value?.querySelectorAll('button')
    const next = buttons?.[Math.min(index, buttons.length - 1)] ?? box.value?.querySelector('input')
    next?.focus()
  })
}
</script>

<template>
  <div class="space-y-3">
    <div
      ref="box"
      class="max-w-md"
    >
      <UInput
        v-model="query"
        type="search"
        icon="i-heroicons-magnifying-glass"
        :placeholder="`Find ${what}`"
        :aria-label="`Find ${what}`"
        autocomplete="off"
      />
    </div>
    <p
      role="status"
      :class="results.length > 0 ? 'sr-only' : 'text-sm text-mute'"
    >
      {{ said }}
    </p>
    <p
      v-if="searching && failed"
      role="alert"
      class="text-sm text-danger"
    >
      The search didn't work. Please try again.
    </p>
    <ul
      v-if="results.length > 0"
      class="max-w-md divide-y divide-line rounded-lg border border-line"
      aria-label="Found"
    >
      <li
        v-for="item in results"
        :key="item.id"
      >
        <button
          type="button"
          class="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-marker hover:text-on-marker"
          @click="add(item)"
        >
          <span class="min-w-0">
            <span class="sr-only">Add </span><span class="font-semibold">{{ item.name }}</span>
            <span
              v-if="item.note"
              class="block text-sm"
            >{{ item.note }}</span>
          </span>
          <span aria-hidden="true">Add</span>
        </button>
      </li>
    </ul>

    <p
      v-if="chosen.length === 0"
      class="text-mute"
    >
      {{ empty }}
    </p>
    <ul
      v-else
      ref="list"
      class="divide-y divide-line border-t border-line"
      :aria-labelledby="headingId"
    >
      <li
        v-for="(item, index) in chosen"
        :key="item.id"
        class="flex items-baseline justify-between gap-4 py-2"
      >
        <NuxtLink
          :to="item.to"
          class="look-link min-w-0"
        >{{ item.name }}</NuxtLink>
        <button
          type="button"
          class="shrink-0 rounded px-2 py-1 text-sm hover:bg-marker hover:text-on-marker"
          :aria-label="`Remove ${item.name}`"
          :aria-disabled="busy.has(item.id)"
          @click="busy.has(item.id) || remove(item, index)"
        >
          Remove
        </button>
      </li>
    </ul>
  </div>
</template>
