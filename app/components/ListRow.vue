<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { compactTimeLabel } from '~/lib/compactTime'
import { firstPrice, rowHoverText, rowWhat } from '~/lib/listRow'
import { dayKey } from '~/lib/posterCard'

// One event as a line of text: time, title, venue, town, genres and price. The
// title is the link, and its hit area covers the whole row.
const props = defineProps<{
  event: Event
  hideVenue?: boolean
  // The list is already only one kind of event, so the row need not say it
  hideEventType?: boolean
  recommendationReason?: string
  recommendationScore?: number
}>()

const emit = defineEmits<{
  peek: [event: Event]
}>()

const { getGenreLabel } = useGenreLabels()
const { getEventTypeLabel } = useEventTypeLabels()
const { formatTime } = useEventTime()

const timezone = computed(() => props.event.venue?.region?.timezone || 'America/New_York')
// The column fits a clock time, so no zone label here
const time = computed(() => compactTimeLabel(props.event, () =>
  formatTime(props.event.startsAt, timezone.value, { includeTimezone: 'never' })))
// A time that is not known is given as the day only
const machineTime = computed(() => time.value.text === 'TBA' ? dayKey(props.event.startsAt, timezone.value) : props.event.startsAt)

const venue = computed(() => eventLocationName(props.event))
const town = computed(() => eventLocationCity(props.event))
const price = computed(() => firstPrice(props.event.coverCharge))

const what = computed(() => {
  const genres = props.event.canonicalGenres?.length ? props.event.canonicalGenres : (props.event.genres ?? [])
  return rowWhat(genres.map(getGenreLabel), getEventTypeLabel(props.event.eventType), props.hideEventType ?? false)
})

const hoverText = computed(() => rowHoverText({
  title: props.event.title,
  venue: props.hideVenue ? null : venue.value,
  town: props.hideVenue ? null : town.value,
  timeHint: time.value.hint,
}))

// A strong match on the "picked for you" list says so before its reasons
const reason = computed(() => {
  if (!props.recommendationReason) return null
  const strong = (props.recommendationScore ?? 0) >= 20
  return strong ? `Good match. ${props.recommendationReason}` : props.recommendationReason
})
const reasonId = computed(() => `why-${props.event.id}`)
</script>

<template>
  <!-- The cells are read in a row, so screen readers hear commas between them -->
  <li
    class="look-row"
    :class="{ 'look-row-no-venue': hideVenue }"
    @mouseenter="emit('peek', event)"
    @focusin="emit('peek', event)"
  >
    <time
      class="look-row-time"
      :class="{ 'text-mute': time.text === 'TBA' }"
      :datetime="machineTime"
    >{{ time.text }}</time>
    <NuxtLink
      :to="`/events/${event.slug}`"
      class="look-row-title"
      :title="hoverText"
      :aria-describedby="reason ? reasonId : undefined"
    >
      {{ event.title }}
    </NuxtLink>
    <span
      v-if="!hideVenue"
      class="look-row-venue"
    ><span class="sr-only">, </span>{{ venue }}<span
      v-if="venue && town"
      class="look-row-town-inline"
    >, {{ town }}</span></span>
    <span
      v-if="!hideVenue"
      class="look-row-town"
    ><span
      v-if="town"
      class="sr-only"
    >, </span>{{ town }}</span>
    <span class="look-row-what"><span
      v-if="what"
      class="sr-only"
    >, </span>{{ what }}</span>
    <span class="look-row-price"><span
      v-if="price"
      class="sr-only"
    >, </span>{{ price }}</span>
    <p
      v-if="reason"
      :id="reasonId"
      class="look-row-reason"
    >
      {{ reason }}
    </p>
  </li>
</template>
