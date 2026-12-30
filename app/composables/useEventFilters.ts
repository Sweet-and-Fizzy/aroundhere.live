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
  mapEmptyReason,
  namesPlace as stateNamesPlace,
  withListedRegions,
  withVenuesChecked,
  withLocationReset,
  type BroughtAlong,
  type EventFilterState,
} from '../lib/eventFilters'
import { venueIdsInMapArea, type MapAreaFilter } from '~~/shared/utils/mapArea'

const STORAGE_KEY = 'eventFilters'
const MAP_BOUNDS_KEY = 'mapBounds'
// Who the saved filters were last used by: an account's id, or 'out'
const SESSION_KEY = 'eventFiltersFor'

export interface FilterVenue {
  id: string
  slug: string
  latitude?: number | null
  longitude?: number | null
}

export function useEventFilters() {
  const route = useRoute()
  const { favorites, loaded: favoritesLoaded } = useFavorites()
  const { loggedIn, user, ready: sessionReady } = useUserSession()

  const filters = useState<EventFilterState>('event-filters', defaultFilterState)
  // The venue list as the page last gave it (in the browser only), for working
  // out which venues a map area holds
  const knownVenues = useState<FilterVenue[]>('event-filters-venues', () => [])
  // Areas and towns that came along with a pick from the search in this visit
  const brought = useState<BroughtAlong>('event-filters-brought', () => ({ regions: [], cities: [] }))
  const pendingVenueSlugs = useState<string[]>('event-filters-pending-venues', () => [])
  const restored = useState('event-filters-restored', () => false)
  const restoring = useState('event-filters-restoring', () => false)
  const regionAutoSelected = useState('event-filters-region-auto-selected', () => false)
  // The person has acted on where the list looks in this visit (an area, town,
  // venue, the map, "Change area"). From then on nothing automatic changes it.
  const locationTouched = useState('event-filters-location-touched', () => false)

  // Whether a map area is narrowing the list: from the map, a link or the saved filters
  const mapNarrows = computed(() => filters.value.mapArea !== null)
  // The venues inside it, for the count beside the map, the tree and the empty
  // state. Null with no map area, and until the venue list is known.
  const mapFilteredVenueIds = computed(() => {
    const area = filters.value.mapArea
    if (!area || knownVenues.value.length === 0) return null
    return venueIdsInMapArea(knownVenues.value, area)
  })
  const unmappedVenueIds = computed(() => knownVenues.value
    .filter(v => typeof v.latitude !== 'number' || typeof v.longitude !== 'number')
    .map(v => v.id))

  const apiFilters = computed(() => toApiFilters(filters.value, {
    mapVenueIds: mapFilteredVenueIds.value,
    unmappedVenueIds: unmappedVenueIds.value,
    favorites: favorites.value,
    favoritesReady: loggedIn.value && favoritesLoaded.value,
  }))

  // True from the start of restore() until the next tick, so watchers can skip it
  function isRestoring() {
    return restoring.value
  }

  // Apply URL filters whenever the page is opened with them (shared links, in-app
  // links like ?myEvents=recommended); saved filters are read once per app session
  // A map area in the address or the saved filters is restored with the rest,
  // and is not the person acting. An address that names a place and no map
  // area drops a narrowing held from before.
  function restore(venues: FilterVenue[] | undefined) {
    if (venues?.length) knownVenues.value = venues
    const fromUrl = parseFiltersFromQuery(route.query)
    if (restored.value && !fromUrl) return
    // A page loaded as someone other than the device last saw: their map
    // narrowing is not this person's, in the saved filters or the address
    const someoneElse = noteSession()
    restoring.value = true
    brought.value = { regions: [], cities: [] }
    let stored: Partial<EventFilterState> | null = null
    if (!fromUrl) {
      try {
        stored = parseStoredFilters(localStorage.getItem(STORAGE_KEY))
      } catch {
        // Storage can be unavailable (private mode, blocked site data)
      }
    }
    filters.value = { ...defaultFilterState(), ...(fromUrl?.filters ?? stored ?? {}), ...(someoneElse ? { mapArea: null } : {}) }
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
    if (venues?.length) knownVenues.value = venues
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

  // Whether this request goes with a supplied area. Not while the map narrows
  // the list: the map is the place then, and an area beside it would cut the
  // map's venues down to that area.
  function requestNeedsArea() {
    return needsArea() && !mapNarrows.value
  }

  // Why the map leaves the list empty, when it does
  const mapEmpty = computed(() => mapEmptyReason(filters.value, mapFilteredVenueIds.value, unmappedVenueIds.value))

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

  // Who is using the page: an account, or nobody signed in
  function sessionNow(): string {
    const id = (user?.value as { id?: unknown } | null | undefined)?.id
    return loggedIn.value ? `in:${typeof id === 'string' || typeof id === 'number' ? id : ''}` : 'out'
  }

  // Remember who is using the page. True when the device last saw someone
  // else, which is how a change of person across a full page load is noticed
  // (a sign-in that comes back from another site, a sign-out elsewhere).
  function noteSession(): boolean {
    // Until the session is known there is nobody to compare with
    if (sessionReady && !sessionReady.value) return false
    try {
      const last = localStorage.getItem(SESSION_KEY)
      const now = sessionNow()
      if (last !== now) localStorage.setItem(SESSION_KEY, now)
      return last !== null && last !== now
    } catch {
      // Storage can be unavailable
      return false
    }
  }

  /**
   * A map narrowing removed with nobody asking: from the filters (so from the
   * address, which follows them on the home page) and from the saved filters.
   * The saved map view stays. Not the person acting.
   */
  function dropMapNarrowing() {
    saveChange(state => (state.mapArea === null ? state : { ...state, mapArea: null }))
  }

  /**
   * Someone signed in or out: what the last person did no longer counts, and
   * the map narrowing they left goes, wherever it came from and whatever the
   * home area then does.
   */
  function newVisit() {
    locationTouched.value = false
    noteSession()
    dropMapNarrowing()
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
  // the person has acted, and changes the area only: a map narrowing is left
  // to the two things that remove it by themselves (newVisit, dropMapNarrowing).
  // `onlyFrom` is the area the list must look at, alone, for anything to change.
  function resetLocation(slug: string, automatic = false, onlyFrom?: string): boolean {
    if (automatic && locationTouched.value) return false
    if (onlyFrom !== undefined && !looksOnlyAt(savedState(), onlyFrom)) return false
    if (!automatic) {
      touchLocation()
      // The area is their own choice now, whatever a pick brought along before
      brought.value = { regions: [], cities: [] }
    }
    return saveChange(state => withLocationReset(state, slug, automatic))
  }

  // At that area or, naming no place, at the home area it is
  function looksOnlyAt(state: EventFilterState, slug: string): boolean {
    return pendingVenueSlugs.value.length === 0 && state.mapArea === null
      && state.selectedCities.length === 0 && state.selectedVenueIds.length === 0
      && state.selectedRegions.every(region => region === slug)
  }

  function withoutMapArea() {
    if (filters.value.mapArea !== null) filters.value = { ...filters.value, mapArea: null }
  }

  /**
   * The person switched the map off, or cleared it from the notice: it no
   * longer narrows the list. The saved map view stays, so the map reopens
   * where it was.
   */
  function clearMapNarrowing() {
    // Only a narrowing actually cleared is the person changing where the list looks
    if (mapNarrows.value) touchLocation()
    withoutMapArea()
  }

  function dropMapFilter() {
    withoutMapArea()
    try {
      localStorage.removeItem(MAP_BOUNDS_KEY)
    } catch {
      // Storage can be unavailable
    }
  }

  /** The person clearing the map narrowing, and where the map was left. */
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
    brought.value = { regions: [], cities: [] }
    dropMapFilter()
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Storage can be unavailable
    }
  }

  // For the "search all events" hint: drop the narrowing filters, keeping the search,
  // location, and the For You choices
  function clearFiltersKeepSearch() {
    const { searchQuery, selectedRegions, selectedCities, recommended, filterByFavoriteArtists, filterByFavoriteVenues, filterByFavoriteGenres } = filters.value
    filters.value = {
      ...defaultFilterState(),
      searchQuery,
      selectedRegions,
      selectedCities,
      recommended,
      filterByFavoriteArtists,
      filterByFavoriteVenues,
      filterByFavoriteGenres,
    }
    dropMapFilter()
  }

  /**
   * A map reporting the area it counts: what it shows, or a radius round a
   * point. `byPerson` is false for a report nobody caused (the map opening or
   * fitting itself); the panels only pass on the person's own.
   */
  function onMapArea(area: MapAreaFilter, venues: FilterVenue[], byPerson = true) {
    if (venues.length) knownVenues.value = venues
    // A list with no venue on the map at all has nothing to narrow to
    if (!venues.some(v => typeof v.latitude === 'number' && typeof v.longitude === 'number')) return
    if (byPerson) touchLocation()
    filters.value = { ...filters.value, mapArea: area }
  }

  return {
    filters,
    mapFilteredVenueIds,
    mapNarrows,
    brought,
    pendingVenueSlugs,
    restored,
    apiFilters,
    isRestoring,
    restore,
    resolvePendingVenues,
    autoSelectRegion,
    needsArea,
    requestNeedsArea,
    mapEmpty,
    setField,
    removeVenue,
    touchLocation,
    newVisit,
    dropMapNarrowing,
    keepListedRegions,
    namesPlace,
    resetLocation,
    persist,
    resetFilters,
    clearFiltersKeepSearch,
    onMapArea,
    clearMapFilter,
    clearMapNarrowing,
  }
}
