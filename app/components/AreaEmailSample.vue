<script setup lang="ts">
import type { AreaSampleEvent } from '~~/shared/utils/areaSample'

// A taste of the Wednesday email for the picked area: the coming week's
// listings as the email lays them out, a few at first and all of them on
// request. It stays quiet: no live region, so changing area is not read out
// again and again.
const props = defineProps<{
  areaSlug: string | null
  areaName: string | null
  timezone: string | null
}>()

// A week is a handful of pages at most; this only stops a runaway loop
const MAX_PAGES = 10

interface EventsPage {
  events: AreaSampleEvent[]
  pagination: { total: number; hasMore: boolean }
}

const now = ref(new Date())
const events = ref<AreaSampleEvent[]>([])
const count = ref(0)
const fetched = ref(0)
const hasMore = ref(false)
const expanded = ref(false)
const loadingAll = ref(false)

function fetchPage(slug: string, offset?: number): Promise<EventsPage> {
  return $fetch<EventsPage>('/api/events', { query: areaSampleQuery(slug, now.value, offset) })
}

watch(() => props.areaSlug, async (slug) => {
  expanded.value = false
  if (!slug) {
    events.value = []
    count.value = 0
    return
  }
  // The rows for the last area stay up until the new ones arrive
  const at = new Date()
  let page: EventsPage = { events: [], pagination: { total: 0, hasMore: false } }
  try {
    now.value = at
    page = await fetchPage(slug)
  } catch {
    // The sample is an extra; the tick box stands without it
  }
  if (props.areaSlug !== slug) return
  events.value = page.events
  fetched.value = page.events.length
  hasMore.value = page.pagination.hasMore
  count.value = areaSampleCount(page.pagination.total, page.events, at)
}, { immediate: true })

async function showAll() {
  const slug = props.areaSlug
  if (!slug) return
  loadingAll.value = true
  try {
    for (let pages = 0; hasMore.value && pages < MAX_PAGES; pages++) {
      const page = await fetchPage(slug, fetched.value)
      if (props.areaSlug !== slug) return
      events.value = [...events.value, ...page.events]
      fetched.value += page.events.length
      hasMore.value = page.pagination.hasMore && page.events.length > 0
    }
  } catch {
    // Show what did arrive
  } finally {
    loadingAll.value = false
  }
  if (props.areaSlug === slug) expanded.value = true
}

const upcoming = computed(() => areaSampleUpcoming(events.value, now.value))
const preview = computed(() => areaSamplePreview(events.value, now.value))
const days = computed(() =>
  weeklyListingDays(expanded.value ? upcoming.value : preview.value, props.timezone || undefined),
)
const expander = computed(() => areaSampleExpander(count.value, preview.value.length))
</script>

<template>
  <div
    v-if="preview.length > 0"
    class="px-4 py-3"
  >
    <p class="text-sm text-mute">
      {{ areaSampleHeading(count, areaName) }}
    </p>

    <div
      id="area-email-sample-list"
      class="mt-3 space-y-4"
    >
      <div
        v-for="day in days"
        :key="day.dayLabel"
      >
        <!-- Laid out as the email's listings are: a heading per day, then time, title, venue -->
        <p class="border-b-2 border-line pb-1.5 text-[13px] font-semibold uppercase tracking-wide text-ink">
          {{ day.dayLabel }}
        </p>
        <ul class="mt-1">
          <!-- One line a row on a wide screen; stacked with a rule between rows on a phone, as the email does -->
          <li
            v-for="row in day.events"
            :key="row.id"
            class="border-b border-line py-2.5 sm:grid sm:grid-cols-[4.25rem_1fr_11rem] sm:gap-x-2 sm:border-0 sm:py-1"
          >
            <span class="block whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-mute sm:text-[13px] sm:font-normal sm:normal-case sm:tracking-normal">{{ row.time }}</span>
            <span class="block min-w-0 text-[15px] font-medium text-ink sm:text-[13px] sm:font-normal">{{ row.title }}<span
              v-if="row.kind"
              class="ml-1.5 text-[12px] font-normal text-mute"
            ><span class="sr-only">, </span>{{ row.kind }}</span></span>
            <span class="block min-w-0 text-[13px] text-mute">{{ row.venue }}</span>
          </li>
        </ul>
      </div>
    </div>

    <p
      v-if="expander"
      class="mt-3 flex flex-wrap gap-x-2 text-sm text-mute"
    >
      <span v-if="!expanded">{{ expander.more }}</span>
      <button
        type="button"
        class="look-link disabled:opacity-60"
        aria-controls="area-email-sample-list"
        :aria-expanded="expanded"
        :disabled="loadingAll"
        @click="expanded ? (expanded = false) : showAll()"
      >
        {{ expanded ? 'Show fewer' : expander.showAll }}
      </button>
    </p>
  </div>
</template>
