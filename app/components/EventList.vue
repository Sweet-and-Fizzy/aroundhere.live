<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { dayKey, dayStamp } from '~/lib/posterCard'

const props = defineProps<{
  events: Event[]
  loading?: boolean
  viewMode?: 'card' | 'compact'
  hideVenue?: boolean
  activeEventTypes?: string[]
  // Map of event ID to recommendation reasons for displaying why an event was recommended
  recommendationReasons?: Record<string, string[]>
  // Map of event ID to recommendation scores (0-1) for displaying badges
  recommendationScores?: Record<string, number>
  // Says why the list is empty, in place of the general advice
  emptyMessage?: string
  // Day headings sit one level below the page's own heading for its events:
  // h2 under the home page's h1, h3 under an "Upcoming Events" h2
  dayHeadingLevel?: 2 | 3
}>()

// Fetch attendance status for displayed events
const { loggedIn } = useUserSession()
const { checkAttendance, attendance } = useEventAttendance()

// Track which event IDs we've already fetched from API
const fetchedEventIds = new Set<string>()

// Fetch attendance for events we haven't fetched yet
async function fetchAttendanceForEvents(events: typeof props.events) {
  if (!loggedIn.value || events.length === 0) return

  // Only fetch for IDs we haven't fetched before AND don't already have data for
  const newIds = events
    .map(e => e.id)
    .filter(id => !fetchedEventIds.has(id) && attendance.value[id] === undefined)

  if (newIds.length > 0) {
    // Mark as fetched before the API call
    newIds.forEach(id => fetchedEventIds.add(id))
    await checkAttendance(newIds)
  }
}

// Fetch on mount and when events change
onMounted(() => {
  fetchAttendanceForEvents(props.events)
})

watch(
  () => props.events,
  (events) => {
    fetchAttendanceForEvents(events)
  }
)

// Group events by local date for compact view
const eventsByDate = computed(() => {
  const grouped = new Map<string, Event[]>()

  props.events.forEach(event => {
    // The day at the venue, to match the times shown
    const dateKey = dayKey(event.startsAt, event.venue?.region?.timezone || 'America/New_York')

    if (!grouped.has(dateKey)) {
      grouped.set(dateKey, [])
    }
    grouped.get(dateKey)!.push(event)
  })

  // Sort events within each group by time (they should already be sorted, but ensure it)
  return Array.from(grouped.entries()).map(([dateKey, events]) => ({
    dateKey,
    date: new Date(dateKey + 'T00:00:00'), // Parse as local date
    events: events.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
  }))
})

// Get recommendation reasons for an event, joined together
function getRecommendationReason(eventId: string): string | undefined {
  const reasons = props.recommendationReasons?.[eventId]
  if (!reasons || reasons.length === 0) return undefined
  // Join multiple reasons with bullet separator
  return reasons.join(' · ')
}

const dayTag = computed(() => `h${props.dayHeadingLevel ?? 2}`)

const emit = defineEmits<{
  // The event a pointer or keyboard is on in the list view, or null on leaving it
  peek: [event: Event | null]
}>()

function leaveList(e: FocusEvent) {
  const next = e.relatedTarget as Node | null
  if (!next || !(e.currentTarget as HTMLElement).contains(next)) emit('peek', null)
}

</script>

<template>
  <div class="space-y-3">
    <!-- Loading State - shown as overlay -->
    <div
      v-if="loading && events.length === 0"
      class="space-y-3"
    >
      <USkeleton
        v-for="i in 5"
        :key="i"
        class="h-32 w-full"
      />
    </div>

    <!-- Empty State -->
    <UCard
      v-else-if="!loading && events.length === 0"
      class="text-center py-12"
    >
      <UIcon
        name="i-heroicons-calendar-days"
        class="w-12 h-12 mx-auto text-gray-400"
      />
      <h3 class="mt-4 text-lg font-medium text-gray-900">
        No events found
      </h3>
      <p class="mt-2 text-gray-500">
        {{ emptyMessage || 'Try adjusting your filters or check back later.' }}
      </p>
    </UCard>

    <!-- Posters: each day under its big date -->
    <div
      v-if="viewMode === 'card'"
      v-show="events.length > 0"
      :class="{ 'opacity-50 pointer-events-none': loading }"
    >
      <section
        v-for="dateGroup in eventsByDate"
        :key="dateGroup.dateKey"
        class="look-day"
      >
        <component
          :is="dayTag"
          class="look-stamp"
        >
          <span class="sr-only">{{ dayStamp(dateGroup.date).full }}</span>
          <span
            aria-hidden="true"
            class="look-stamp-day"
          >{{ dayStamp(dateGroup.date).day }}</span>
          <span
            aria-hidden="true"
            class="look-stamp-weekday"
          >{{ dayStamp(dateGroup.date).weekday }}</span>
          <span
            aria-hidden="true"
            class="look-stamp-month"
          >{{ dayStamp(dateGroup.date).month }}</span>
        </component>

        <div class="look-posters">
          <PosterCard
            v-for="event in dateGroup.events"
            :key="event.id"
            :event="event"
            :recommendation-reason="getRecommendationReason(event.id)"
            :heading-level="dayHeadingLevel === 3 ? 4 : 3"
          />
        </div>
      </section>
    </div>

    <!-- List: one line per event, under a slim heading for each day -->
    <div
      v-else-if="viewMode === 'compact'"
      v-show="events.length > 0"
      class="look-rows-wrap"
      :class="{ 'opacity-50 pointer-events-none': loading }"
      @mouseleave="emit('peek', null)"
      @focusout="leaveList"
    >
      <section
        v-for="dateGroup in eventsByDate"
        :key="dateGroup.dateKey"
      >
        <component
          :is="dayTag"
          class="look-day-line"
        >
          <span class="sr-only">{{ dayStamp(dateGroup.date).full }}</span>
          <span
            aria-hidden="true"
            class="look-day-line-weekday"
          >{{ dayStamp(dateGroup.date).weekday }}</span>
          <span
            aria-hidden="true"
            class="look-day-line-day"
          >{{ dayStamp(dateGroup.date).day }}</span>
          <span
            aria-hidden="true"
            class="look-day-line-month"
          >{{ dayStamp(dateGroup.date).month }}</span>
        </component>
        <ul>
          <ListRow
            v-for="event in dateGroup.events"
            :key="event.id"
            :event="event"
            :hide-venue="hideVenue"
            :hide-event-type="activeEventTypes?.length === 1"
            :recommendation-reason="getRecommendationReason(event.id)"
            :recommendation-score="recommendationScores?.[event.id]"
            @peek="emit('peek', $event)"
          />
        </ul>
      </section>
    </div>
  </div>
</template>
