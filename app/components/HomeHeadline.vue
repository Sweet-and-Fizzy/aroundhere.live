<script setup lang="ts">
import { nextTick } from 'vue'
import type { FacetsData } from '~/composables/useEventFacets'
import { areaNameInSentence } from '~/lib/area'
import { buildHeadline, type HeadlinePart, type HeadlineSection } from '~/lib/headline'
import { anythingToClear, withHeadlineCleared } from '~/lib/headlineActions'
import { defaultAreaShown, GROUP_NAMES } from '~/lib/sidebar'

// The home page's heading: a sentence saying what the list shows, whose
// underlined parts open the filter that sets them. Beneath it, the count, a way
// to clear everything, and the choice between posters and a list.
const props = defineProps<{
  venues: { id: string, name: string }[]
  genreLabels: Record<string, string>
  facets?: FacetsData | null
  total: number
  loading: boolean
  // Phones: the filter bar shortened something, so the filters are written out
  spellOut?: boolean
}>()

const emit = defineEmits<{
  open: [section: HeadlineSection]
}>()

const viewMode = defineModel<'card' | 'compact'>('viewMode', { required: true })

const { loggedIn, ready: sessionReady } = useUserSession()
const { filters, mapNarrows, needsArea, touchLocation, clearMapNarrowing, resetFilters } = useEventFilters()
const { areas, areaSlug } = useArea()
const { getEventTypeLabel } = useEventTypeLabels()
const { getGenreLabel } = useGenreLabels()

// While no place is named the list shows the home area without saving it in the
// filters, so the sentence names it too
const shown = computed(() => {
  const area = defaultAreaShown(needsArea(), areaSlug.value)
  return {
    ...filters.value,
    ...(area ? { selectedRegions: [area] } : {}),
    // The personal filters do nothing for a visitor who is not signed in, so
    // ones left over from an earlier visit are not claimed
    ...(loggedIn.value
      ? {}
      : { myEvents: null, recommended: false, filterByFavoriteArtists: false, filterByFavoriteVenues: false, filterByFavoriteGenres: false }),
  }
})

const headline = computed(() => buildHeadline(shown.value, {
  // Never a raw slug, which could name a hidden area
  region: slug => areaNameInSentence(slug, props.facets?.regionNames ?? {}, areas.value) ?? undefined,
  venue: id => props.venues.find(v => v.id === id)?.name,
  eventType: type => GROUP_NAMES[type] ?? getEventTypeLabel(type) ?? undefined,
  genre: slug => props.genreLabels[slug] ?? getGenreLabel(slug),
}, { mapNarrowed: mapNarrows.value }))

const canClear = computed(() => anythingToClear(shown.value, mapNarrows.value))

const sentenceEl = ref<HTMLElement | null>(null)

// A clear button goes away once pressed, so focus moves to the part it belonged
// to, or to the first part, to keep a keyboard user's place
async function focusPart(index: number) {
  await nextTick()
  const parts = sentenceEl.value?.querySelectorAll<HTMLElement>('.look-part')
  ;(parts?.[index] ?? parts?.[0])?.focus()
}

function clearPart(part: HeadlinePart) {
  if (!part.clears) return
  const index = headline.value.segments.filter(s => typeof s !== 'string').indexOf(part)
  if (part.clears === 'places' && mapNarrows.value) {
    // The same as the sidebar's button: the map stops narrowing, and any ticked
    // towns and venues show again
    clearMapNarrowing()
  } else {
    // Clearing a place is the visitor's own choice about where to look
    if (part.clears === 'places') touchLocation()
    filters.value = withHeadlineCleared(filters.value, part.clears)
  }
  focusPart(index)
}

function clearAll() {
  resetFilters()
  focusPart(0)
}

const countText = computed(() => {
  if (props.loading) return 'Loading'
  const noun = headline.value.mode === 'search'
    ? (props.total === 1 ? 'result' : 'results')
    : (props.total === 1 ? 'event' : 'events')
  return `${props.total.toLocaleString('en-US')} ${noun}`
})

// For visitors who are not signed in: how much is on, when nothing narrows the
// list, so the figures are for the whole area
const areaFigures = computed(() => {
  if (canClear.value || props.loading || !props.facets) return null
  const venueCount = Object.values(props.facets.venueCounts).filter(n => n > 0).length
  if (!props.total || !venueCount) return null
  return `${props.total.toLocaleString('en-US')} events at ${venueCount.toLocaleString('en-US')} venues.`
})
</script>

<template>
  <div class="mb-5">
    <!-- Phones show the count only. The sentence is still read out there, as
         plain words: its buttons would be focusable but invisible. -->
    <h1 class="sr-only lg:hidden">
      {{ headline.text }}.
    </h1>
    <!-- Already read out as the heading above -->
    <p
      v-if="spellOut"
      class="lg:hidden text-[15px] leading-snug"
      aria-hidden="true"
    >
      {{ headline.text }}.
    </p>
    <h1
      ref="sentenceEl"
      class="hidden lg:block font-sans! tracking-normal! text-[1.7rem] leading-snug font-medium max-w-[48ch]"
    >
      <template
        v-for="(segment, index) in headline.segments"
        :key="index"
      >
        <!-- Plain words are positioned like the parts, so a part's marker stroke
             never paints over the word or full stop that follows it -->
        <span
          v-if="typeof segment === 'string'"
          class="relative"
        >{{ segment }}</span>
        <span
          v-else
          class="look-part-wrap"
        ><button
          type="button"
          class="look-part"
          :aria-label="segment.label"
          @click="emit('open', segment.opens)"
        >{{ segment.text }}</button><button
          v-if="segment.clearable"
          type="button"
          class="look-part-clear"
          :aria-label="`Clear ${segment.text}`"
          @click="clearPart(segment)"
        ><UIcon
          name="i-heroicons-x-mark-16-solid"
          class="w-3.5 h-3.5"
          aria-hidden="true"
        /></button></span>
      </template><span class="relative">.</span>
    </h1>

    <div class="mt-1 lg:mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
      <p
        class="text-mute"
        role="status"
      >
        {{ countText }}
      </p>
      <button
        v-if="canClear"
        type="button"
        class="look-link"
        @click="clearAll"
      >
        Clear all
      </button>

      <!-- On phones the choice is in the filter bar -->
      <div
        class="ml-auto hidden lg:inline-flex rounded-lg ring-[1.5px] ring-ink overflow-hidden"
        role="group"
        aria-label="How events are shown"
      >
        <button
          v-for="choice in [{ value: 'card', label: 'Posters' }, { value: 'compact', label: 'List' }] as const"
          :key="choice.value"
          type="button"
          class="px-3.5 py-1.5 font-semibold transition-colors"
          :class="viewMode === choice.value
            ? 'bg-ink text-on-ink cursor-default'
            : 'bg-paper text-ink hover:bg-marker hover:text-on-marker'"
          :aria-pressed="viewMode === choice.value"
          @click="viewMode = choice.value"
        >
          {{ choice.label }}
        </button>
      </div>
    </div>

    <p
      v-if="sessionReady && !loggedIn"
      class="mt-3 text-[15px] text-mute"
    >
      <template v-if="areaFigures">
        {{ areaFigures }}
      </template>
      Hear the bands before you go, and <NuxtLink
        to="/login"
        class="look-link"
      >get this list by email on Wednesdays</NuxtLink>.
    </p>
  </div>
</template>
