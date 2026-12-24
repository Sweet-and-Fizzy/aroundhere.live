<script setup lang="ts">
import { areaMapView, venuesPageView } from '~/lib/area'
import { inMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'
import { venueLinksHtml, type VenueLinkGroup } from '~/lib/venueLinks'

const { data: response } = await useFetch('/api/venues')

// The page shows one area alone: its list, its count and its map. That is the
// home area, by its slug on each venue, so it needs no lookup to have answered:
// the stored home area shows at once, and on a first visit there is a short wait
// (nothing listed) and then the area found or the site's default. The map opens
// on the area and is rebuilt when the area changes. It neither reads nor saves
// the map position the other maps share, so it cannot pull that position toward
// another city.
const { areas, areaSlug } = useArea()
// The area as the visitor's list has it, for where the map opens; none without the list
const shownArea = computed(() => areas.value.find(a => a.slug === areaSlug.value) ?? null)
const view = computed(() => venuesPageView(response.value?.venues || [], areaSlug.value))
const allVenues = computed(() => view.value.venues)

// The list above needs a script, so the server writes a plain link to every public
// venue page into a <noscript> block for readers without one. It is the same for
// everyone (the signed-out rules, whoever is signed in) and is not sent in the
// page's data.
if (import.meta.server) {
  try {
    const { groups } = await $fetch<{ groups: VenueLinkGroup[] }>('/api/venues/links')
    const html = venueLinksHtml(groups)
    if (html) useHead({ noscript: [{ innerHTML: html, tagPosition: 'bodyClose' }] })
  } catch {
    // The page still renders without the links
  }
}

// Track which venues are visible on the map
const mapArea = ref<MapAreaFilter | null>(null)

// Track sidebar filters
const sidebarFilters = ref<Record<string, any>>({})

// Track active sidebar tab for dynamic width
const sidebarTab = ref<'filters' | 'chat'>('filters')

function handleTabChange(tab: 'filters' | 'chat') {
  sidebarTab.value = tab
}

// Filter venues based on both map visibility and sidebar filters
const venues = computed(() => {
  let filtered = allVenues.value

  // Apply map filtering
  const area = mapArea.value
  if (area) {
    filtered = filtered.filter(v => inMapArea(v, area))
  }

  // Apply sidebar filters
  if (sidebarFilters.value.venueTypes?.length > 0) {
    filtered = filtered.filter(v => sidebarFilters.value.venueTypes.includes(v.venueType))
  }

  if (sidebarFilters.value.cities?.length > 0) {
    filtered = filtered.filter(v => v.city && sidebarFilters.value.cities.includes(v.city))
  }

  if (sidebarFilters.value.hasEvents) {
    filtered = filtered.filter(v => (v._count?.events || 0) > 0)
  }

  if (sidebarFilters.value.verified) {
    filtered = filtered.filter(v => v.verified)
  }

  if (sidebarFilters.value.searchQuery) {
    const query = sidebarFilters.value.searchQuery.toLowerCase()
    filtered = filtered.filter(v => v.name.toLowerCase().includes(query))
  }

  return filtered
})

// What the map counts: what is in view (the default), or the radius chosen on
// its Area control, whose circle it draws
function onMapArea(area: MapAreaFilter) {
  mapArea.value = area
}

function handleFilter(filters: Record<string, any>) {
  sidebarFilters.value = filters
}

const config = useRuntimeConfig()
const canonicalUrl = `${config.public.siteUrl}/venues`
const { regionName } = useCurrentRegion()

useSeoMeta({
  title: 'Venues - AroundHere',
  description: () => `Browse music venues in ${regionName.value}. Find bars, clubs, theaters, and more hosting live music.`,
  // Open Graph (no region for sharing)
  ogTitle: 'Local Venues - AroundHere',
  ogDescription: 'Explore venues near you. Find bars, clubs, theaters, and concert halls hosting live music and entertainment.',
  ogUrl: canonicalUrl,
  ogType: 'website',
  ogImage: `${config.public.siteUrl}/og-image-venues.png`,
  ogImageWidth: '1200',
  ogImageHeight: '630',
  // Twitter
  twitterCard: 'summary_large_image',
  twitterTitle: 'Local Venues - AroundHere',
  twitterDescription: 'Explore venues near you hosting live music and entertainment.',
  twitterImage: `${config.public.siteUrl}/og-image-venues.png`,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
  ],
})
</script>

<template>
  <div class="px-2 sm:px-0">
    <!-- Hero Header -->
    <div
      class="text-white py-6 px-4 sm:py-10 sm:px-6 rounded-lg sm:rounded-xl mb-4 sm:mb-8"
      style="background: radial-gradient(ellipse at center, #374151 0%, #1f2937 60%, #111827 100%);"
    >
      <div class="text-center">
        <h1 class="text-2xl sm:text-3xl font-bold mb-1 sm:mb-2">
          Venues
        </h1>
        <p
          class="text-sm sm:text-lg text-white/90"
          :class="{ invisible: view.loading }"
        >
          {{ allVenues.length }} venue{{ allVenues.length === 1 ? '' : 's' }} with live music
        </p>
      </div>
    </div>

    <!-- Map - Full Width -->
    <div class="mb-6">
      <ClientOnly>
        <VenueMap
          v-if="allVenues.length > 0"
          :key="`${areaSlug}-${shownArea?.id ?? ''}`"
          :venues="allVenues"
          :open-on="areaMapView(shownArea)"
          :show-controls="true"
          @area="onMapArea"
        />
      </ClientOnly>
    </div>

    <!-- Filters Count / Status -->
    <div class="mb-4">
      <p
        v-if="!view.loading"
        class="text-sm text-gray-600"
      >
        Showing {{ venues.length }} of {{ allVenues.length }} venues
      </p>
    </div>

    <!-- Two-column layout: Sidebar + Venue List -->
    <div class="lg:flex lg:gap-6">
      <!-- Sidebar with Tabs - Desktop only -->
      <aside
        class="hidden lg:block flex-shrink-0 transition-all duration-300 ease-in-out"
        :class="sidebarTab === 'chat' ? 'lg:w-[28rem]' : 'lg:w-72'"
      >
        <div
          class="sticky top-4 border border-gray-200 rounded-lg bg-white shadow-sm overflow-hidden flex flex-col"
          :class="sidebarTab === 'chat' ? 'h-[calc(100vh-6rem)]' : ''"
        >
          <VenueSidebarTabs
            :venues="allVenues"
            @filter="handleFilter"
            @tab-change="handleTabChange"
          />
        </div>
      </aside>

      <!-- Venue List -->
      <main class="flex-1 min-w-0">
        <div
          v-if="view.loading"
          class="empty"
        >
          Loading venues
        </div>

        <div
          v-else-if="venues.length === 0"
          class="empty"
        >
          No venues found.
        </div>

        <ul
          v-else
          class="venue-list"
        >
          <li
            v-for="venue in venues"
            :key="venue.id"
            class="venue-item"
          >
            <NuxtLink
              :to="`/venues/${venue.slug}`"
              class="venue-link"
            >
              <div class="venue-content">
                <img
                  v-if="venue.logoUrl"
                  :src="venue.logoUrl"
                  :alt="`${venue.name} logo`"
                  class="venue-logo"
                >
                <div class="venue-info">
                  <h2 class="venue-name">
                    {{ venue.name }}
                  </h2>
                  <p
                    v-if="venue.city"
                    class="venue-location"
                  >
                    {{ venue.city }}<template v-if="venue.region">
                      , {{ venue.region.name }}
                    </template>
                  </p>
                  <p class="venue-type">
                    {{ venue.venueType.replace('_', ' ') }}
                  </p>
                  <p
                    v-if="venue._count?.events"
                    class="venue-events"
                  >
                    {{ venue._count.events }} upcoming event{{ venue._count.events === 1 ? '' : 's' }}
                  </p>
                </div>
              </div>
            </NuxtLink>
          </li>
        </ul>
      </main>
    </div>

    <BackToTop />

    <!-- Floating Chat Button - Mobile/Tablet only -->
    <FloatingChatButton />
  </div>
</template>

<style scoped>
.empty {
  padding: 2rem;
  text-align: center;
  color: var(--text-muted, #666);
}

.venue-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1rem;
}

@media (max-width: 1024px) {
  .venue-list {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 900px) {
  .venue-list {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 640px) {
  .venue-list {
    grid-template-columns: 1fr;
  }
}

.venue-item {
  border: 1px solid var(--border-color, #e5e5e5);
  border-radius: 0.5rem;
  overflow: hidden;
}

.venue-link {
  display: block;
  padding: 1rem;
  text-decoration: none;
  color: inherit;
}

.venue-link:hover {
  background: var(--bg-muted, #f5f5f5);
}

.venue-content {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.venue-logo {
  width: 140px;
  height: 140px;
  object-fit: contain;
  background: #1a1a1a;
  border-radius: 0.5rem;
  padding: 1rem;
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .venue-logo {
    width: 100px;
    height: 100px;
    padding: 0.75rem;
  }
}

.venue-info {
  flex: 1;
  min-width: 0;
}

.venue-name {
  margin: 0 0 0.25rem;
  font-size: 1.125rem;
}

.venue-location,
.venue-type,
.venue-events {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted, #666);
}

.venue-events {
  margin-top: 0.5rem;
  color: var(--primary-color, #3b82f6);
}
</style>
