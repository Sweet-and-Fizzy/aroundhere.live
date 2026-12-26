<script setup lang="ts">
import { nextTick } from 'vue'
import type { HeadlineSection } from '~/lib/headline'
import type { Event } from '~/composables/useEvents'
import { MAP_EMPTY_MESSAGES } from '~/lib/eventFilters'
import { typesetSize } from '~/lib/posterCard'
import { peekIntent } from '~/lib/peekIntent'

const { events, loading, error: eventsError, pagination, searchTotalCount, fetchEvents, searchEvents } = useEvents()
const { attendance } = useEventAttendance()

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

// Refetch when attendance changes and myEvents filter is active
watch(attendance, () => {
  if (currentFilters.value.myEvents) {
    fetchEvents(currentFilters.value)
  }
}, { deep: true })

// A part of the headline was pressed: show the filter that sets it
const { open: openSidebarSection } = useSidebarSections()
const sidebarEl = ref<HTMLElement | null>(null)
const sidebarRef = ref<{ showFilters: () => void } | null>(null)
const phoneBar = ref<{ openSheet: (key: 'when' | 'where' | 'what' | 'forYou') => void, openSearch: () => void } | null>(null)
// The phone bar had to shorten an answer, so the filters are spelled out under it
const barShortened = ref(false)

async function openFilter(section: HeadlineSection) {
  // Below `lg` the filters open in a sheet from the phone bar
  if (!window.matchMedia('(min-width: 64rem)').matches) {
    if (section === 'search') phoneBar.value?.openSearch()
    else phoneBar.value?.openSheet(section === 'myEvents' ? 'forYou' : section)
    return
  }
  sidebarCollapsed.value = false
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
  && !sidebarCollapsed.value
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

// Track active sidebar tab for dynamic width
const sidebarTab = ref<'filters' | 'chat'>('filters')

function handleTabChange(tab: 'filters' | 'chat') {
  sidebarTab.value = tab
}

// Sidebar collapse state - persist in localStorage
const sidebarCollapsed = ref(false)
onMounted(() => {
  const saved = localStorage.getItem('sidebarCollapsed')
  if (saved === 'true') {
    sidebarCollapsed.value = true
  }
})
watch(sidebarCollapsed, (newValue) => {
  localStorage.setItem('sidebarCollapsed', String(newValue))
})

// Playlist banner dismiss state (resets after 7 days)
const playlistBannerDismissed = ref(false)
onMounted(() => {
  const dismissedAt = localStorage.getItem('playlistBannerDismissedAt')
  if (dismissedAt) {
    const daysSinceDismissed = (Date.now() - parseInt(dismissedAt)) / (1000 * 60 * 60 * 24)
    playlistBannerDismissed.value = daysSinceDismissed < 7
  }
})
function dismissPlaylistBanner() {
  playlistBannerDismissed.value = true
  localStorage.setItem('playlistBannerDismissedAt', String(Date.now()))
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
  title: 'AroundHere - Live Shows',
  description: () => `Find live music events, concerts, and shows in ${regionName.value}. Browse upcoming shows at local venues.`,
  // Open Graph (no region for sharing)
  ogTitle: 'AroundHere - Discover Live Events Near You',
  ogDescription: 'Find live music, concerts, comedy shows, and local events. Browse upcoming performances at venues near you.',
  ogUrl: siteUrl,
  ogType: 'website',
  ogImage: `${siteUrl}/og-image.png`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'AroundHere - Discover Live Events Near You',
  twitterDescription: 'Find live music, concerts, comedy, and local events at venues near you.',
  twitterImage: `${siteUrl}/og-image.png`,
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
        :class="sidebarCollapsed ? 'lg:w-0' : (sidebarTab === 'chat' ? 'lg:w-[28rem]' : 'lg:w-72')"
        @focusin="sidebarFocused = true"
        @focusout="onSidebarFocusOut"
      >
        <div class="sticky top-4 flex flex-col relative">
          <div
            v-show="!sidebarCollapsed"
            class="border border-gray-200 rounded-lg bg-white shadow-sm overflow-hidden flex flex-col"
            :class="sidebarTab === 'chat' ? 'h-[calc(100vh-6rem)]' : ''"
          >
            <SidebarTabs
              ref="sidebarRef"
              :venues="venues"
              :genres="genres"
              :genre-labels="genreLabels"
              :facets="facets"
              :result-count="events.length"
              @tab-change="handleTabChange"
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

          <!-- Collapse Button - sticks out from left edge -->
          <button
            v-show="!sidebarCollapsed"
            class="absolute left-0 top-32 -translate-x-full bg-white border border-gray-200 border-r-0 rounded-l-md py-4 px-1.5 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
            aria-label="Collapse sidebar"
            @click="sidebarCollapsed = !sidebarCollapsed"
          >
            <UIcon
              name="i-heroicons-chevron-left"
              class="w-3.5 h-3.5 text-gray-600"
              aria-hidden="true"
            />
          </button>

          <!-- Expand Button - shows as a vertical tab when collapsed -->
          <button
            v-show="sidebarCollapsed"
            class="absolute -left-6 top-32 z-30 bg-white border border-gray-200 border-l-0 rounded-r-md py-4 px-1.5 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-primary-500 transition-colors"
            aria-label="Expand sidebar"
            @click="sidebarCollapsed = !sidebarCollapsed"
          >
            <UIcon
              name="i-heroicons-chevron-right"
              class="w-3.5 h-3.5 text-gray-600"
              aria-hidden="true"
            />
          </button>
        </div>
      </aside>

      <!-- Main Content -->
      <main class="flex-1 min-w-0">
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

        <!-- Feedback Banner -->
        <div
          v-if="!playlistBannerDismissed"
          class="flex items-center justify-between gap-3 mb-3 px-3 py-2 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg"
        >
          <div class="flex items-center gap-2 text-sm text-gray-900">
            <UIcon
              name="i-heroicons-chat-bubble-left-right"
              class="w-4 h-4 flex-shrink-0 text-blue-600"
            />
            <span>Know about a show that isn't listed? <NuxtLink
              to="/events/submit"
              class="font-medium underline hover:text-gray-700"
            >Submit an event</NuxtLink> — or send us feedback at <a
              href="mailto:whatsup@aroundhere.live"
              class="font-medium underline hover:text-gray-700"
            >whatsup@aroundhere.live</a></span>
          </div>
          <button
            class="text-gray-500 hover:text-gray-700 p-1 focus:outline-none focus:ring-2 focus:ring-primary-500 rounded"
            aria-label="Dismiss banner"
            @click="dismissPlaylistBanner"
          >
            <UIcon
              name="i-heroicons-x-mark"
              class="w-4 h-4"
              aria-hidden="true"
            />
          </button>
        </div>

        <HomeHeadline
          v-model:view-mode="viewMode"
          :venues="venues"
          :genre-labels="genreLabels"
          :facets="facets"
          :total="isSearching ? events.length : pagination.total"
          :loading="loading || waitingForArea"
          :spell-out="barShortened"
          @open="openFilter"
        />

        <div class="flex flex-col gap-1 mb-3 sm:mb-4 px-1">
          <!-- Hint when no results but there are results without filters -->
          <div
            v-if="isSearching && events.length === 0 && searchTotalCount > 0 && !loading"
            class="flex items-center gap-2 text-sm text-amber-600 bg-amber-50 px-3 py-2 rounded-md"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="w-4 h-4"
            />
            <span>No results with current filters, but {{ searchTotalCount }} found in all events.</span>
            <button
              class="font-medium underline"
              @click="searchAllEvents"
            >
              Clear filters
            </button>
          </div>
          <!-- Hint when there ARE results but more exist outside filters -->
          <div
            v-else-if="isSearching && moreResultsOutsideFilters > 0 && !loading"
            class="flex items-center gap-2 text-sm text-gray-600"
          >
            <UIcon
              name="i-heroicons-information-circle"
              class="w-4 h-4"
            />
            <span>{{ moreResultsOutsideFilters }} more result{{ moreResultsOutsideFilters !== 1 ? 's' : '' }} outside current filters</span>
            <button
              class="text-primary-600 hover:text-primary-700 font-medium underline"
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
          class="mt-4 sm:mt-6 text-center pb-4"
        >
          <UButton
            color="primary"
            variant="soft"
            size="md"
            class="w-full sm:w-auto"
            @click="loadMore"
          >
            Show More Days
          </UButton>
          <p class="text-xs sm:text-sm text-gray-600 mt-2">
            Showing {{ events.length }} of {{ pagination.total }} events
          </p>
        </div>
      </main>
    </div>

    <!-- Floating Chat Button - Mobile/Tablet only (hidden on desktop) -->
    <FloatingChatButton />
  </div>
</template>
