<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { cardWhen, shortDay } from '~/lib/eventPage'
import { placeLine, typesetSize } from '~/lib/posterCard'

// One event as a poster: the whole poster, never cropped, with the title, time
// and place beneath. With no poster the title is set large on the card itself.
const props = defineProps<{
  event: Event
  recommendationReason?: string
  // One level below the day heading it sits under
  headingLevel?: 3 | 4
  // Not under a day heading, so the day is given with the time
  withDay?: boolean
}>()

const titleTag = computed(() => `h${props.headingLevel ?? 3}`)

const { getEventTypeLabel } = useEventTypeLabels()
const { formatTime } = useEventTime()

// A poster that will not load is treated as no poster
const failed = ref(false)
// On a page drawn by the server the poster can fail before this component is
// listening, so look once it is
const img = ref<HTMLImageElement | null>(null)
onMounted(() => {
  if (img.value?.complete && img.value.naturalWidth === 0) failed.value = true
})

const hasPoster = computed(() => !!props.event.imageUrl && !failed.value)

const timezone = computed(() => props.event.venue?.region?.timezone || 'America/New_York')
const time = computed(() => {
  const clock = props.event.startTimeUnknown ? 'Time not confirmed' : formatTime(props.event.startsAt, timezone.value)
  if (!props.withDay) return clock
  const day = shortDay(props.event.startsAt, timezone.value)
  // formatTime gives nothing for a midnight start, the old way of saying the
  // time is not known
  return cardWhen(day, props.event.startTimeUnknown ? null : clock)
})
const place = computed(() => placeLine(props.event))
const kind = computed(() => getEventTypeLabel(props.event.eventType))
</script>

<template>
  <NuxtLink
    :to="`/events/${event.slug}`"
    class="look-card block rounded-lg"
  >
    <div
      v-if="hasPoster"
      class="look-poster"
    >
      <img
        ref="img"
        :src="event.imageUrl!"
        alt=""
        loading="lazy"
        @error="failed = true"
      >
    </div>
    <div
      v-else
      class="look-typeset"
    >
      <span
        class="look-typeset-title"
        :class="typesetSize(event.title)"
      >{{ event.title }}</span>
      <span
        v-if="kind"
        class="look-typeset-kind"
      >{{ kind }}</span>
    </div>

    <div class="pt-3">
      <!-- The title is on the card itself when there is no poster -->
      <component
        :is="titleTag"
        v-if="hasPoster"
        class="font-display font-bold text-lg leading-tight text-ink mb-1"
      >
        {{ event.title }}
      </component>
      <component
        :is="titleTag"
        v-else
        class="sr-only"
      >
        {{ event.title }}
      </component>
      <p class="text-sm text-mute">
        <time
          :datetime="event.startsAt"
          class="font-semibold text-ink"
        >{{ time }}</time>
        <template v-if="place">
          at {{ place }}
        </template>
      </p>
      <p
        v-if="recommendationReason"
        class="mt-1 text-sm text-mute"
      >
        {{ recommendationReason }}
      </p>
    </div>
  </NuxtLink>
</template>
