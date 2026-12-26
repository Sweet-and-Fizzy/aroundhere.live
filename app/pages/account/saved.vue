<script setup lang="ts">
import type { Event } from '~/composables/useEvents'
import { savedEventsList, type SavedPage } from '~/lib/savedEventsList'

definePageMeta({ middleware: ['auth'] })

useSeoMeta({
  title: 'Saved events - AroundHere',
  robots: 'noindex',
})

// Which saved events: all of them, or only those marked Interested or Going
const CHOICES = [
  { value: 'all', label: 'All saved' },
  { value: 'interested', label: 'Interested' },
  { value: 'going', label: 'Going' },
] as const
type Choice = typeof CHOICES[number]['value']

const route = useRoute()
const router = useRouter()
const shown = computed<Choice>(() => {
  const show = route.query.show
  return show === 'interested' || show === 'going' ? show : 'all'
})

function choose(choice: Choice) {
  router.replace({ query: choice === 'all' ? {} : { show: choice } })
}

const PAGE_SIZE = 100

// Upcoming events only: the list starts today, as the home page does
const { events, hasMore, loading, failed, load: loadChoice } = savedEventsList<Event>((choice, offset) =>
  $fetch<SavedPage<Event>>('/api/events', { query: { myEvents: choice, limit: PAGE_SIZE, offset } }))
const load = (offset: number) => loadChoice(shown.value, offset)

onMounted(() => load(0))
watch(shown, () => load(0))

const emptyMessage = computed(() => ({
  all: 'Nothing saved yet. Mark an event Interested or Going and it shows up here.',
  interested: 'No upcoming events marked Interested.',
  going: 'No upcoming events marked Going.',
})[shown.value])
</script>

<template>
  <div class="mx-auto max-w-3xl py-6 sm:py-10 text-ink">
    <h1 class="font-display text-3xl font-bold leading-tight">
      Saved events
    </h1>
    <p class="mt-2 text-mute">
      Upcoming events you marked Interested or Going.
    </p>

    <div
      class="mt-6 flex flex-wrap gap-2"
      role="group"
      aria-label="Which saved events"
    >
      <button
        v-for="choice in CHOICES"
        :key="choice.value"
        type="button"
        class="look-choice"
        :aria-pressed="shown === choice.value"
        @click="choose(choice.value)"
      >
        {{ choice.label }}
      </button>
    </div>

    <p
      v-if="failed"
      role="alert"
      class="mt-6 rounded-lg border-[1.5px] border-danger px-4 py-3 text-danger"
    >
      Your saved events didn't load. <button
        type="button"
        class="look-link"
        @click="load(0)"
      >
        Try again
      </button>
    </p>

    <div
      v-else
      class="mt-6"
    >
      <EventList
        :events="events"
        :loading="loading"
        view-mode="compact"
        :empty-message="emptyMessage"
        :day-heading-level="2"
      />
      <p
        v-if="!loading && events.length === 0"
        class="mt-4"
      >
        <NuxtLink
          to="/"
          class="look-link"
        >See what's on</NuxtLink>
      </p>
      <div
        v-if="hasMore && !loading"
        class="mt-6"
      >
        <button
          type="button"
          class="look-choice"
          @click="load(events.length)"
        >
          Show more
        </button>
      </div>
    </div>
  </div>
</template>
