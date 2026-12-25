<script setup lang="ts">
import { nextTick, toRef } from 'vue'
import type { DateRange } from 'reka-ui'
import { DATE_PRESET_LABELS, MAP_EMPTY_MESSAGES, isDefaultEventTypes, withVenuePicked, type EventFilterState } from '~/lib/eventFilters'
import { narrowsList } from '~/lib/mapUse'
import { mapCountNote, mapLineIsStale } from '~/lib/sidebar'
import { venueIdsInMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'

// Import filter sub-components
import ForYouFilter from '~/components/filters/ForYouFilter.vue'
import MyEventsFilter from '~/components/filters/MyEventsFilter.vue'
import LocationFilter from '~/components/filters/LocationFilter.vue'
import DateRangeFilter from '~/components/filters/DateRangeFilter.vue'
import EventTypeFilter from '~/components/filters/EventTypeFilter.vue'
import GenreFilter from '~/components/filters/GenreFilter.vue'

type CalendarDateRange = DateRange | any

// Changing the home area saves a map view of it; an open map reopens there
const { loggedIn } = useUserSession()
const { favorites } = useFavorites()

const props = defineProps<{
  venues?: { id: string; name: string; slug: string; latitude?: number | null; longitude?: number | null; city?: string | null }[]
  genres?: string[]
  genreLabels?: Record<string, string>
  cities?: string[]
  facets?: {
    venueCounts: Record<string, number>
    genreCounts: Record<string, number>
    typeCounts: Record<string, number>
    cityCounts: Record<string, number>
    cityRegions: Record<string, string>
    musicCount: number
    nonMusicCount: number
  }
}>()

const {
  filters,
  mapFilteredVenueIds,
  mapNarrows,
  mapEmpty,
  isRestoring,
  resetFilters: resetSharedFilters,
  onMapArea: setMapArea,
  clearMapFilter,
  clearMapNarrowing,
  setField,
  removeVenue: removeSharedVenue,
  touchLocation,
} = useEventFilters()

// Writable view of one field of the shared filter state
function filterField<K extends keyof EventFilterState>(key: K) {
  return computed<EventFilterState[K]>({
    get: () => filters.value[key],
    set: value => setField(key, value),
  })
}

const datePreset = filterField('datePreset')
const customDateRange = computed<CalendarDateRange | undefined>({
  get: () => filters.value.customDateRange ?? undefined,
  set: (value) => {
    filters.value = { ...filters.value, customDateRange: value?.start && value?.end ? value : null }
  },
})
const selectedRegions = filterField('selectedRegions')
const selectedCities = filterField('selectedCities')
const selectedVenueIds = filterField('selectedVenueIds')
const searchQuery = filterField('searchQuery')
const selectedGenres = filterField('selectedGenres')
const selectedEventTypes = filterField('selectedEventTypes')
const myEvents = filterField('myEvents')
const recommended = filterField('recommended')
const filterByFavoriteArtists = filterField('filterByFavoriteArtists')
const filterByFavoriteVenues = filterField('filterByFavoriteVenues')
const filterByFavoriteGenres = filterField('filterByFavoriteGenres')

// Check if user has any favorites
const hasFavorites = computed(() => {
  return favorites.value.artists.length > 0 ||
    favorites.value.venues.length > 0 ||
    favorites.value.genres.length > 0
})

// Check if any "For You" filter is active (recommended or favorites)
const hasActiveForYouFilter = computed(() => {
  return recommended.value || filterByFavoriteArtists.value || filterByFavoriteVenues.value || filterByFavoriteGenres.value
})

// Summary for "For You" filter button
const forYouSummary = computed(() => {
  const parts: string[] = []
  if (recommended.value) parts.push('Recommended')
  if (filterByFavoriteArtists.value) parts.push('Artists')
  if (filterByFavoriteVenues.value) parts.push('Venues')
  if (filterByFavoriteGenres.value) parts.push('Genres')
  return parts.length > 0 ? parts.join(', ') : null
})

// Labels for saved events filter
const savedEventsLabels: Record<string, string> = {
  all: 'All Saved',
  interested: 'Interested',
  going: 'Going',
}

// Use the location filter composable for hierarchical Region → City → Venue selection
const {
  venuesByRegion,
  venuesByCity,
  locationSummary,
  expandedRegions,
  expandedCities,
  isCityFullySelected,
  isCityPartiallySelected,
  toggleCitySelection,
  isRegionFullySelected,
  isRegionPartiallySelected,
  toggleRegionSelection,
} = useLocationFilter(
  toRef(props, 'venues'),
  toRef(props, 'facets'),
  selectedRegions,
  selectedCities,
  selectedVenueIds
)

const locationPopoverOpen = ref(false)

// Map filter state
// Shared localStorage key for map bounds (used across all pages)
const MAP_BOUNDS_KEY = 'mapBounds'
const mapAccordionOpen = ref<string | undefined>(undefined)
// Rebuilt when the home area changes, without narrowing the list as it reopens
const { key: mapKey, quiet: mapQuiet, settled: onMapReady } = useMapRemount(() => mapAccordionOpen.value !== undefined)

// Venues with coordinates for the map
const venuesWithCoords = computed(() =>
  props.venues?.filter(v => v.latitude && v.longitude) || []
)

// The map decides the place once it narrows the list, so it narrows only when
// the person moves or zooms it: not as it opens, reopens, or changes size
const mapShown = ref<MapAreaFilter | null>(null)
function onMapArea(area: MapAreaFilter, byPerson: boolean) {
  mapShown.value = area
  if (!narrowsList(byPerson, mapQuiet.value)) return
  setMapArea(area, props.venues ?? [], true)
}
watch(mapAccordionOpen, (open) => {
  if (open === undefined) mapShown.value = null
})

// The line under the map says what is listed. After a turn of the phone, or
// for a narrowing made in the other panel or by a link, the map can show
// other venues, and the line says so.
const mapLine = computed(() => mapCountNote(
  mapNarrows.value ? mapFilteredVenueIds.value?.length ?? null : null,
  mapLineIsStale(
    filters.value.mapArea,
    mapFilteredVenueIds.value,
    mapShown.value ? venueIdsInMapArea(props.venues ?? [], mapShown.value) : null,
  ),
))

// While the map narrows the list it is the place: the area and town ticks do
// not apply until it is cleared, and the panel says so
const mapNotice = computed(() => mapEmpty.value
  ? MAP_EMPTY_MESSAGES[mapEmpty.value]
  : 'The map is deciding where. Clear it to use these.')

function resetMap() {
  clearMapFilter()
  // Force map to re-render by toggling the accordion
  const wasOpen = mapAccordionOpen.value
  mapAccordionOpen.value = undefined
  nextTick(() => {
    mapAccordionOpen.value = wasOpen
  })
}

// Check if any filters are active (different from defaults)
const hasActiveFilters = computed(() => {
  return (
    searchQuery.value !== '' ||
    selectedRegions.value.length > 0 ||
    selectedCities.value.length > 0 ||
    selectedVenueIds.value.length > 0 ||
    selectedGenres.value.length > 0 ||
    !isDefaultEventTypes(selectedEventTypes.value) ||
    datePreset.value !== 'all' ||
    mapNarrows.value ||
    myEvents.value !== null ||
    hasActiveForYouFilter.value
  )
})

// Reset all filters to defaults, keeping the current region
function resetFilters() {
  resetSharedFilters()
}

// Date preset labels for display
const datePresetLabels: Record<string, string> = { ...DATE_PRESET_LABELS, custom: 'Custom' }

// A venue from outside the selected area brings its area along, so it is not hidden
function pickVenue(venueId: string) {
  const city = props.venues?.find(v => v.id === venueId)?.city
  touchLocation()
  filters.value = withVenuePicked(filters.value, { id: venueId, city }, props.facets?.cityRegions ?? {})
}


// Custom labels for multi-selects
const locationLabel = computed(() => {
  // Show summary of selected regions, cities, or venues
  if (selectedRegions.value.length === 0 && selectedCities.value.length === 0 && selectedVenueIds.value.length === 0) {
    return 'Location'
  }
  return locationSummary.value || 'Location'
})

// Use label composables for formatting
const { getGenreLabel } = useGenreLabels()
const { getEventTypeLabel } = useEventTypeLabels()

const genreLabel = computed(() => {
  if (selectedGenres.value.length === 0) return 'Genre'

  const validGenres = selectedGenres.value.filter(Boolean)
  if (validGenres.length === 0) return 'Genre'

  const first = validGenres[0]!
  const firstLabel = getGenreLabel(first)
  if (validGenres.length === 1) return firstLabel
  if (validGenres.length === 2) {
    return `${firstLabel}, ${getGenreLabel(validGenres[1]!)}`
  }
  return `${firstLabel} and ${validGenres.length - 1} more`
})

const eventTypeLabel = computed(() => {
  if (selectedEventTypes.value.length === 0) return 'Type'

  const validTypes = selectedEventTypes.value.filter(Boolean)
  if (validTypes.length === 0) return 'Type'

  const first = validTypes[0]!
  const firstLabel = getEventTypeLabel(first)
  if (validTypes.length === 1) return firstLabel
  if (validTypes.length === 2) {
    return `${firstLabel}, ${getEventTypeLabel(validTypes[1]!)}`
  }
  return `${firstLabel} and ${validTypes.length - 1} more`
})


// Display label for date selection
const dateDisplayLabel = computed(() => {
  if (datePreset.value === 'custom' && customDateRange.value) {
    const start = customDateRange.value.start
    const end = customDateRange.value.end
    if (start && end) {
      const formatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
      const startDate = new Date(start.year, start.month - 1, start.day)
      const endDate = new Date(end.year, end.month - 1, end.day)
      return `${formatter.format(startDate)} - ${formatter.format(endDate)}`
    }
  }
  return datePresetLabels[datePreset.value] || 'Select Date'
})

// Watch for complete range selection (both start and end dates selected)
watch(customDateRange, (newRange) => {
  if (isRestoring()) return
  if (newRange?.start && newRange?.end) {
    datePreset.value = 'custom'
  }
}, { deep: true })
</script>

<template>
  <UCard class="mb-4 sm:mb-6">
    <div class="flex flex-col gap-3">
      <!-- Row 1: Search (Full Width) -->
      <div>
        <UInput
          v-model="searchQuery"
          placeholder="Search events, artists..."
          size="md"
          class="w-full"
          :ui="{ base: 'text-gray-900 border-gray-400' }"
        >
          <template #leading>
            <UIcon
              name="i-lucide-search"
              class="w-4 h-4"
            />
          </template>
        </UInput>
      </div>

      <!-- Row 2: Date + Location -->
      <div class="flex gap-2">
        <!-- Date Filter -->
        <UPopover class="flex-1">
          <UButton
            color="neutral"
            :variant="datePreset !== 'all' ? 'soft' : 'outline'"
            class="w-full justify-between"
            trailing-icon="i-lucide-chevron-down"
          >
            <div class="flex items-center gap-2 flex-1 min-w-0">
              <UIcon
                name="i-lucide-calendar"
                class="w-4 h-4 flex-shrink-0"
              />
              <span class="truncate text-sm">{{ dateDisplayLabel }}</span>
            </div>
          </UButton>

          <template #content>
            <div class="p-3 w-[calc(100vw-2rem)] max-w-80">
              <DateRangeFilter
                :model-value="datePreset"
                :custom-range="customDateRange"
                @update:model-value="datePreset = $event"
                @update:custom-range="customDateRange = $event"
              />
            </div>
          </template>
        </UPopover>

        <!-- Location Filter -->
        <div
          v-if="venuesByRegion.length || venuesByCity.length"
          class="flex-1 min-w-0"
        >
          <UPopover v-model:open="locationPopoverOpen">
            <UButton
              color="neutral"
              :variant="selectedRegions.length > 0 || selectedCities.length > 0 || selectedVenueIds.length > 0 ? 'soft' : 'outline'"
              class="w-full justify-between"
              trailing-icon="i-lucide-chevron-down"
            >
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <UIcon
                  name="i-lucide-map-pin"
                  class="w-4 h-4 flex-shrink-0"
                />
                <span class="truncate">{{ mapNarrows ? 'Map area' : locationLabel }}</span>
                <UButton
                  v-if="selectedRegions.length > 0 || selectedCities.length > 0 || selectedVenueIds.length > 0"
                  icon="i-lucide-x"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  class="ml-auto flex-shrink-0"
                  @click.stop="selectedRegions = []; selectedCities = []; selectedVenueIds = []"
                />
              </div>
            </UButton>

            <template #content>
              <div class="p-2 w-80">
                <LocationFilter
                  :venues-by-region="venuesByRegion"
                  :venues-by-city="venuesByCity"
                  :all-venues="props.venues"
                  :selected-regions="selectedRegions"
                  :selected-cities="selectedCities"
                  :selected-venue-ids="selectedVenueIds"
                  :expanded-regions="expandedRegions"
                  :expanded-cities="expandedCities"
                  :is-region-fully-selected="isRegionFullySelected"
                  :is-region-partially-selected="isRegionPartiallySelected"
                  :is-city-fully-selected="isCityFullySelected"
                  :is-city-partially-selected="isCityPartiallySelected"
                  :facets="props.facets"
                  :show-venues="true"
                  :show-search="true"
                  :places-inactive="mapNarrows"
                  @toggle-region="region => expandedRegions.has(region) ? expandedRegions.delete(region) : expandedRegions.add(region)"
                  @toggle-region-selection="toggleRegionSelection"
                  @toggle-city="city => expandedCities.has(city) ? expandedCities.delete(city) : expandedCities.add(city)"
                  @toggle-city-selection="toggleCitySelection"
                  @toggle-venue="venueId => selectedVenueIds.includes(venueId) ? removeSharedVenue(venueId) : pickVenue(venueId)"
                  @select-venue="pickVenue"
                  @remove-venue="removeSharedVenue"
                >
                  <template #before-tree>
                    <div
                      v-if="mapNarrows"
                      class="map-narrowing"
                      role="status"
                    >
                      <span class="text-xs text-gray-700">{{ mapNotice }}</span>
                      <button
                        type="button"
                        class="map-narrowing-clear"
                        aria-label="Clear the map area"
                        @click="clearMapNarrowing"
                      >
                        Clear
                      </button>
                    </div>
                  </template>
                </LocationFilter>
              </div>
            </template>
          </UPopover>
        </div>
      </div>

      <!-- Row 3: Map Filter (Accordion) -->
      <UAccordion
        v-if="venues?.length"
        v-model="mapAccordionOpen"
        :items="[{ label: 'Filter by Map', slot: 'map' }]"
        class="map-accordion"
      >
        <template #leading>
          <UIcon
            name="i-lucide-map"
            class="w-4 h-4"
          />
        </template>
        <template #map>
          <div class="p-2">
            <ClientOnly>
              <VenueMap
                :key="mapKey"
                :venues="venuesWithCoords"
                :persist-key="MAP_BOUNDS_KEY"
                :show-controls="true"
                :narrowing="filters.mapArea"
                @area="onMapArea"
                @ready="onMapReady"
              />
            </ClientOnly>
            <div class="flex items-center justify-between mt-2">
              <p class="text-xs text-gray-600">
                {{ mapLine }}
              </p>
              <UButton
                v-if="mapNarrows"
                size="xs"
                color="neutral"
                variant="outline"
                @click="resetMap"
              >
                Reset Map
              </UButton>
            </div>
          </div>
        </template>
      </UAccordion>

      <!-- Row 4: Type + Genre -->
      <div class="flex gap-2 justify-end">
        <!-- Event Type Filter -->
        <div class="flex-1 min-w-0">
          <UPopover>
            <UButton
              color="neutral"
              :variant="!isDefaultEventTypes(selectedEventTypes) ? 'soft' : 'outline'"
              trailing-icon="i-lucide-chevron-down"
              class="w-full justify-between"
            >
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <UIcon
                  name="i-lucide-tag"
                  class="w-4 h-4 flex-shrink-0"
                />
                <span class="truncate">{{ eventTypeLabel }}</span>
              </div>
            </UButton>
            <template #content>
              <div class="p-3 w-64">
                <EventTypeFilter
                  :model-value="selectedEventTypes"
                  :facets="props.facets"
                  @update:model-value="selectedEventTypes = $event"
                />
              </div>
            </template>
          </UPopover>
        </div>

        <!-- Genre Filter -->
        <div
          v-if="genres?.length"
          class="flex-1 min-w-0"
        >
          <UPopover>
            <UButton
              color="neutral"
              :variant="selectedGenres.length > 0 ? 'soft' : 'outline'"
              trailing-icon="i-lucide-chevron-down"
              class="w-full justify-between"
            >
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <UIcon
                  name="i-lucide-music"
                  class="w-4 h-4 flex-shrink-0"
                />
                <span class="truncate">{{ genreLabel }}</span>
              </div>
            </UButton>
            <template #content>
              <div class="p-3 w-64">
                <GenreFilter
                  :model-value="selectedGenres"
                  :genres="props.genres"
                  :genre-labels="props.genreLabels"
                  :facets="props.facets"
                  @update:model-value="selectedGenres = $event"
                />
              </div>
            </template>
          </UPopover>
        </div>
      </div>

      <!-- Row 5: For You + Saved Events (only when logged in) -->
      <div
        v-if="loggedIn"
        class="flex gap-2 justify-end"
      >
        <!-- For You Filter -->
        <div
          v-if="hasFavorites"
          class="flex-1 min-w-0"
        >
          <UPopover>
            <UButton
              color="neutral"
              :variant="hasActiveForYouFilter ? 'soft' : 'outline'"
              trailing-icon="i-lucide-chevron-down"
              class="w-full justify-between"
            >
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <UIcon
                  name="i-lucide-sparkles"
                  class="w-4 h-4 flex-shrink-0"
                />
                <span class="truncate">{{ forYouSummary || 'For You' }}</span>
              </div>
            </UButton>
            <template #content>
              <div class="p-2 w-56">
                <ForYouFilter
                  :recommended="recommended"
                  :filter-by-artists="filterByFavoriteArtists"
                  :filter-by-venues="filterByFavoriteVenues"
                  :filter-by-genres="filterByFavoriteGenres"
                  :artist-count="favorites.artists.length"
                  :venue-count="favorites.venues.length"
                  :genre-count="favorites.genres.length"
                  @update:recommended="recommended = $event"
                  @update:filter-by-artists="filterByFavoriteArtists = $event"
                  @update:filter-by-venues="filterByFavoriteVenues = $event"
                  @update:filter-by-genres="filterByFavoriteGenres = $event"
                />
              </div>
            </template>
          </UPopover>
        </div>

        <!-- Saved Events Filter -->
        <div class="flex-1 min-w-0">
          <UPopover>
            <UButton
              color="neutral"
              :variant="myEvents ? 'soft' : 'outline'"
              trailing-icon="i-lucide-chevron-down"
              class="w-full justify-between"
            >
              <div class="flex items-center gap-2 flex-1 min-w-0">
                <UIcon
                  name="i-lucide-bookmark"
                  class="w-4 h-4 flex-shrink-0"
                />
                <span class="truncate">{{ myEvents ? savedEventsLabels[myEvents] || 'Saved' : 'Saved' }}</span>
              </div>
            </UButton>
            <template #content>
              <div class="p-2 w-48">
                <MyEventsFilter
                  :model-value="myEvents"
                  @update:model-value="myEvents = $event"
                />
              </div>
            </template>
          </UPopover>
        </div>
      </div>

      <!-- Reset All Button -->
      <div
        v-if="hasActiveFilters"
        class="flex justify-center"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          @click="resetFilters"
        >
          <UIcon
            name="i-lucide-x"
            class="w-4 h-4 mr-1"
          />
          Reset All Filters
        </UButton>
      </div>
    </div>
  </UCard>
</template>

<style scoped>
/* The map narrowing notice, as in the sidebar */
.map-narrowing {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  margin-bottom: 0.5rem;
  background: #eff6ff;
  border-radius: 0.375rem;
}
.map-narrowing-clear {
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #1d4ed8;
  background: none;
  border: none;
  border-radius: 0.25rem;
  cursor: pointer;
}
.map-narrowing-clear:hover {
  text-decoration: underline;
}
.map-narrowing-clear:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

/* Ensure grid layout works */
.filter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem;
}

@media (min-width: 640px) {
  .filter-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.75rem;
  }
}

/* Location row takes full width */
.location-row {
  display: block;
  width: 100%;
}


/* Force black text and borders on form controls for better contrast */
:deep(input),
:deep(button[role="combobox"]),
:deep([data-part="trigger"]) {
  color: #000000 !important;
  border-color: #9ca3af !important;
}

:deep(input::placeholder) {
  color: #6b7280 !important;
  opacity: 1 !important;
}

/* Make select trigger text black */
:deep(.filter-select button span) {
  color: #000000 !important;
}

/* Fix map accordion trigger height and border to match other controls */
.map-accordion {
  border: 1px solid #111827 !important;
  border-radius: 0.375rem;
}

.map-accordion :deep(button[data-state]) {
  padding: 0.5rem 0.75rem;
  min-height: 2.5rem;
  border-color: #111827 !important;
}

.map-accordion :deep(button[data-state] span) {
  font-size: 0.875rem;
  color: #111827;
}

/* Region header styling */
.region-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem;
  border: none;
  background: none;
  cursor: pointer;
  border-radius: 0.375rem;
  transition: background-color 0.15s;
  text-align: left;
}

.region-header button {
  text-align: left;
  justify-content: flex-start;
}

.region-header:hover {
  background: #f3f4f6;
}

/* City header styling (for hierarchical view) */
.city-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.375rem 0.5rem;
  cursor: pointer;
  border-radius: 0.25rem;
  transition: background-color 0.15s;
  text-align: left;
}

.city-header:hover {
  background: #f9fafb;
}

/* City checkbox label (legacy - for simple city list) */
.city-checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  cursor: pointer;
  border-radius: 0.25rem;
  transition: background-color 0.15s;
  text-align: left;
}

.city-checkbox-label:hover {
  background: #f9fafb;
}

/* Venue checkbox label */
.venue-checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  cursor: pointer;
  border-radius: 0.25rem;
  transition: background-color 0.15s;
  text-align: left;
}

.venue-checkbox-label:hover {
  background: #f9fafb;
}

.checkbox {
  width: 1rem;
  height: 1rem;
  cursor: pointer;
  flex-shrink: 0;
}
</style>
