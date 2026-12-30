<script setup lang="ts">
import { nextTick } from 'vue'
import type { HeadlineSection } from '~/lib/headline'
import type { Event } from '~/composables/useEvents'
import { MAP_EMPTY_MESSAGES } from '~/lib/eventFilters'
import { typesetSize } from '~/lib/posterCard'
import { peekIntent } from '~/lib/peekIntent'

// Old links that filtered this page to saved events go to their own page
definePageMeta({ middleware: ['saved-events-link'] })

const { events, loading, error: eventsError, pagination, searchTotalCount, fetchEvents, searchEvents } = useEvents()

// Fetch venues and genres for filters
const { data: venuesData } = await useFetch('/api/venues')
const venues = computed(() => venuesData.value?.venues ?? [])

const { data: genresData } = await useFetch('/api/genres')
const genres = computed(() => genresData.value?.genres ?? [])
const genreLabels = computed(() => genresData.value?.genreLabels ?? {})

// View mode toggle - persist in localStorage
const viewMode = ref<'card' | 'compact'>('card')
onMounted(() => {
  const saved = localStorage.getItem('eventViewMode')
  if (saved === 'compact' || saved === 'card') {
    viewMode.value = saved
  }
})
watch(viewMode, (newMode) => {
  localStorage.setItem('eventViewMode', newMode)
})

// Shared filter state; the panels edit it, and the loader asks for events when it
// changes. The header works out the home area; the loader does not wait on it
// except on a first visit, briefly (waitingForArea).
const { clearFiltersKeepSearch, mapEmpty } = useEventFilters()
// The map narrowed to a part with no venues: say so, with the way out
const emptyListMessage = computed(() => mapEmpty.value ? MAP_EMPTY_MESSAGES[mapEmpty.value] : undefined)
const { currentFilters, waitingForArea, start: startEventList, stop: stopEventList } = useEventListLoader(venues, { error: eventsError, fetchEvents, searchEvents })
onMounted(startEventList)
onUnmounted(stopEventList)

// A part of the headline was pressed: show the filter that sets it
const { open: openSidebarSection, toggle: toggleSidebarSection, openSection } = useSidebarSections()
const sidebarEl = ref<HTMLElement | null>(null)
const sidebarRef = ref<{ showFilters: () => void } | null>(null)
const phoneBar = ref<{ openSheet: (key: 'when' | 'where' | 'what' | 'forYou') => void, openSearch: () => void } | null>(null)
// The phone bar had to shorten an answer, so the filters are spelled out under it
const barShortened = ref(false)

async function openFilter(section: HeadlineSection) {
  // Below `lg` the filters open in a sheet from the phone bar
  if (!window.matchMedia('(min-width: 64rem)').matches) {
    if (section === 'search') phoneBar.value?.openSearch()
    else phoneBar.value?.openSheet(section)
    return
  }
  // Pressing the part whose section is open closes it
  if (section !== 'search' && section === openBeside.value) {
    toggleSidebarSection(section)
    return
  }
  sidebarRef.value?.showFilters()
  if (section !== 'search') openSidebarSection(section)
  await nextTick()
  const target = section === 'search'
    ? sidebarEl.value?.querySelector<HTMLElement>('input[type="text"], input[type="search"]')
    : sidebarEl.value?.querySelector<HTMLElement>(`[data-sidebar-section="${section}"]`)
  target?.focus()
}

// In the list view, the poster of the row being pointed at (or its title set
// as a card, when it has none) is laid over the filters, where there is a pointer
const { formatTime } = useEventTime()
const canPeek = ref(false)
const peekEvent = ref<Event | null>(null)
// The last poster shown stays while it fades out
const peekShown = ref<Event | null>(null)
// A poster that will not load gives way to the title card
const peekFailed = ref(false)
// While someone is typing or choosing in the filters, the preview must not hide them
const sidebarFocused = ref(false)
let hoverQuery: ReturnType<typeof window.matchMedia> | null = null
const onHoverChange = () => { canPeek.value = hoverQuery?.matches ?? false }
onMounted(() => {
  // A laptop with a touch screen can switch between pointer and touch
  hoverQuery = window.matchMedia('(hover: hover)')
  onHoverChange()
  hoverQuery.addEventListener('change', onHoverChange)
})
onBeforeUnmount(() => hoverQuery?.removeEventListener('change', onHoverChange))
function showPeek(event: Event | null) {
  peekEvent.value = event
  if (event && event.id !== peekShown.value?.id) {
    peekShown.value = event
    peekFailed.value = false
  }
}
// Sweeping the pointer down the list previews only the row it stops on
const peekWait = peekIntent<Event>({ firstDelay: 250, switchDelay: 120, onChange: showPeek, key: e => e.id })
const onPeek = peekWait.want
onBeforeUnmount(peekWait.stop)
function onSidebarFocusOut(e: FocusEvent) {
  const next = e.relatedTarget as Node | null
  if (!next || !(e.currentTarget as HTMLElement).contains(next)) sidebarFocused.value = false
}
const peekPoster = computed(() => peekFailed.value ? null : peekShown.value?.imageUrl ?? null)
const peekOn = computed(() => canPeek.value
  && viewMode.value === 'compact'
  && sidebarTab.value === 'filters'
  && !sidebarFocused.value
  && !!peekEvent.value)
// With no poster, the title set large as on the posters view
const { getEventTypeLabel } = useEventTypeLabels()
const peekKind = computed(() => peekShown.value ? getEventTypeLabel(peekShown.value.eventType) : null)

const peekWhen = computed(() => {
  const event = peekShown.value
  if (!event) return ''
  const timezone = event.venue?.region?.timezone || 'America/New_York'
  const day = new Date(event.startsAt).toLocaleDateString('en-US', { weekday: 'long', timeZone: timezone })
  const time = event.startTimeUnknown ? null : formatTime(event.startsAt, timezone)
  const place = eventLocationName(event)
  return [time ? `${day} ${time}` : day, place].filter(Boolean).join(' at ')
})

// The sidebar widens while it shows the chat
const sidebarTab = ref<'filters' | 'chat'>('filters')
// The section open beside the sentence; none while the chat is in the filters' place
const openBeside = computed(() => sidebarTab.value === 'filters' ? openSection.value : null)

function handleTabChange(tab: 'filters' | 'chat') {
  sidebarTab.value = tab
}

// Track if we're in search mode
const isSearching = computed(() => !!currentFilters.value.q)
const moreResultsOutsideFilters = computed(() => {
  if (!isSearching.value) return 0
  return searchTotalCount.value - events.value.length
})

// Build recommendation reasons map from events that have them (for "Recommended" filter)
const recommendationReasons = computed(() => {
  const map: Record<string, string[]> = {}
  for (const event of events.value) {
    if (event.recommendationReasons && event.recommendationReasons.length > 0) {
      map[event.id] = event.recommendationReasons
    }
  }
  return map
})

// Build recommendation scores map from events that have them (for "Top Pick" badges)
const recommendationScores = computed(() => {
  const map: Record<string, number> = {}
  for (const event of events.value) {
    if (event.recommendationScore !== undefined) {
      map[event.id] = event.recommendationScore
    }
  }
  // Debug: log when we have scores
  if (Object.keys(map).length > 0) {
    const scores = Object.values(map)
    const maxScore = Math.max(...scores)
    console.log('[Index] Recommendation scores:', scores.length, 'events, max:', maxScore, 'first 10:', scores.slice(0, 10))
  }
  return map
})

// Counts beside each filter option, for the filters behind the events on screen
const { facets } = useEventFacets(currentFilters)

// Clear filters and search again (for "search all events" hint)
function searchAllEvents() {
  clearFiltersKeepSearch()
}

async function loadMore() {
  const newOffset = pagination.value.offset + pagination.value.limit
  if (currentFilters.value.q) {
    // For search, increase the limit since search doesn't support pagination
    await searchEvents({
      ...currentFilters.value,
      limit: newOffset + pagination.value.limit,
    })
  } else {
    await fetchEvents({
      ...currentFilters.value,
      offset: newOffset,
    }, true)
  }
}

const config = useRuntimeConfig()
const siteUrl = config.public.siteUrl
const { regionName } = useCurrentRegion()

useSeoMeta({
  title: 'AroundHere.live - Local music and events',
  description: () => `Music, comedy, theater and other events in ${regionName.value}, listed by day.`,
  // Open Graph (no region for sharing)
  ogTitle: 'AroundHere.live - Local music and events',
  ogDescription: 'Music, comedy, theater and other events at local venues, listed by day.',
  ogUrl: siteUrl,
  ogType: 'website',
  ogImage: `${siteUrl}/og-image.png?v=2`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'AroundHere.live - Local music and events',
  twitterDescription: 'Music, comedy, theater and other events at local venues, listed by day.',
  twitterImage: `${siteUrl}/og-image.png?v=2`,
})

useHead({
  link: [
    { rel: 'canonical', href: siteUrl },
  ],
})
</script>

<template>
  <div class="px-2 sm:px-0">
    <!-- Two-column layout on lg+ screens -->
    <div class="lg:flex lg:gap-6">
      <!-- Sidebar with Tabs - Desktop only -->
      <aside
        ref="sidebarEl"
        class="hidden lg:block flex-shrink-0 transition-all duration-300 ease-in-out relative"
        :class="sidebarTab === 'chat' ? 'lg:w-[28rem]' : 'lg:w-72'"
        @focusin="sidebarFocused = true"
        @focusout="onSidebarFocusOut"
      >
        <div class="sticky top-4 flex flex-col relative">
          <div
            class="flex flex-col"
            :class="sidebarTab === 'chat' ? 'h-[calc(100vh-6rem)]' : ''"
          >
            <HomeSidebar
              ref="sidebarRef"
              :venues="venues"
              :genres="genres"
              :genre-labels="genreLabels"
              :facets="facets"
              :result-count="events.length"
              @view-change="handleTabChange"
            />
          </div>

          <div
            v-if="peekShown"
            class="look-peek"
            :class="{ on: peekOn }"
            aria-hidden="true"
          >
            <!-- A new element for each event, so the last poster never sits
                 under the next event's title while its own loads -->
            <img
              v-if="peekPoster"
              :key="peekShown.id"
              :src="peekPoster"
              alt=""
              @error="peekFailed = true"
            >
            <div
              v-else
              class="look-typeset"
            >
              <span
                class="look-typeset-title"
                :class="typesetSize(peekShown.title)"
              >{{ peekShown.title }}</span>
              <span
                v-if="peekKind"
                class="look-typeset-kind"
              >{{ peekKind }}</span>
            </div>
            <!-- The title is on the card itself when there is no poster -->
            <p
              v-if="peekPoster"
              class="font-display font-bold text-[17px] leading-tight mt-2.5"
            >
              {{ peekShown.title }}
            </p>
            <p
              class="text-sm text-mute"
              :class="{ 'mt-2.5': !peekPoster }"
            >
              {{ peekWhen }}
            </p>
          </div>
        </div>
      </aside>

      <!-- Main Content -->
      <div class="flex-1 min-w-0">
        <PhoneFilterBar
          ref="phoneBar"
          v-model:view-mode="viewMode"
          v-model:shortened="barShortened"
          :venues="venues"
          :genres="genres"
          :genre-labels="genreLabels"
          :facets="facets"
          :total="isSearching ? events.length : pagination.total"
          :result-count="events.length"
          :loading="loading || waitingForArea"
        />

        <HomeAreaNote />

        <HomeHeadline
          v-model:view-mode="viewMode"
          :venues="venues"
          :genre-labels="genreLabels"
          :facets="facets"
          :total="isSearching ? events.length : pagination.total"
          :loading="loading || waitingForArea"
          :spell-out="barShortened"
          :open-section="openBeside"
          @open="openFilter"
        />

        <div class="flex flex-col gap-1 mb-3 sm:mb-4 px-1">
          <!-- Hint when no results but there are results without filters -->
          <div
            v-if="isSearching && events.length === 0 && searchTotalCount > 0 && !loading"
            class="look-on-soft flex flex-wrap items-center gap-x-2 rounded-md bg-soft px-3 py-2 text-sm"
          >
            <span>No results with current filters, but {{ searchTotalCount }} found in all events.</span>
            <button
              type="button"
              class="look-link"
              @click="searchAllEvents"
            >
              Clear filters
            </button>
          </div>
          <!-- Hint when there ARE results but more exist outside filters -->
          <div
            v-else-if="isSearching && moreResultsOutsideFilters > 0 && !loading"
            class="flex flex-wrap items-center gap-x-2 text-sm text-mute"
          >
            <span>{{ moreResultsOutsideFilters }} more result{{ moreResultsOutsideFilters !== 1 ? 's' : '' }} outside current filters</span>
            <button
              type="button"
              class="look-link"
              @click="searchAllEvents"
            >
              Search all events
            </button>
          </div>
        </div>

        <!-- Event List -->
        <EventList
          :events="events"
          :loading="loading || waitingForArea"
          :empty-message="emptyListMessage"
          :view-mode="viewMode"
          :active-event-types="currentFilters.eventTypes"
          :recommendation-reasons="recommendationReasons"
          :recommendation-scores="recommendationScores"
          @peek="onPeek"
        />

        <!-- Load More / Pagination -->
        <div
          v-if="pagination.hasMore && !loading"
          class="mt-6 text-center"
        >
          <UButton
            color="neutral"
            variant="outline"
            size="lg"
            @click="loadMore"
          >
            Show more days
          </UButton>
          <p class="mt-2 text-sm text-mute">
            Showing {{ events.length }} of {{ pagination.total }} events
          </p>
        </div>

        <!-- At the foot of the list, for whoever has looked through what's on -->
        <p
          v-if="!loading"
          class="mt-8 border-t border-line pt-4 text-sm text-mute"
        >
          Know about an event that isn't listed? <NuxtLink
            to="/events/submit"
            class="look-link"
          >Submit it</NuxtLink>, <NuxtLink
            to="/contact"
            class="look-link"
          >suggest a venue</NuxtLink>, or write to <a
            href="mailto:whatsup@aroundhere.live"
            class="look-link"
          >whatsup@aroundhere.live</a>.
        </p>
      </div>
    </div>
  </div>
</template>
