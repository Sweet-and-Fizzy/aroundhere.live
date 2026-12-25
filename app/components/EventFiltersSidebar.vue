<script setup lang="ts">
import { nextTick, toRef, useId } from 'vue'
import type { DateRange } from 'reka-ui'
import {
  MAP_EMPTY_MESSAGES,
  WHEN_LABELS,
  alongWith,
  stillAlong,
  isDefaultEventTypes,
  withTownPicked,
  withTownRemoved,
  withVenuePicked,
  withVenueRemoved,
  type EventFilterState,
  type PlaceLookup,
} from '~/lib/eventFilters'
import { areaNameFor } from '~/lib/area'
import type { HeadlineNames } from '~/lib/headline'
import {
  areasWithTick,
  defaultAreaShown,
  forYouSummary,
  forYouSwitches,
  mapCountNote,
  mapLineIsStale,
  otherAreas,
  townAreas,
  whatSummary,
  whenSummary,
  whereSummary,
  type FavoriteKind,
  wrappedFocus,
  type SidebarSection,
} from '~/lib/sidebar'
import { narrowsList } from '~/lib/mapUse'
import { venueIdsInMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'

// Import filter sub-components
import FilterSection from '~/components/filters/FilterSection.vue'
import DateRangeFilter from '~/components/filters/DateRangeFilter.vue'
import EventTypeFilter from '~/components/filters/EventTypeFilter.vue'
import GenreFilter from '~/components/filters/GenreFilter.vue'
import SidebarForYou from '~/components/filters/SidebarForYou.vue'
import MyEventsFilter from '~/components/filters/MyEventsFilter.vue'
import LocationFilter from '~/components/filters/LocationFilter.vue'

type CalendarDateRange = DateRange | any

// The areas this visitor may see, as /api/regions gave them, and the area the
// list falls back to. Read only: nothing here changes the home area.
const { areas, areaSlug } = useArea()

// User session for favorites filter
const { loggedIn } = useUserSession()
const { favorites, loaded: favoritesLoaded } = useFavorites()
const { getEventTypeLabel } = useEventTypeLabels()
const { getGenreLabel } = useGenreLabels()

const props = defineProps<{
  venues?: { id: string; name: string; slug: string; city?: string | null; regionId?: string | null; latitude?: number | null; longitude?: number | null }[]
  genres?: string[]
  genreLabels?: Record<string, string>
  facets?: {
    venueCounts: Record<string, number>
    genreCounts: Record<string, number>
    typeCounts: Record<string, number>
    cityCounts: Record<string, number>
    cityRegions: Record<string, string>
    regionNames?: Record<string, string>
    musicCount: number
    nonMusicCount: number
  }
  resultCount?: number
  // In a phone sheet: only these sections, open, with no search or reset
  only?: SidebarSection[]
}>()

// The sidebar can be on the page twice (the desktop one, hidden on phones, and
// a phone sheet), so its ids are made unique
const uid = useId()

const shows = (section: SidebarSection) => !props.only || props.only.includes(section)
const bare = computed(() => props.only ? (props.only.length > 1 ? 'titled' : 'plain') : undefined)

const {
  filters,
  mapFilteredVenueIds,
  mapNarrows,
  brought,
  isRestoring,
  resetFilters: resetSharedFilters,
  onMapArea: setMapArea,
  clearMapFilter,
  clearMapNarrowing,
  setField,
  touchLocation,
  needsArea,
  mapEmpty,
} = useEventFilters()

// Writable view of one field of the shared filter state
function filterField<K extends keyof EventFilterState>(key: K) {
  return computed<EventFilterState[K]>({
    get: () => filters.value[key],
    set: value => setField(key, value),
  })
}

// Any number of sections can be open; each is remembered on the device.
// Restored after mount so hydration matches the server render.
const { isOpen: isSectionExpanded, toggle: toggleSidebarSection, restore: restoreSections } = useSidebarSections()

function toggleSection(section: string) {
  toggleSidebarSection(section as SidebarSection)
}

// Date range state - default to 'all' since we have pagination
const datePreset = filterField('datePreset')
const customDateRange = computed<CalendarDateRange | undefined>({
  get: () => filters.value.customDateRange ?? undefined,
  set: (value) => {
    setField('customDateRange', value?.start && value?.end ? value : null)
  },
})
const showCustomCalendar = ref(false)

const selectedVenueIds = filterField('selectedVenueIds')
const searchQuery = filterField('searchQuery')
const selectedGenres = filterField('selectedGenres')
const selectedEventTypes = filterField('selectedEventTypes')
const selectedRegions = filterField('selectedRegions')
const selectedCities = filterField('selectedCities')
const filterByFavoriteArtists = filterField('filterByFavoriteArtists')
const filterByFavoriteVenues = filterField('filterByFavoriteVenues')
const filterByFavoriteGenres = filterField('filterByFavoriteGenres')
const myEvents = filterField('myEvents')
const recommended = filterField('recommended')

// Use location filter composable for hierarchical filtering
const {
  venuesByRegion,
  venuesByCity,
  selectedVenueObjects,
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

// A lone area in the tree starts unfolded, once, so folding it by hand sticks
const unfoldedAlone = new Set<string>()
watch(venuesByRegion, (regions) => {
  const only = regions.length === 1 ? regions[0]?.region : undefined
  if (!only || unfoldedAlone.has(only)) return
  unfoldedAlone.add(only)
  expandedRegions.value.add(only)
}, { immediate: true })

// The map. "Show map" puts it above the tree; "Bigger" shows the same map in the
// full-size panel. One map either way, so its place, search and radius carry over.
const showMap = ref(false)
const showMapModal = ref(false)
// Rebuilt when the home area changes, without narrowing the list as it reopens
const { key: mapKey, quiet: mapQuiet, settled: onMapReady } = useMapRemount(() => showMap.value)
// Also rebuilt by "Show all", which forgets the saved map view
const mapResets = ref(0)
const biggerButton = ref<HTMLButtonElement | null>(null)
const closeMapButton = ref<HTMLButtonElement | null>(null)
const mapPanel = ref<HTMLElement | null>(null)

// Shared localStorage key for map bounds
const MAP_BOUNDS_KEY = 'mapBounds'

// Venues with coordinates for the map
const venuesWithCoords = computed(() =>
  props.venues?.filter(v => v.latitude && v.longitude) || []
)

// From this map, the phone panel's, a link or the saved filters
const mapNarrowed = mapNarrows
// While the map narrows the list it is the place: the area and town ticks do
// not apply until it is cleared. An empty part of the map says so instead.
const mapNotice = computed(() => mapEmpty.value
  ? MAP_EMPTY_MESSAGES[mapEmpty.value]
  : 'The map is deciding where. Clear it to use these.')

// Switching the map off stops it narrowing the list
function setShowMap(on: boolean) {
  showMap.value = on
  if (!on) {
    showMapModal.value = false
    mapShown.value = null
    clearMapNarrowing()
  }
}

// The narrowing is what the map showed when the person last moved it. A map
// that has since changed size, or that opened on a narrowing made elsewhere,
// can show other venues; the line under it then says what is listed.
const mapShown = ref<MapAreaFilter | null>(null)
const mapLineStale = computed(() => mapLineIsStale(
  filters.value.mapArea,
  mapFilteredVenueIds.value,
  mapShown.value ? venueIdsInMapArea(props.venues ?? [], mapShown.value) : null,
))
const narrowedTo = computed(() => (mapNarrowed.value ? mapFilteredVenueIds.value?.length ?? null : null))
const mapLine = computed(() => mapCountNote(narrowedTo.value, mapLineStale.value))
const biggerMapLine = computed(() => mapNarrowed.value && narrowedTo.value !== null
  ? mapCountNote(narrowedTo.value, true).split('.')[0]
  : `${venuesWithCoords.value.length} venues`)

function openMapModal() {
  showMapModal.value = true
  nextTick(() => closeMapButton.value?.focus())
}

function closeMapModal() {
  if (!showMapModal.value) return
  showMapModal.value = false
  nextTick(() => biggerButton.value?.focus())
}

// The bigger panel holds the focus while it is open
function panelControls(): HTMLElement[] {
  const found = mapPanel.value?.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
  ) ?? []
  return [...found].filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0)
}

function onPanelKeydown(event: KeyboardEvent) {
  if (!showMapModal.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeMapModal()
    return
  }
  if (event.key !== 'Tab') return
  const controls = panelControls()
  const to = wrappedFocus(controls.length, controls.indexOf(document.activeElement as HTMLElement), event.shiftKey)
  if (to === null) return
  event.preventDefault()
  controls[to]?.focus()
}

// Focus that ends up outside the panel (its control was removed, or a click
// behind it) comes back in
function onPanelFocusIn(event: Event) {
  if (!showMapModal.value || !mapPanel.value) return
  if (event.target instanceof HTMLElement && !mapPanel.value.contains(event.target)) closeMapButton.value?.focus()
}

// Listened for on the page, so Esc and Tab work wherever the focus has got to
watch(showMapModal, (open) => {
  if (!import.meta.client) return
  if (open) {
    document.addEventListener('keydown', onPanelKeydown)
    document.addEventListener('focusin', onPanelFocusIn)
  } else {
    document.removeEventListener('keydown', onPanelKeydown)
    document.removeEventListener('focusin', onPanelFocusIn)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onPanelKeydown)
  document.removeEventListener('focusin', onPanelFocusIn)
})

// The map says what it counts after every move and whether the move was the
// person's; nothing else narrows the list
function onMapArea(area: MapAreaFilter, byPerson: boolean) {
  mapShown.value = area
  if (!narrowsList(byPerson, mapQuiet.value)) return
  setMapArea(area, props.venues ?? [], true)
}

// "Show all" in the full-size map: forget the map view and reopen on every venue.
// The button goes with the narrowing, so the focus moves to one that stays.
function resetMap() {
  clearMapFilter()
  mapResets.value++
  nextTick(() => closeMapButton.value?.focus())
}

// Filter genres to only show those with events (count > 0) and that would actually narrow results
// Sort alphabetically
const availableGenres = computed(() => {
  const genreCounts = props.facets?.genreCounts ?? {}
  const totalResults = props.resultCount ?? 0
  return (props.genres ?? [])
    .filter((g) => {
      const count = genreCounts[g] ?? 0
      // Must have events AND selecting it would actually narrow results
      // (count < totalResults means it would filter some out)
      // Also show if already selected (so user can deselect)
      return count > 0 && (count < totalResults || selectedGenres.value.includes(g))
    })
    .sort((a, b) => {
      // Sort alphabetically
      return a.localeCompare(b)
    })
})

// Check if any filters are active
const hasActiveFilters = computed(() => {
  return (
    searchQuery.value !== '' ||
    selectedVenueIds.value.length > 0 ||
    selectedGenres.value.length > 0 ||
    !isDefaultEventTypes(selectedEventTypes.value) ||
    datePreset.value !== 'all' ||
    mapNarrowed.value ||
    selectedRegions.value.length > 0 ||
    selectedCities.value.length > 0 ||
    filterByFavoriteArtists.value ||
    filterByFavoriteVenues.value ||
    filterByFavoriteGenres.value ||
    recommended.value ||
    myEvents.value !== null
  )
})

// Count active filters for display
const activeFilterCount = computed(() => {
  let count = 0
  if (searchQuery.value !== '') count++
  if (selectedVenueIds.value.length > 0) count++
  if (selectedGenres.value.length > 0) count++
  if (!isDefaultEventTypes(selectedEventTypes.value)) count++
  if (datePreset.value !== 'all') count++
  if (mapNarrowed.value) count++
  if (selectedRegions.value.length > 0) count++
  if (selectedCities.value.length > 0) count++
  if (filterByFavoriteArtists.value || filterByFavoriteVenues.value || filterByFavoriteGenres.value || recommended.value) count++
  if (myEvents.value !== null) count++
  return count
})

// Reset all filters to defaults; the location goes back to the automatic default
function resetFilters() {
  resetSharedFilters()
  showMapModal.value = false
  showMap.value = false
}

// Check if any music-related type is selected (for showing genre filter)
const hasMusicTypeSelected = computed(() => {
  // No selection means all events, which includes music
  if (isDefaultEventTypes(selectedEventTypes.value)) return true
  const musicTypes = ['ALL_MUSIC', 'MUSIC', 'DJ', 'OPEN_MIC', 'KARAOKE']
  return selectedEventTypes.value.some(t => musicTypes.includes(t))
})

// Genres show inside What under the conditions the Genre section had
const showGenres = computed(() => availableGenres.value.length > 0 && hasMusicTypeSelected.value)

// The answer each section header shows
const summaryNames: HeadlineNames = {
  // Never a raw slug, which could name a hidden area
  region: slug => areaNameFor(slug, props.facets?.regionNames ?? {}, areas.value) ?? undefined,
  venue: id => props.venues?.find(v => v.id === id)?.name,
  eventType: type => getEventTypeLabel(type) ?? undefined,
  genre: slug => props.genreLabels?.[slug] ?? getGenreLabel(slug),
}
const whenAnswer = computed(() => whenSummary(filters.value))
// While the filters name no place the list shows a default area that is not
// saved in them. Where names it and ticks it, without writing it to the filters.
const shownArea = computed(() => defaultAreaShown(needsArea(), areaSlug.value))
const whereAnswer = computed(() => whereSummary(filters.value, summaryNames, mapNarrowed.value, shownArea.value))

function isAreaTicked(region: string): boolean {
  return isRegionFullySelected(region) || region === shownArea.value
}
const whatAnswer = computed(() => whatSummary(filters.value, summaryNames))
const forYouAnswer = computed(() => forYouSummary(filters.value))

// For you
const onlyFromMine = computed(() => forYouSwitches(filters.value, {
  artists: favorites.value.artists.length,
  venues: favorites.value.venues.length,
  genres: favorites.value.genres.length,
}, favoritesLoaded.value))

function setOnlyFromMine(kind: FavoriteKind, on: boolean) {
  if (kind === 'artists') filterByFavoriteArtists.value = on
  else if (kind === 'venues') filterByFavoriteVenues.value = on
  else filterByFavoriteGenres.value = on
}

// "Other areas": every area the tree is not showing
const showOtherAreas = ref(false)
const otherAreaOptions = computed(() =>
  otherAreas(areas.value, venuesByRegion.value.map(r => r.region), selectedRegions.value)
)

// An area outside the tree has no towns or venues ticked, so only the areas change.
// Only when the filters name no place can a default area be showing to bring along.
function toggleOtherArea(slug: string) {
  brought.value = { ...brought.value, regions: brought.value.regions.filter(r => r !== slug) }
  setField('selectedRegions', areasWithTick(selectedRegions.value, slug, shownArea.value, areas.value.map(a => a.slug)))
}

function toggleCity(city: string) {
  if (expandedCities.value.has(city)) {
    expandedCities.value.delete(city)
  } else {
    expandedCities.value.add(city)
  }
}

// Region-level functions
function toggleRegion(region: string) {
  if (expandedRegions.value.has(region)) {
    expandedRegions.value.delete(region)
  } else {
    expandedRegions.value.add(region)
  }
}

// Which area a town is in. The counts know only the towns the filters leave
// showing; the venue list fills in the rest, so a place found by searching
// brings its area along.
const cityAreas = computed(() => ({
  ...townAreas(props.venues ?? [], areas.value),
  ...(props.facets?.cityRegions ?? {}),
}))

// What the search brought along with a pick: an area for a town outside the
// chosen areas, a town for a venue outside the chosen towns. Taking the pick
// back takes these too, unless the person has since ticked them or something
// else chosen needs them. Kept with the filters for this visit only, and only
// while what came along is still chosen: once it is removed it is forgotten,
// so choosing it again later is the person's own choice.
watch(() => [filters.value.selectedRegions, filters.value.selectedCities], () => {
  brought.value = stillAlong(brought.value, filters.value)
})
const places = computed<PlaceLookup>(() => ({
  cityRegions: cityAreas.value,
  venueCity: id => props.venues?.find(v => v.id === id)?.city,
}))

function pick(next: EventFilterState, pickedTown?: string) {
  brought.value = stillAlong(alongWith(filters.value, next, brought.value, pickedTown), next)
  touchLocation()
  filters.value = next
}

function remove(next: EventFilterState) {
  brought.value = stillAlong(brought.value, next)
  touchLocation()
  filters.value = next
}

// A tick the person makes themselves is theirs from then on
function tickArea(region: string) {
  brought.value = { ...brought.value, regions: brought.value.regions.filter(r => r !== region) }
  toggleRegionSelection(region)
}

function tickTown(city: string) {
  if (selectedCities.value.includes(city)) return removeTown(city)
  brought.value = { ...brought.value, cities: brought.value.cities.filter(c => c !== city) }
  toggleCitySelection(city)
}

// Picking a venue keeps the selected area, the same as the phone panel
function pickVenue(venueId: string) {
  const city = props.venues?.find(v => v.id === venueId)?.city
  pick(withVenuePicked(filters.value, { id: venueId, city }, cityAreas.value))
}

// Picking a town from the search keeps the selected area too
function pickTown(city: string) {
  pick(withTownPicked(filters.value, city, cityAreas.value), city)
}

function removeVenue(venueId: string) {
  remove(withVenueRemoved(filters.value, venueId, places.value, brought.value))
}

function removeTown(city: string) {
  remove(withTownRemoved(filters.value, city, places.value, brought.value))
}

// Toggle venue selection
function toggleVenue(venueId: string) {
  if (selectedVenueIds.value.includes(venueId)) {
    removeVenue(venueId)
  } else {
    pickVenue(venueId)
  }
}

// Watch for custom range selection
watch(customDateRange, (newRange) => {
  if (isRestoring()) return
  if (newRange?.start && newRange?.end) {
    datePreset.value = 'custom'
    showCustomCalendar.value = false
  }
}, { deep: true })

// Which sections were open is browser-only state, so restore it after hydration
onMounted(() => {
  restoreSections()
})
</script>

<template>
  <div class="sidebar-filters">
    <!-- Search - sticky at top -->
    <div
      v-if="!only"
      class="search-section"
    >
      <UInput
        v-model="searchQuery"
        placeholder="Search events, artists..."
        aria-label="Search events, artists and venues"
        size="sm"
        class="w-full"
        icon="i-heroicons-magnifying-glass"
      />
    </div>

    <!-- When -->
    <FilterSection
      v-if="shows('when')"
      title="When"
      section-key="when"
      :bare="bare"
      :is-expanded="isSectionExpanded('when')"
      :summary="whenAnswer.text"
      :summary-muted="!whenAnswer.set"
      @toggle="toggleSection"
    >
      <DateRangeFilter
        :model-value="datePreset"
        :custom-range="customDateRange"
        :labels="WHEN_LABELS"
        @update:model-value="val => { datePreset = val }"
        @update:custom-range="val => { customDateRange = val }"
      />
    </FilterSection>

    <!-- Where: search, the map switch, then area → town → venue -->
    <FilterSection
      v-if="shows('where')"
      title="Where"
      section-key="where"
      :bare="bare"
      :is-expanded="isSectionExpanded('where')"
      :summary="whereAnswer.text"
      :summary-muted="!whereAnswer.set"
      @toggle="toggleSection"
    >
      <LocationFilter
        :venues-by-region="venuesByRegion"
        :venues-by-city="venuesByCity"
        :all-venues="props.venues"
        :selected-regions="selectedRegions"
        :selected-cities="selectedCities"
        :selected-venue-ids="selectedVenueIds"
        :selected-venue-objects="selectedVenueObjects"
        :expanded-regions="expandedRegions"
        :expanded-cities="expandedCities"
        :is-region-fully-selected="isAreaTicked"
        :is-region-partially-selected="isRegionPartiallySelected"
        :is-city-fully-selected="isCityFullySelected"
        :is-city-partially-selected="isCityPartiallySelected"
        :facets="facets"
        :show-venues="true"
        :show-search="true"
        :show-areas="true"
        :search-towns="true"
        :venue-links="true"
        :town-chips="true"
        :places-inactive="mapNarrowed"
        @toggle-region="toggleRegion"
        @toggle-region-selection="tickArea"
        @toggle-city="toggleCity"
        @toggle-city-selection="tickTown"
        @toggle-venue="toggleVenue"
        @select-venue="pickVenue"
        @select-city="pickTown"
        @remove-venue="removeVenue"
        @remove-city="removeTown"
      >
        <template #before-tree>
          <!-- Shown for any map narrowing, this map's or one made elsewhere (the
               phone panel's, or before the page was left and come back to) -->
          <div
            v-if="mapNarrowed"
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
          <div
            v-if="venuesWithCoords.length"
            class="map-switch"
          >
            <USwitch
              :model-value="showMap"
              size="sm"
              label="Show map"
              @update:model-value="setShowMap"
            />
          </div>

          <!-- One map: in place above the tree, or moved into the full-size panel -->
          <Teleport
            v-if="showMap && venuesWithCoords.length"
            to="#teleports"
            :disabled="!showMapModal"
          >
            <div
              :class="showMapModal ? 'map-modal-overlay' : 'inline-map'"
              @click.self="closeMapModal"
            >
              <div
                ref="mapPanel"
                :class="showMapModal ? 'map-modal' : 'inline-map-panel'"
                :role="showMapModal ? 'dialog' : undefined"
                :aria-modal="showMapModal ? 'true' : undefined"
                :aria-labelledby="showMapModal ? `${uid}-map-title` : undefined"
              >
                <div
                  v-if="showMapModal"
                  class="map-modal-header"
                >
                  <h3
                    :id="`${uid}-map-title`"
                    class="text-lg font-semibold"
                  >
                    Filter by Map
                  </h3>
                  <button
                    ref="closeMapButton"
                    type="button"
                    class="map-modal-close"
                    aria-label="Close map"
                    @click="closeMapModal"
                  >
                    <UIcon
                      name="i-heroicons-x-mark"
                      class="w-5 h-5"
                      aria-hidden="true"
                    />
                  </button>
                </div>
                <div :class="showMapModal ? 'map-modal-body' : 'inline-map-body'">
                  <ClientOnly>
                    <VenueMap
                      :key="`${mapKey}-${mapResets}`"
                      :venues="venuesWithCoords"
                      :persist-key="MAP_BOUNDS_KEY"
                      :show-controls="true"
                      :scroll-wheel-zoom="showMapModal"
                      :marker-tab-stops="showMapModal"
                      :narrowing="filters.mapArea"
                      class="h-full"
                      @area="onMapArea"
                      @ready="onMapReady"
                    />
                  </ClientOnly>
                </div>
                <div
                  v-if="showMapModal"
                  class="map-modal-footer"
                >
                  <div class="map-footer-info">
                    <span class="text-sm font-medium text-gray-900">
                      {{ biggerMapLine }}
                    </span>
                    <span class="text-xs text-gray-500">
                      Filters update as you pan/zoom
                    </span>
                  </div>
                  <div class="flex gap-2">
                    <UButton
                      v-if="mapNarrowed"
                      variant="ghost"
                      size="sm"
                      @click="resetMap"
                    >
                      Show All
                    </UButton>
                    <UButton
                      color="primary"
                      size="sm"
                      @click="closeMapModal"
                    >
                      Done
                    </UButton>
                  </div>
                </div>
                <div
                  v-else
                  class="inline-map-footer"
                >
                  <span
                    class="text-xs text-gray-600"
                    aria-live="polite"
                  >
                    {{ mapLine }}
                  </span>
                  <!-- The bigger map opens outside a phone sheet, where the sheet
                       would block it, so the sheet's map stays the one size -->
                  <button
                    v-if="!only"
                    ref="biggerButton"
                    type="button"
                    class="bigger-btn"
                    aria-label="Bigger map"
                    @click="openMapModal"
                  >
                    <UIcon
                      name="i-heroicons-arrows-pointing-out"
                      class="w-3.5 h-3.5"
                      aria-hidden="true"
                    />
                    Bigger
                  </button>
                </div>
              </div>
            </div>
          </Teleport>
        </template>

        <template #after-tree>
          <p
            v-if="!venuesByRegion.length"
            class="text-xs text-gray-500"
          >
            No events at any venue with these filters.
          </p>
          <div
            v-if="otherAreaOptions.length"
            class="other-areas"
          >
            <button
              type="button"
              class="other-areas-btn"
              :aria-expanded="showOtherAreas"
              :aria-controls="`${uid}-other-areas`"
              @click="showOtherAreas = !showOtherAreas"
            >
              Other areas…
            </button>
            <div
              v-show="showOtherAreas"
              :id="`${uid}-other-areas`"
              class="other-areas-list"
            >
              <label
                v-for="area in otherAreaOptions"
                :key="area.slug"
                class="flex items-center gap-2 cursor-pointer py-1"
              >
                <input
                  type="checkbox"
                  :checked="area.selected"
                  :disabled="mapNarrowed"
                  class="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                  @change="toggleOtherArea(area.slug)"
                >
                <span
                  class="text-sm flex-1"
                  :class="{ 'text-gray-600': mapNarrowed }"
                >{{ area.label }}</span>
              </label>
            </div>
          </div>
        </template>
      </LocationFilter>
    </FilterSection>

    <!-- What: event types, with genres inside -->
    <FilterSection
      v-if="shows('what')"
      title="What"
      section-key="what"
      :bare="bare"
      :is-expanded="isSectionExpanded('what')"
      :summary="whatAnswer.text"
      :summary-muted="!whatAnswer.set"
      @toggle="toggleSection"
    >
      <EventTypeFilter
        :model-value="selectedEventTypes"
        :facets="facets"
        @update:model-value="val => { selectedEventTypes = val }"
      />
      <div
        v-if="showGenres"
        class="genres-in-what"
        role="group"
        :aria-labelledby="`${uid}-genres`"
      >
        <div
          :id="`${uid}-genres`"
          class="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2"
        >
          Genres
        </div>
        <GenreFilter
          :model-value="selectedGenres"
          :genres="genres"
          :genre-labels="genreLabels"
          :facets="facets"
          @update:model-value="val => { selectedGenres = val }"
        />
      </div>
    </FilterSection>

    <!-- For you - signed in only -->
    <FilterSection
      v-if="loggedIn && shows('forYou')"
      title="For you"
      section-key="forYou"
      :bare="bare"
      :is-expanded="isSectionExpanded('forYou')"
      :summary="forYouAnswer.text"
      :summary-muted="!forYouAnswer.set"
      @toggle="toggleSection"
    >
      <SidebarForYou
        :recommended="recommended"
        :switches="onlyFromMine"
        @update:recommended="val => { recommended = val }"
        @toggle="setOnlyFromMine"
      />
    </FilterSection>

    <!-- Saved Events - events user marked as interested/going -->
    <FilterSection
      v-if="loggedIn && shows('myEvents')"
      title="Saved Events"
      section-key="myEvents"
      :bare="bare"
      :is-expanded="isSectionExpanded('myEvents')"
      :badge="myEvents ? (myEvents === 'all' ? 'All Saved' : myEvents === 'interested' ? 'Interested' : 'Going') : undefined"
      @toggle="toggleSection"
    >
      <MyEventsFilter
        :model-value="myEvents"
        @update:model-value="val => { myEvents = val }"
      />
    </FilterSection>

    <!-- Reset Button -->
    <div
      v-if="hasActiveFilters && !only"
      class="reset-section"
    >
      <button
        class="reset-all-btn"
        @click="resetFilters"
      >
        <UIcon
          name="i-heroicons-x-mark"
          class="w-4 h-4"
          aria-hidden="true"
        />
        Reset All Filters
        <span class="count-badge">{{ activeFilterCount }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.sidebar-filters {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.search-section {
  position: sticky;
  top: 0;
  background: white;
  padding-bottom: 0.5rem;
  margin: -1rem -1rem 0.5rem -1rem;
  padding: 1rem 1rem 0.75rem 1rem;
  border-bottom: 1px solid #e5e7eb;
  z-index: 10;
}

.filter-section {
  border-bottom: 1px solid #e5e7eb;
  padding-bottom: 0.5rem;
}

.filter-section:last-child {
  border-bottom: none;
}


.section-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.section-header:hover {
  color: #2563eb;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #374151;
}

.section-header:hover .section-title {
  color: #2563eb;
}

.section-meta {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  flex: 1;
  justify-content: flex-end;
}

.section-summary {
  font-size: 0.75rem;
  font-weight: 500;
  color: #2563eb;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 120px;
}

.section-summary.muted {
  color: #9ca3af;
  font-weight: 400;
}

.count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: white;
  background-color: #2563eb;
  border-radius: 9999px;
}

.section-content {
  padding: 0.25rem 0 0.5rem;
}

.radio-option,
.checkbox-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  font-size: 0.8125rem;
  color: #374151;
  border-radius: 0.25rem;
  transition: background-color 0.15s;
  text-align: left;
  background: none;
  border: none;
  cursor: pointer;
}

.radio-option:hover,
.checkbox-option:hover {
  background-color: #f3f4f6;
}

.radio-option.active,
.checkbox-option.active {
  background-color: #eff6ff;
  color: #1d4ed8;
}

.radio-dot {
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 9999px;
  border: 2px solid #d1d5db;
  flex-shrink: 0;
}

.radio-dot.checked {
  border-color: #2563eb;
  background-color: #2563eb;
  box-shadow: inset 0 0 0 2px white;
}

.checkbox {
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 0.1875rem;
  border: 2px solid #d1d5db;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.checkbox.small {
  width: 0.75rem;
  height: 0.75rem;
}

.checkbox.checked {
  border-color: #2563eb;
  background-color: #2563eb;
}

.checkbox.checked::after {
  content: '';
  width: 0.375rem;
  height: 0.25rem;
  border-left: 1.5px solid white;
  border-bottom: 1.5px solid white;
  transform: rotate(-45deg);
  margin-top: -1px;
}

.checkbox.small.checked::after {
  width: 0.3rem;
  height: 0.2rem;
}

.checkbox-option.small {
  font-size: 0.75rem;
  padding: 0.25rem 0.5rem;
}

.sub-options {
  padding-left: 1rem;
  margin-left: 0.375rem;
  border-left: 2px solid #e5e7eb;
}

.calendar-wrapper {
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: #f9fafb;
  border-radius: 0.375rem;
}

.option-label {
  flex: 1;
  text-align: left;
}

.option-count {
  font-size: 0.6875rem;
  color: #9ca3af;
  margin-left: auto;
}



.checkbox-option.active .option-count {
  color: #60a5fa;
}

.show-more-btn {
  width: 100%;
  padding: 0.375rem 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #2563eb;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.show-more-btn:hover {
  color: #1d4ed8;
  text-decoration: underline;
}




.reset-section {
  padding-top: 0.75rem;
  margin-top: 0.25rem;
  border-top: 1px solid #e5e7eb;
}

.reset-all-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  color: #6b7280;
  background: #f3f4f6;
  border: 1px solid #e5e7eb;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s;
}

.reset-all-btn:hover {
  background: #e5e7eb;
  color: #374151;
}

.reset-all-btn .count-badge {
  background-color: #6b7280;
}




/* Map Modal */
.map-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 1rem;
}

.map-modal {
  background: white;
  border-radius: 0.75rem;
  width: 100%;
  max-width: 800px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
}

.map-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e5e7eb;
}

.map-modal-close {
  padding: 0.25rem;
  color: #6b7280;
  border-radius: 0.375rem;
  transition: all 0.15s;
}

.map-modal-close:hover {
  background: #f3f4f6;
  color: #374151;
}

.map-modal-body {
  flex: 1;
  min-height: 400px;
  height: 50vh;
  max-height: 60vh;
}

.map-modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1.25rem;
  border-top: 1px solid #e5e7eb;
  background: #f9fafb;
  border-radius: 0 0 0.75rem 0.75rem;
}

.map-footer-info {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

/* Filter list transitions - use :deep for Vue transitions */
:deep(.filter-list-enter-active),
:deep(.filter-list-leave-active) {
  transition: all 0.2s ease;
}

:deep(.filter-list-enter-from) {
  opacity: 0;
  transform: translateX(-10px);
}

:deep(.filter-list-leave-to) {
  opacity: 0;
  transform: translateX(10px);
}

:deep(.filter-list-move) {
  transition: transform 0.2s ease;
}

/* Smooth count updates */
.option-count {
  transition: all 0.2s ease;
}

/* Checkbox animation */
.checkbox {
  transition: all 0.15s ease;
}

.checkbox.checked {
  transform: scale(1.05);
}

/* Section expand/collapse */
.section-content {
  animation: slideDown 0.2s ease;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-5px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Active state pulse */
.checkbox-option.active,
.radio-option.active {
  transition: background-color 0.15s ease;
}

/* Map modal animation */
.map-modal-overlay {
  animation: fadeIn 0.2s ease;
}

.map-modal {
  animation: scaleIn 0.2s ease;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes scaleIn {
  from {
    opacity: 0;
    transform: scale(0.95);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

/* Venue search/autocomplete */
.venue-search-wrapper {
  position: relative;
  margin-bottom: 0.5rem;
}

.venue-search-input-container {
  position: relative;
  display: flex;
  align-items: center;
}

.venue-search-icon {
  position: absolute;
  left: 0.5rem;
  width: 1rem;
  height: 1rem;
  color: #9ca3af;
  pointer-events: none;
}

.venue-search-input {
  width: 100%;
  padding: 0.375rem 0.5rem 0.375rem 1.75rem;
  font-size: 0.8125rem;
  border: 1px solid #e5e7eb;
  border-radius: 0.375rem;
  background: white;
  outline: none;
  transition: all 0.15s;
}

.venue-search-input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.1);
}

.venue-search-input::placeholder {
  color: #9ca3af;
}

.venue-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 0.25rem;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 0.375rem;
  box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
  z-index: 20;
  max-height: 200px;
  overflow-y: auto;
}

.venue-dropdown-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem 0.75rem;
  font-size: 0.8125rem;
  color: #374151;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.venue-dropdown-item:hover {
  background: #f3f4f6;
}

.venue-dropdown-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.venue-dropdown-empty {
  padding: 0.5rem 0.75rem;
  font-size: 0.8125rem;
  color: #9ca3af;
  text-align: center;
}

/* Venue chips */
.venue-chips {
  margin-bottom: 0.5rem;
}

.venue-chips-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.venue-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.375rem 0.25rem 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #1d4ed8;
  background: #eff6ff;
  border-radius: 9999px;
  border: 1px solid #bfdbfe;
}

.venue-chip-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.125rem;
  color: #60a5fa;
  background: none;
  border: none;
  border-radius: 9999px;
  cursor: pointer;
  transition: all 0.15s;
}

.venue-chip-remove:hover {
  color: #1d4ed8;
  background: #dbeafe;
}

/* Browse all venues button */
.browse-venues-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #6b7280;
  background: none;
  border: 1px dashed #d1d5db;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s;
}

.browse-venues-btn:hover {
  color: #2563eb;
  border-color: #2563eb;
  background: #f8fafc;
}

.venue-browse-list {
  margin-top: 0.5rem;
  max-height: 200px;
  overflow-y: auto;
  border: 1px solid #e5e7eb;
  border-radius: 0.375rem;
  padding: 0.25rem;
}

/* Region grouping */
.region-group {
  margin-bottom: 0.75rem;
}

.region-group:last-child {
  margin-bottom: 0;
}

.region-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.6875rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #6b7280;
  padding: 0.25rem 0.5rem;
  margin-bottom: 0.25rem;
  background: none;
  border: none;
  cursor: pointer;
  transition: color 0.15s;
}

.region-header:hover {
  color: #374151;
}

/* Hierarchical Location (Region → City → Venues) */
.location-hierarchy {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

/* Region grouping */
.region-group {
  border: 1px solid #d1d5db;
  border-radius: 0.5rem;
  overflow: hidden;
  background: #ffffff;
}

.region-header-row {
  display: flex;
  align-items: stretch;
  background: #f3f4f6;
  border-bottom: 1px solid #d1d5db;
  transition: background 0.15s;
}

.region-header-row:hover {
  background: #e5e7eb;
}

.region-header {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 0.625rem;
  padding: 0.625rem 0.875rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #374151;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.region-name {
  flex: 1;
  text-transform: capitalize;
}

.region-checkbox-btn {
  display: flex;
  align-items: center;
  padding: 0 0.625rem;
  background: none;
  border: none;
  cursor: pointer;
}

.region-checkbox-btn .checkbox.partial {
  background: #93c5fd;
  border-color: #3b82f6;
}

.region-checkbox-btn .checkbox.partial::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 8px;
  height: 2px;
  background: #1e40af;
}

.region-cities {
  padding: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

/* City grouping (nested within regions or standalone) */
.city-group {
  border: 1px solid #e5e7eb;
  border-radius: 0.375rem;
  overflow: hidden;
}

.city-header-row {
  display: flex;
  align-items: stretch;
  background: #f9fafb;
  border-bottom: 1px solid #e5e7eb;
  transition: background 0.15s;
}

.city-header-row:hover {
  background: #f3f4f6;
}

.city-header {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #374151;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.city-name {
  flex: 1;
}

.city-checkbox-btn {
  display: flex;
  align-items: center;
  padding: 0 0.5rem;
  background: none;
  border: none;
  cursor: pointer;
}

.city-checkbox-btn .checkbox.partial {
  background: #93c5fd;
  border-color: #3b82f6;
}

.city-checkbox-btn .checkbox.partial::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 8px;
  height: 2px;
  background: #1e40af;
}

.venue-list {
  display: flex;
  flex-direction: column;
}

.venue-option {
  padding-left: 2rem;
  border-top: 1px solid #f3f4f6;
}

/* The map switch and the map in place above the tree */
.map-switch {
  padding: 0.125rem 0;
}

.map-narrowing {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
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

.inline-map {
  /* Keeps the map's own layers beneath the sticky search box */
  position: relative;
  z-index: 0;
}

.inline-map-panel {
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
}

.inline-map :deep(.venue-map-container) {
  margin-bottom: 0;
  border: none;
}

.inline-map :deep(.venue-map) {
  height: 220px;
  border-radius: 0;
}

.inline-map :deep(.map-controls) {
  flex-wrap: wrap;
  border-radius: 0.5rem 0.5rem 0 0;
}

.inline-map :deep(.search-container) {
  flex: 1 1 100%;
}

.inline-map :deep(.radius-wrapper) {
  flex: 1;
  min-width: 0;
}

.inline-map :deep(.radius-select) {
  flex: 1;
  min-width: 0;
}

.inline-map-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  border-top: 1px solid #e5e7eb;
  background: #f9fafb;
  border-radius: 0 0 0.5rem 0.5rem;
}

.bigger-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
  padding: 0.25rem 0.5rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #374151;
  background: white;
  border: 1px solid #d1d5db;
  border-radius: 0.375rem;
  cursor: pointer;
}

.bigger-btn:hover {
  background: #f3f4f6;
}

.other-areas-btn {
  padding: 0.25rem 0;
  font-size: 0.8125rem;
  font-weight: 500;
  color: #2563eb;
  background: none;
  border: none;
  cursor: pointer;
}

.other-areas-btn:hover {
  text-decoration: underline;
}

.other-areas-list {
  padding: 0.25rem 0.5rem;
}

.genres-in-what {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e5e7eb;
}

.bigger-btn:focus-visible,
.map-narrowing-clear:focus-visible,
.other-areas-btn:focus-visible,
.map-modal-close:focus-visible,
.reset-all-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}
</style>
