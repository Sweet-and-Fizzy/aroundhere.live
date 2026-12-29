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
import { areaMapView, areaNameFor, onlyAreaShown } from '~/lib/area'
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

// One section is open at a time
const { isOpen: isSectionExpanded, toggle: toggleSidebarSection } = useSidebarSections()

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
// The one area being listed, when it is only that. The map opens there until it
// has been moved, and on every venue otherwise or once "Show all" is pressed.
const onlyArea = computed(() => onlyAreaShown(filters.value, defaultAreaShown(needsArea(), areaSlug.value)))
const showEvery = ref(false)
const areaView = computed(() =>
  showEvery.value ? null : areaMapView(areas.value.find(a => a.slug === onlyArea.value)))
watch(onlyArea, () => {
  showEvery.value = false
}, { flush: 'sync' })
// Already open when a new visitor's area was found: open it again there, unless
// they have moved it, now or on an earlier visit. Opening saved the view, so that
// is forgotten.
let mapMoved = false
watch(() => areas.value.find(a => a.slug === areaSlug.value)?.id, () => {
  if (!showMap.value || mapNarrows.value || mapMoved) return
  try {
    localStorage.removeItem(MAP_BOUNDS_KEY)
  } catch {
    // Storage can be unavailable
  }
  mapResets.value++
})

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
  if (on) {
    try {
      mapMoved = !!localStorage.getItem(MAP_BOUNDS_KEY)
    } catch {
      mapMoved = false
    }
  }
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

// Listing what the map shows without having to nudge it. The button goes once
// pressed, so the focus moves to the one that undoes it.
const venueMap = ref<{ listShown: () => void } | null>(null)
const clearMapButton = ref<HTMLButtonElement | null>(null)
async function listShown() {
  venueMap.value?.listShown()
  await nextTick()
  clearMapButton.value?.focus()
}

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
  if (byPerson) mapMoved = true
  if (!narrowsList(byPerson, mapQuiet.value)) return
  setMapArea(area, props.venues ?? [], true)
}

// "Show all" in the full-size map: forget the map view and reopen on every venue.
// The button goes with the narrowing, so the focus moves to one that stays.
function resetMap() {
  clearMapFilter()
  showEvery.value = true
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
    recommended.value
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
  // An area of one town shows no tick for the town, so its own tick takes a chosen town off
  const group = venuesByRegion.value.find(r => r.region === region)
  const town = group?.oneTown ? group.cities[0]?.city : undefined
  if (town && selectedCities.value.includes(town) && !selectedRegions.value.includes(region)) return removeTown(town)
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
</script>

<template>
  <div class="sidebar-filters">
    <!-- Search - sticky at top -->
    <div
      v-if="!only"
      class="search-section"
      data-filters-search
    >
      <UInput
        v-model="searchQuery"
        placeholder="Search events, artists, venues"
        aria-label="Search events, artists and venues"
        size="lg"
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
            <span class="text-sm text-ink">{{ mapNotice }}</span>
            <button
              ref="clearMapButton"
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
              size="md"
              label="Show map"
              @update:model-value="setShowMap"
            />
            <button
              v-if="showMap && !mapNarrowed"
              type="button"
              class="look-link mt-2 block text-sm"
              @click="listShown"
            >
              List only what's on the map
            </button>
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
                    Filter by map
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
                      ref="venueMap"
                      :key="`${mapKey}-${mapResets}`"
                      :venues="venuesWithCoords"
                      :persist-key="MAP_BOUNDS_KEY"
                      :open-on="areaView"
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
                    <span class="text-sm font-medium text-ink">
                      {{ biggerMapLine }}
                    </span>
                    <span class="text-sm text-mute">
                      The list follows the map as you move it
                    </span>
                  </div>
                  <div class="flex gap-2">
                    <UButton
                      v-if="mapNarrowed"
                      variant="ghost"
                      size="sm"
                      @click="resetMap"
                    >
                      Show all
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
                    class="text-sm text-mute"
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
            class="text-sm text-mute"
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
                class="look-check"
              >
                <input
                  type="checkbox"
                  :checked="area.selected"
                  :disabled="mapNarrowed"
                  @change="toggleOtherArea(area.slug)"
                >
                <span :class="{ 'text-mute': mapNarrowed }">{{ area.label }}</span>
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
        <p
          :id="`${uid}-genres`"
          class="look-group-name"
        >
          Genres
        </p>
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
        Reset all filters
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
  background: var(--look-paper);
  padding: 0.5rem 0 0.75rem;
  border-bottom: 1px solid var(--look-line);
  z-index: 10;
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
  color: var(--look-on-ink);
  background-color: var(--look-ink);
  border-radius: 9999px;
}

.reset-section {
  padding-top: 0.75rem;
}


.reset-all-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--look-ink);
  background: none;
  border: none;
  cursor: pointer;
}

.reset-all-btn:hover {
  text-decoration: underline;
  text-decoration-color: var(--look-link);
  text-underline-offset: 4px;
}

.reset-all-btn .count-badge {
  background-color: var(--look-mute);
}

/* Map Modal */
.map-modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--look-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 1rem;
}

.map-modal {
  background: var(--look-paper);
  border-radius: 0.75rem;
  width: 100%;
  max-width: 800px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 0 0 1px var(--look-line), 0 25px 50px -12px var(--look-scrim);
}

.map-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--look-line);
}

.map-modal-close {
  padding: 0.25rem;
  color: var(--look-mute);
  border-radius: 0.375rem;
  transition: all 0.15s;
}

.map-modal-close:hover {
  background: var(--look-soft);
  color: var(--look-ink);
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
  border-top: 1px solid var(--look-line);
  background: var(--look-soft);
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
  background: var(--look-soft);
  border-radius: 0.375rem;
}

.map-narrowing-clear {
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--look-ink);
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
  border: 1px solid var(--look-line);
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
  border-top: 1px solid var(--look-line);
  background: var(--look-soft);
  border-radius: 0 0 0.5rem 0.5rem;
}

.bigger-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
  padding: 0.25rem 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--look-ink);
  background: var(--look-paper);
  border: 1px solid var(--look-line);
  border-radius: 0.375rem;
  cursor: pointer;
}

.bigger-btn:hover {
  background: var(--look-soft);
}

.other-areas-btn {
  padding: 0.25rem 0;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--look-ink);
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
  border-top: 1px solid var(--look-line);
}
</style>
