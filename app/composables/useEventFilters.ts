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
  namesPlace as stateNamesPlace,
  venuesWithinRadius,
  withListedRegions,
  withVenuesChecked,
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
  // The person has acted on where the list looks in this visit (an area, town,
  // venue, the map, "Change area"). From then on nothing automatic changes it.
  const locationTouched = useState('event-filters-location-touched', () => false)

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

  // Venue links use slugs; wait for the venue list before mapping them to IDs.
  // With the list known, venues it lacks (by slug or by id, from a link or from
  // the saved filters) are dropped.
  function resolvePendingVenues(venues: FilterVenue[] | undefined) {
    if (!venues?.length || !restored.value) return
    let next = filters.value
    if (pendingVenueSlugs.value.length > 0) {
      const ids = pendingVenueSlugs.value
        .map(slug => venues.find(v => v.slug === slug)?.id)
        .filter((id): id is string => !!id)
      next = { ...next, selectedVenueIds: ids }
      pendingVenueSlugs.value = []
    }
    next = withVenuesChecked(next, venues.map(v => v.id))
    if (next !== filters.value) filters.value = next
  }

  // Whether the filters name an area, town or venue, counting a venue link still resolving
  function namesPlace() {
    return pendingVenueSlugs.value.length > 0 || stateNamesPlace(filters.value)
  }

  // Whether a request for events needs an area supplied with it: the filters name
  // no place and the home area has not been selected yet. (Someone who clears
  // the location after that sees every area.)
  function needsArea() {
    return !regionAutoSelected.value && !namesPlace()
  }

  // The one automatic change that is saved: with no place named, the list is set
  // to the visitor's home area. Only ever call it with the real home area, found
  // in the list this visitor was given. Once per session, so clearing it sticks.
  function autoSelectRegion(slug: string | undefined) {
    if (!slug || !needsArea()) return
    regionAutoSelected.value = true
    filters.value = { ...filters.value, selectedRegions: [slug] }
  }

  const LOCATION_FIELDS: Array<keyof EventFilterState> = ['selectedRegions', 'selectedCities', 'selectedVenueIds']

  /**
   * The person did something about where the list looks. From then on their
   * picks are not reset or replaced by an automatic change (`resetLocation`).
   * It does not stop areas they may not see being dropped, nor the home area
   * being selected when no place is named.
   */
  function touchLocation() {
    locationTouched.value = true
  }

  /** A filter panel setting one field, as the person's own action. */
  function setField<K extends keyof EventFilterState>(key: K, value: EventFilterState[K]) {
    if (LOCATION_FIELDS.includes(key)) touchLocation()
    filters.value = { ...filters.value, [key]: value }
  }

  /** The person taking one venue out of the filters. */
  function removeVenue(id: string) {
    setField('selectedVenueIds', filters.value.selectedVenueIds.filter(v => v !== id))
  }

  /** Someone signed in or out: what the last person did no longer counts. */
  function newVisit() {
    locationTouched.value = false
  }

  // On the open home page, areas this visitor's list lacks are dropped, and with
  // no place left named the home area is the default again. Only call with the
  // list they were actually given (useArea's `listed`): nothing can be checked
  // against a missing list or someone else's. Once the person has acted the
  // towns are left, as they may be their picks.
  function keepListedRegions(listed: string[]) {
    const next = withListedRegions(filters.value, listed, locationTouched.value)
    if (next === filters.value) return
    filters.value = next
    if (!namesPlace()) regionAutoSelected.value = false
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
  // or map narrowing. Returns false when it already did. A person changing their
  // area counts as acting on the location; an `automatic` reset (the home area
  // following the account or replacing one no longer offered) does nothing once
  // the person has acted.
  function resetLocation(slug: string, automatic = false): boolean {
    if (automatic && locationTouched.value) return false
    if (!automatic) touchLocation()
    const narrowed = mapFilteredVenueIds.value !== null || mapCenter.value !== null
    mapFilteredVenueIds.value = null
    mapCenter.value = null
    return saveChange(state => withLocationReset(state, slug)) || narrowed
  }

  function dropMapFilter() {
    mapFilteredVenueIds.value = null
    mapCenter.value = null
    try {
      localStorage.removeItem(MAP_BOUNDS_KEY)
    } catch {
      // Storage can be unavailable
    }
  }

  /** The person clearing the map narrowing. */
  function clearMapFilter() {
    touchLocation()
    dropMapFilter()
  }

  // "Reset": every filter back to its default and no place named, which hands
  // the location back to the automatic default (the home area)
  function resetFilters() {
    filters.value = defaultFilterState()
    locationTouched.value = false
    regionAutoSelected.value = false
    dropMapFilter()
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
    dropMapFilter()
  }

  // `byPerson` is false for what a map reports as it opens, before anyone moved it
  function onMapVisibleVenues(ids: string[], venues: FilterVenue[], byPerson = true) {
    const withCoords = venues.filter(v => v.latitude && v.longitude).length
    // Showing nearly every venue counts as no map filter, so zooming out clears it
    if (withCoords === 0 || ids.length / withCoords > 0.9) {
      mapFilteredVenueIds.value = null
      return
    }
    if (byPerson) touchLocation()
    mapFilteredVenueIds.value = ids
    filters.value = { ...filters.value, selectedVenueIds: filters.value.selectedVenueIds.filter(id => ids.includes(id)) }
  }

  function onMapCenterChanged(center: MapCenter, venues: FilterVenue[], byPerson = true) {
    mapCenter.value = center
    // In 'view' mode the map reports visible venues through onMapVisibleVenues
    if (center.radius === 'view') return
    const ids = venuesWithinRadius(venues, center, center.radius)
    if (byPerson) touchLocation()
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
    autoSelectRegion,
    needsArea,
    setField,
    removeVenue,
    touchLocation,
    newVisit,
    keepListedRegions,
    namesPlace,
    resetLocation,
    persist,
    resetFilters,
    clearFiltersKeepSearch,
    onMapVisibleVenues,
    onMapCenterChanged,
    clearMapFilter,
  }
}
