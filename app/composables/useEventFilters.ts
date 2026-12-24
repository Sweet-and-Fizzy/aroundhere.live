/**
 * Event filter state shared by the home page and both filter panels.
 * The page owns the lifecycle (restore after mount, persist, fetch); panels only
 * read and write the state.
 */
import { computed, nextTick } from 'vue'
import {
  defaultFilterState,
  filtersToQuery,
  mergeFilterQuery,
  parseFiltersFromQuery,
  parseStoredFilters,
  serializeFilters,
  toApiFilters,
  venuesWithinRadius,
  withLocationReset,
  type EventFilterState,
} from '../lib/eventFilters'

const STORAGE_KEY = 'eventFilters'
const MAP_BOUNDS_KEY = 'mapBounds'

export interface FilterVenue {
  id: string
  slug: string
  latitude?: number | null
  longitude?: number | null
}

export interface MapCenter {
  lat: number
  lng: number
  radius: number | 'view'
}

export function useEventFilters() {
  const route = useRoute()
  const { favorites, loaded: favoritesLoaded } = useFavorites()
  const { loggedIn } = useUserSession()

  const filters = useState<EventFilterState>('event-filters', defaultFilterState)
  const mapFilteredVenueIds = useState<string[] | null>('event-filters-map-venues', () => null)
  const mapCenter = useState<MapCenter | null>('event-filters-map-center', () => null)
  const pendingVenueSlugs = useState<string[]>('event-filters-pending-venues', () => [])
  const restored = useState('event-filters-restored', () => false)
  const restoring = useState('event-filters-restoring', () => false)
  const regionAutoSelected = useState('event-filters-region-auto-selected', () => false)

  const apiFilters = computed(() => toApiFilters(filters.value, {
    mapFilteredVenueIds: mapFilteredVenueIds.value,
    favorites: favorites.value,
    favoritesReady: loggedIn.value && favoritesLoaded.value,
  }))

  // True from the start of restore() until the next tick, so watchers can skip it
  function isRestoring() {
    return restoring.value
  }

  // Apply URL filters whenever the page is opened with them (shared links, in-app
  // links like ?myEvents=recommended); saved filters are read once per app session
  function restore(venues: FilterVenue[] | undefined) {
    const fromUrl = parseFiltersFromQuery(route.query)
    if (restored.value && !fromUrl) return
    restoring.value = true
    let stored: Partial<EventFilterState> | null = null
    if (!fromUrl) {
      try {
        stored = parseStoredFilters(localStorage.getItem(STORAGE_KEY))
      } catch {
        // Storage can be unavailable (private mode, blocked site data)
      }
    }
    filters.value = { ...defaultFilterState(), ...(fromUrl?.filters ?? stored ?? {}) }
    pendingVenueSlugs.value = fromUrl?.venueSlugs ?? []
    restored.value = true
    resolvePendingVenues(venues)
    nextTick(() => {
      restoring.value = false
    })
  }

  // Venue links use slugs; wait for the venue list before mapping them to IDs
  function resolvePendingVenues(venues: FilterVenue[] | undefined) {
    if (!venues?.length || pendingVenueSlugs.value.length === 0) return
    const ids = pendingVenueSlugs.value
      .map(slug => venues.find(v => v.slug === slug)?.id)
      .filter((id): id is string => !!id)
    filters.value = { ...filters.value, selectedVenueIds: ids }
    pendingVenueSlugs.value = []
  }

  // First-time visitors see their detected region; once per session, so clearing it
  // sticks across navigations. Waits while a venue link is still resolving.
  function canAutoSelectRegion() {
    const current = filters.value
    return !regionAutoSelected.value &&
      pendingVenueSlugs.value.length === 0 &&
      current.selectedRegions.length === 0 &&
      current.selectedCities.length === 0 &&
      current.selectedVenueIds.length === 0
  }

  function autoSelectRegion(slug: string | undefined) {
    if (!slug || !canAutoSelectRegion()) return
    regionAutoSelected.value = true
    filters.value = { ...filters.value, selectedRegions: [slug] }
  }

  function persist(venues: FilterVenue[] | undefined) {
    if (import.meta.server) return
    try {
      localStorage.setItem(STORAGE_KEY, serializeFilters(filters.value))
    } catch {
      // Storage can be unavailable
    }
    const query = filtersToQuery(filters.value, venues ?? [])
    // Keep a venue link's slugs until the venue list arrives to resolve them
    if (pendingVenueSlugs.value.length > 0) query.venues = pendingVenueSlugs.value.join(',')
    const url = new URL(window.location.href)
    url.search = mergeFilterQuery(url.search, query)
    // History API directly, since a router navigation resets scroll
    window.history.replaceState(window.history.state, '', url.toString())
  }

  // The filters as last saved: the live ones once the home page has been opened,
  // otherwise what is in storage for it to restore
  function savedState(): EventFilterState {
    if (restored.value) return filters.value
    let stored: Partial<EventFilterState> | null = null
    try {
      stored = parseStoredFilters(localStorage.getItem(STORAGE_KEY))
    } catch {
      // Storage can be unavailable
    }
    return { ...defaultFilterState(), ...(stored ?? {}) }
  }

  // Write a change made away from the Where filter, on any page. Before the home
  // page has been opened the saved filters are changed where they are stored, for
  // it to restore later. The address is left alone; the home page puts the filters
  // in its own. No change, nothing written. Returns whether anything changed.
  function saveChange(change: (state: EventFilterState) => EventFilterState): boolean {
    const current = savedState()
    const next = change(current)
    if (next === current) return false
    if (restored.value) filters.value = next
    try {
      localStorage.setItem(STORAGE_KEY, serializeFilters(next))
    } catch {
      // Storage can be unavailable
    }
    return true
  }

  // The home area changed: the list looks at that area alone, with no towns, venues
  // or map narrowing. Returns false when it already did.
  function resetLocation(slug: string): boolean {
    const narrowed = mapFilteredVenueIds.value !== null || mapCenter.value !== null
    mapFilteredVenueIds.value = null
    mapCenter.value = null
    return saveChange(state => withLocationReset(state, slug)) || narrowed
  }

  function clearMapFilter() {
    mapFilteredVenueIds.value = null
    mapCenter.value = null
    try {
      localStorage.removeItem(MAP_BOUNDS_KEY)
    } catch {
      // Storage can be unavailable
    }
  }

  function resetFilters(currentRegionSlug?: string) {
    filters.value = {
      ...defaultFilterState(),
      selectedRegions: currentRegionSlug ? [currentRegionSlug] : [],
    }
    clearMapFilter()
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Storage can be unavailable
    }
  }

  // For the "search all events" hint: drop the narrowing filters, keeping the search,
  // location, and the For You and My Events choices
  function clearFiltersKeepSearch() {
    const { searchQuery, selectedRegions, selectedCities, myEvents, recommended, filterByFavoriteArtists, filterByFavoriteVenues, filterByFavoriteGenres } = filters.value
    filters.value = {
      ...defaultFilterState(),
      searchQuery,
      selectedRegions,
      selectedCities,
      myEvents,
      recommended,
      filterByFavoriteArtists,
      filterByFavoriteVenues,
      filterByFavoriteGenres,
    }
    clearMapFilter()
  }

  function onMapVisibleVenues(ids: string[], venues: FilterVenue[]) {
    const withCoords = venues.filter(v => v.latitude && v.longitude).length
    // Showing nearly every venue counts as no map filter, so zooming out clears it
    if (withCoords === 0 || ids.length / withCoords > 0.9) {
      mapFilteredVenueIds.value = null
      return
    }
    mapFilteredVenueIds.value = ids
    filters.value = { ...filters.value, selectedVenueIds: filters.value.selectedVenueIds.filter(id => ids.includes(id)) }
  }

  function onMapCenterChanged(center: MapCenter, venues: FilterVenue[]) {
    mapCenter.value = center
    // In 'view' mode the map reports visible venues through onMapVisibleVenues
    if (center.radius === 'view') return
    const ids = venuesWithinRadius(venues, center, center.radius)
    mapFilteredVenueIds.value = ids
    filters.value = { ...filters.value, selectedVenueIds: filters.value.selectedVenueIds.filter(id => ids.includes(id)) }
  }

  return {
    filters,
    mapFilteredVenueIds,
    mapCenter,
    pendingVenueSlugs,
    restored,
    apiFilters,
    isRestoring,
    restore,
    resolvePendingVenues,
    canAutoSelectRegion,
    autoSelectRegion,
    resetLocation,
    persist,
    resetFilters,
    clearFiltersKeepSearch,
    onMapVisibleVenues,
    onMapCenterChanged,
    clearMapFilter,
  }
}
