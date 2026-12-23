<script setup lang="ts">
import type { EventFilters } from '~/composables/useEvents'

const { loggedIn, ready: sessionReady } = useUserSession()
const { favorites, loading: favoritesLoading } = useFavorites()
const { events, loading, error: eventsError, pagination, searchTotalCount, fetchEvents, searchEvents } = useEvents()
const { attendance } = useEventAttendance()

// Fetch user preferences to check for taste profile
const hasTasteProfile = ref(false)
const preferencesLoading = ref(false)

async function fetchUserPreferences() {
  if (!loggedIn.value) {
    hasTasteProfile.value = false
    return
  }
  preferencesLoading.value = true
  try {
    const prefs = await $fetch('/api/user/preferences')
    hasTasteProfile.value = prefs.hasTasteProfile ?? false
  } catch {
    hasTasteProfile.value = false
  } finally {
    preferencesLoading.value = false
  }
}

// Fetch on mount and when login changes
onMounted(() => {
  if (loggedIn.value) {
    fetchUserPreferences()
  }
})

watch(loggedIn, (isLoggedIn) => {
  if (isLoggedIn) {
    fetchUserPreferences()
  } else {
    hasTasteProfile.value = false
  }
})

// Computed state for hero section - wait for session, favorites, and preferences to load
const heroReady = computed(() => {
  // If session isn't ready yet, we're loading
  if (!sessionReady.value) return false
  // If not logged in, we're ready (no favorites to load)
  if (!loggedIn.value) return true
  // If logged in but favorites or preferences still loading, not ready
  if (favoritesLoading.value || preferencesLoading.value) return false
  return true
})

// Determine hero state - user has set up interests if they have a taste profile OR favorites
const hasFavorites = computed(() => {
  // If user has a taste profile, they've set up interests
  if (hasTasteProfile.value) return true
  // Also check traditional favorites
  return favorites.value.artists.length > 0 ||
    favorites.value.venues.length > 0 ||
    favorites.value.genres.length > 0 ||
    favorites.value.eventTypes.length > 0
})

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

// Shared filter state; the panels edit it and this page fetches when it changes
const {
  apiFilters,
  pendingVenueSlugs,
  restore,
  resolvePendingVenues,
  canAutoSelectRegion,
  autoSelectRegion,
  persist,
  clearFiltersKeepSearch,
} = useEventFilters()
const { updateRegion, region: currentRegion, loaded: currentRegionLoaded } = useCurrentRegion()

// The filters behind the events on screen; facets, paging and the search hints follow these
const currentFilters = ref<EventFilters>({})

// Refetch when attendance changes and myEvents filter is active
watch(attendance, () => {
  if (currentFilters.value.myEvents) {
    fetchEvents(currentFilters.value)
  }
}, { deep: true })

// Ref to sidebar component for calling methods (desktop)
const sidebarRef = ref<{
  openChatWithMessage: (message: string) => void
} | null>(null)


// Ref to floating chat button for calling methods (mobile/tablet)
const floatingChatRef = ref<{
  openWithMessage: (message: string) => void
} | null>(null)

// Hero chat input
const heroChatInput = ref('')
const heroChatInputRef = ref<HTMLInputElement | null>(null)
const heroSuggestions = [
  { icon: '✨', text: 'Recommend something for me' },
  { icon: '⭐', text: "What's happening this weekend?" },
]

function focusHeroInput() {
  // Only focus if user is at the top of the page
  if (window.scrollY < 100) {
    heroChatInputRef.value?.focus()
  }
}

function submitHeroChat(messageOrEvent?: string | Event) {
  const query = typeof messageOrEvent === 'string' ? messageOrEvent : heroChatInput.value.trim()
  if (!query) return

  // Check if we're on desktop (lg breakpoint = 1024px) or mobile/tablet
  const isDesktop = window.innerWidth >= 1024

  if (isDesktop) {
    // Expand sidebar if collapsed
    if (sidebarCollapsed.value) {
      sidebarCollapsed.value = false
    }
    // Open the chat sidebar on desktop
    sidebarRef.value?.openChatWithMessage(query)
  } else {
    // Open the floating chat drawer on mobile/tablet
    floatingChatRef.value?.openWithMessage(query)
  }

  heroChatInput.value = ''
}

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

// Fetch facet counts based on current filters (including search query)
const facetParams = computed(() => {
  const params: Record<string, string> = {}
  if (currentFilters.value.q) params.q = currentFilters.value.q
  if (currentFilters.value.startDate) params.startDate = currentFilters.value.startDate
  if (currentFilters.value.endDate) params.endDate = currentFilters.value.endDate
  if (currentFilters.value.venueIds?.length) params.venueIds = currentFilters.value.venueIds.join(',')
  if (currentFilters.value.genres?.length) params.genres = currentFilters.value.genres.join(',')
  if (currentFilters.value.cities?.length) params.cities = currentFilters.value.cities.join(',')
  if (currentFilters.value.eventTypes?.length) params.eventTypes = currentFilters.value.eventTypes.join(',')
  if (currentFilters.value.musicOnly !== undefined) params.musicOnly = String(currentFilters.value.musicOnly)
  if (currentFilters.value.nonMusicOnly) params.nonMusicOnly = 'true'
  if (currentFilters.value.regions?.length) params.regions = currentFilters.value.regions.join(',')
  if (currentFilters.value.favoriteArtistIds?.length) params.favoriteArtistIds = currentFilters.value.favoriteArtistIds.join(',')
  if (currentFilters.value.favoriteVenueIds?.length) params.favoriteVenueIds = currentFilters.value.favoriteVenueIds.join(',')
  if (currentFilters.value.favoriteGenres?.length) params.favoriteGenres = currentFilters.value.favoriteGenres.join(',')
  if (currentFilters.value.favoritesOnly) params.favoritesOnly = 'true'
  return params
})

// Facets data - fetched manually to avoid useFetch watch causing scroll issues
interface FacetsData {
  venueCounts: Record<string, number>
  genreCounts: Record<string, number>
  typeCounts: Record<string, number>
  cityCounts: Record<string, number>
  cityRegions: Record<string, string>
  musicCount: number
  nonMusicCount: number
}
const facetsData = ref<FacetsData | null>(null)

// Fetch facets when filters change
watch(facetParams, async (params) => {
  try {
    facetsData.value = await $fetch<FacetsData>('/api/events/facets', { params })
  } catch {
    // Ignore facet fetch errors
  }
}, { immediate: true })

const facets = computed(() => facetsData.value ?? undefined)

// Fetch only when the filters actually differ from the last request, since the
// computed filters re-evaluate on unrelated changes (favorites loading, restores)
// Kept across navigations, since the loaded events persist in useState too
const lastRequestKey = useState('event-filters-last-request', () => '')
let regionFallback: ReturnType<typeof setTimeout> | undefined
async function requestEvents(filters: EventFilters) {
  clearTimeout(regionFallback)
  regionFallback = undefined
  const key = JSON.stringify(filters)
  if (key === lastRequestKey.value) return
  lastRequestKey.value = key
  currentFilters.value = filters
  if (filters.q) {
    await searchEvents(filters)
  } else {
    await fetchEvents(filters)
  }
  // Let the same filters be tried again after a failure
  if (eventsError.value && lastRequestKey.value === key) {
    lastRequestKey.value = ''
  }
}

// Clear filters and search again (for "search all events" hint)
function searchAllEvents() {
  clearFiltersKeepSearch()
}

// Saved filters only exist in the browser, so they're applied after mount to keep
// hydration matching the server render
let searchTimeout: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  restore(venues.value)

  // Initialize region from saved map bounds or default center
  try {
    const savedBounds = localStorage.getItem('mapBounds')
    if (savedBounds) {
      const bounds = JSON.parse(savedBounds)
      updateRegion((bounds.north + bounds.south) / 2, (bounds.east + bounds.west) / 2, true)
    } else {
      // Use default center (Northampton area)
      updateRegion(42.32, -72.63, true)
    }
  } catch {
    updateRegion(42.32, -72.63, true)
  }

  // Reflect the restored filters in the URL right away, so it can be shared
  persist(venues.value)

  // Events persist across navigations via useState, so a return trip with the same
  // filters shows them as-is; a link with new filters fetches
  if (events.value.length > 0 && JSON.stringify(apiFilters.value) === lastRequestKey.value) {
    currentFilters.value = apiFilters.value
  } else if (pendingVenueSlugs.value.length === 0) {
    if (canAutoSelectRegion() && !currentRegionLoaded.value) {
      // First visit: wait briefly for region detection so the first request already
      // uses the visitor's region, falling back to defaults if detection is slow
      regionFallback = setTimeout(() => requestEvents(apiFilters.value), 1500)
    } else {
      requestEvents(apiFilters.value)
    }
  }

  // Registered after the first request so restoring doesn't fetch twice
  watch(apiFilters, (next, prev) => {
    persist(venues.value)
    clearTimeout(searchTimeout)
    // Typing in search waits for a pause; any other change fetches right away
    const onlySearchChanged = prev && JSON.stringify({ ...next, q: undefined }) === JSON.stringify({ ...prev, q: undefined })
    if (onlySearchChanged) {
      searchTimeout = setTimeout(() => requestEvents(apiFilters.value), 300)
    } else {
      requestEvents(next)
    }
  })

  watch(venues, (list) => resolvePendingVenues(list))

  watch(currentRegionLoaded, (loaded) => {
    if (!loaded) return
    autoSelectRegion(currentRegion.value?.slug)
    // Release a first request that was waiting on the region
    if (regionFallback) requestEvents(apiFilters.value)
  }, { immediate: true })
})

onUnmounted(() => {
  clearTimeout(searchTimeout)
  clearTimeout(regionFallback)
})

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
const { regionName, loaded: regionLoaded } = useCurrentRegion()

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
    <!-- Hero Section -->
    <div
      class="text-white py-6 px-4 sm:py-8 sm:px-6 rounded-lg sm:rounded-xl mb-4 sm:mb-8"
      style="background: radial-gradient(ellipse at center, #374151 0%, #1f2937 60%, #111827 100%);"
    >
      <div class="flex flex-col md:flex-row items-center gap-4 md:gap-8">
        <!-- Logo -->
        <div class="flex-shrink-0 mx-auto md:mx-0">
          <AnimatedLogo
            :playing="true"
            class="w-40 md:w-56"
          />
        </div>

        <!-- Content changes based on user state -->
        <div class="flex-1 w-full">
          <!-- Loading state while session/favorites load -->
          <template v-if="!heroReady">
            <div class="animate-pulse">
              <div class="h-6 md:h-7 bg-gray-700 rounded w-2/3 mb-3 mx-auto md:mx-0" />
              <div class="h-4 bg-gray-700 rounded w-full mb-2 mx-auto md:mx-0" />
              <div class="h-4 bg-gray-700 rounded w-3/4 mb-4 mx-auto md:mx-0" />
              <div class="flex gap-3 justify-center md:justify-start">
                <div class="h-10 w-32 bg-gray-700 rounded-lg" />
                <div class="h-10 w-28 bg-gray-700 rounded-lg" />
              </div>
            </div>
          </template>

          <!-- State 1: Anonymous user - prompt to sign in -->
          <template v-else-if="!loggedIn">
            <h2 class="text-lg md:text-xl font-semibold mb-3 text-center md:text-left">
              Discover live music<TypeWriter
                v-if="regionLoaded"
                :text="` in ${regionName}`"
                :delay="40"
                :start-delay="100"
              />
            </h2>
            <p class="text-gray-300 mb-4 text-center md:text-left">
              Follow your favorite artists and venues. Get notified when they have upcoming shows.
            </p>
            <div class="flex flex-wrap gap-3 justify-center md:justify-start">
              <NuxtLink
                to="/login"
                class="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-gray-900 font-semibold rounded-lg hover:bg-gray-100 transition-colors"
              >
                Get Started
                <UIcon
                  name="i-heroicons-arrow-right"
                  class="w-4 h-4"
                />
              </NuxtLink>
              <NuxtLink
                to="/how-it-works"
                class="inline-flex items-center gap-2 px-5 py-2.5 border border-gray-500 text-gray-300 font-medium rounded-lg hover:bg-gray-800 hover:border-gray-400 transition-colors"
              >
                How It Works
              </NuxtLink>
            </div>
          </template>

          <!-- State 2: Logged in but no interests - prompt to add interests -->
          <template v-else-if="!hasFavorites">
            <h2 class="text-lg md:text-xl font-semibold mb-3 text-center md:text-left">
              Welcome! Let's personalize your experience.
            </h2>
            <p class="text-gray-300 mb-4 text-center md:text-left">
              Tell us what you're into to get personalized recommendations and notifications.
            </p>
            <div class="flex flex-wrap gap-3 justify-center md:justify-start">
              <NuxtLink
                to="/interests"
                class="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-gray-900 font-semibold rounded-lg hover:bg-gray-100 transition-colors"
              >
                <UIcon
                  name="i-heroicons-heart-solid"
                  class="w-4 h-4 text-red-500"
                />
                Add Interests
              </NuxtLink>
              <span class="text-gray-400 text-sm self-center">
                takes less than a minute
              </span>
            </div>
          </template>

          <!-- State 3: Has favorites - show chat interface -->
          <template v-else>
            <h2 class="text-lg md:text-xl font-semibold mb-3 text-center md:text-left">
              Ask me about local events<TypeWriter
                v-if="regionLoaded"
                :text="` in ${regionName}`"
                :delay="40"
                :start-delay="100"
                @complete="focusHeroInput"
              />
            </h2>

            <!-- Input Form -->
            <form
              class="flex gap-2 mb-3"
              @submit.prevent="submitHeroChat"
            >
              <div class="flex-1 relative">
                <input
                  ref="heroChatInputRef"
                  v-model="heroChatInput"
                  type="text"
                  placeholder="Type your question here"
                  class="hero-chat-input w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                >
              </div>
              <button
                type="submit"
                class="px-4 py-3 bg-green-500 hover:bg-green-600 rounded-lg transition-colors flex items-center justify-center"
                :disabled="!heroChatInput.trim()"
                aria-label="Send message"
              >
                <UIcon
                  name="i-heroicons-arrow-right"
                  class="w-5 h-5 text-white"
                  aria-hidden="true"
                />
              </button>
            </form>

            <!-- Suggestion Chips + Playlist Link -->
            <div class="flex flex-wrap items-center gap-2 justify-center md:justify-start">
              <button
                v-for="suggestion in heroSuggestions"
                :key="suggestion.text"
                class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-gray-600 rounded-full text-sm text-gray-300 hover:bg-gray-800 hover:border-gray-500 transition-colors"
                @click="submitHeroChat(suggestion.text)"
              >
                <span class="brightness-200 contrast-125">{{ suggestion.icon }}</span>
                {{ suggestion.text }}
              </button>
              <span class="text-gray-500 hidden md:inline">|</span>
              <span class="text-gray-400 text-sm hidden md:inline">Preview artists on</span>
              <NuxtLink
                to="/playlist"
                class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1DB954] hover:bg-[#1ed760] rounded-full text-sm text-white font-medium transition-colors"
              >
                <SpotifyIcon class="w-4 h-4" />
                <span class="hidden md:inline">Our Playlist</span>
                <span class="md:hidden">Preview Artists</span>
              </NuxtLink>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- Two-column layout on lg+ screens -->
    <div class="lg:flex lg:gap-6">
      <!-- Sidebar with Tabs - Desktop only -->
      <aside
        class="hidden lg:block flex-shrink-0 transition-all duration-300 ease-in-out relative"
        :class="sidebarCollapsed ? 'lg:w-0' : (sidebarTab === 'chat' ? 'lg:w-[28rem]' : 'lg:w-72')"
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
        <!-- Compact Filters - Mobile/Tablet only -->
        <div class="lg:hidden">
          <EventFilters
            :venues="venues"
            :genres="genres"
            :genre-labels="genreLabels"
            :facets="facets"
          />
        </div>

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

        <!-- Results Header -->
        <div class="flex flex-col gap-1 mb-3 sm:mb-4 px-1">
          <div class="flex justify-between items-center">
            <h2 class="text-sm sm:text-lg font-semibold text-gray-700">
              <span v-if="loading">Loading...</span>
              <span v-else-if="isSearching">
                {{ events.length }} result{{ events.length !== 1 ? 's' : '' }} for "{{ currentFilters.q }}"
              </span>
              <span v-else>
                {{ events.length }} of {{ pagination.total }} events
              </span>
            </h2>

            <!-- View Toggle Buttons -->
            <div
              class="flex gap-1 bg-gray-100 rounded-lg p-1"
              role="group"
              aria-label="View mode"
            >
              <button
                :class="[
                  'p-1.5 rounded transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500',
                  viewMode === 'card'
                    ? 'bg-white shadow-sm text-primary-600'
                    : 'text-gray-600 hover:text-gray-800'
                ]"
                aria-label="Card view"
                :aria-pressed="viewMode === 'card'"
                @click="viewMode = 'card'"
              >
                <UIcon
                  name="i-heroicons-squares-2x2"
                  class="w-4 h-4 sm:w-5 sm:h-5"
                  aria-hidden="true"
                />
              </button>
              <button
                :class="[
                  'p-1.5 rounded transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500',
                  viewMode === 'compact'
                    ? 'bg-white shadow-sm text-primary-600'
                    : 'text-gray-600 hover:text-gray-800'
                ]"
                aria-label="Compact view"
                :aria-pressed="viewMode === 'compact'"
                @click="viewMode = 'compact'"
              >
                <UIcon
                  name="i-heroicons-bars-3"
                  class="w-4 h-4 sm:w-5 sm:h-5"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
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
          :loading="loading"
          :view-mode="viewMode"
          :active-event-types="currentFilters.eventTypes"
          :recommendation-reasons="recommendationReasons"
          :recommendation-scores="recommendationScores"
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

    <BackToTop />

    <!-- Floating Chat Button - Mobile/Tablet only (hidden on desktop) -->
    <FloatingChatButton ref="floatingChatRef" />
  </div>
</template>

<style>
/* Override global input styles for hero chat input */
.hero-chat-input {
  color: white !important;
  caret-color: white;
}

.hero-chat-input::placeholder {
  color: #9ca3af !important;
}

/* Fade transition for region name */
.fade-enter-active {
  transition: opacity 0.4s ease;
}
.fade-enter-from {
  opacity: 0;
}
</style>
