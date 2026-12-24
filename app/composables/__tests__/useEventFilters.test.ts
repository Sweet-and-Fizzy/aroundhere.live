import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { useEventFilters } from '../useEventFilters'
import { defaultFilterState } from '../../lib/eventFilters'

// Stub the Nuxt auto-imports the composable uses as globals
const store = new Map<string, Ref>()
let currentQuery: Record<string, string> = {}
vi.stubGlobal('useState', (key: string, init?: () => unknown) => {
  if (!store.has(key)) store.set(key, ref(init?.()))
  return store.get(key)
})
vi.stubGlobal('useRoute', () => ({ query: currentQuery }))
const session = { loggedIn: ref(false), user: ref<{ id: string } | null>(null) }
const favoritesLoaded = ref(false)
vi.stubGlobal('useFavorites', () => ({ favorites: ref({ artists: [], venues: [], genres: [] }), loaded: favoritesLoaded }))
vi.stubGlobal('useUserSession', () => session)
vi.stubGlobal('useCurrentRegion', () => ({ updateRegion: vi.fn() }))

const venues = [{ id: 'v1', slug: 'iron-horse' }]

// Two parts of the map, and venues in each
const NOHO = { kind: 'bounds' as const, south: 42.2, west: -72.7, north: 42.4, east: -72.5 }
const HARTFORD = { kind: 'bounds' as const, south: 41.6, west: -72.8, north: 41.8, east: -72.6 }
const SEA = { kind: 'bounds' as const, south: 30, west: -60, north: 31, east: -59 }
const onMap = [
  { id: 'v1', slug: 'iron-horse', latitude: 42.3, longitude: -72.6 },
  { id: 'v2', slug: 'b', latitude: 41.7, longitude: -72.7 },
  { id: 'v3', slug: 'c', latitude: 41.7, longitude: -72.7 },
  { id: 'v4', slug: 'no-place' },
]

beforeEach(() => {
  store.clear()
  localStorage.clear()
  currentQuery = {}
  session.loggedIn.value = false
  session.user.value = null
  favoritesLoaded.value = false
})

describe('useEventFilters', () => {
  it('applies an "only from my" switch once signed in with favorites loaded', () => {
    const { filters, apiFilters } = useEventFilters()
    filters.value = { ...filters.value, filterByFavoriteArtists: true }
    expect(apiFilters.value.favoritesOnly).toBeUndefined()
    session.loggedIn.value = true
    expect(apiFilters.value.favoritesOnly).toBeUndefined()
    favoritesLoaded.value = true
    expect(apiFilters.value.favoritesOnly).toBe(true)
  })

  it('restores saved filters once', () => {
    localStorage.setItem('eventFilters', JSON.stringify({ searchQuery: 'jazz' }))
    const { filters, restore, restored } = useEventFilters()
    restore(venues)
    expect(filters.value.searchQuery).toBe('jazz')
    expect(restored.value).toBe(true)
    filters.value.searchQuery = 'blues'
    restore(venues)
    expect(filters.value.searchQuery).toBe('blues')
  })

  it('URL filters win over saved filters', () => {
    localStorage.setItem('eventFilters', JSON.stringify({ searchQuery: 'a' }))
    currentQuery = { q: 'b' }
    const { filters, restore } = useEventFilters()
    restore(venues)
    expect(filters.value.searchQuery).toBe('b')
  })

  it('keeps venue slugs pending while venues are empty', () => {
    currentQuery = { venues: 'iron-horse' }
    const { pendingVenueSlugs, restore, resolvePendingVenues } = useEventFilters()
    restore([])
    resolvePendingVenues([])
    expect(pendingVenueSlugs.value).toEqual(['iron-horse'])
  })

  it('resolves known slugs and drops unknown ones once venues load', () => {
    currentQuery = { venues: 'iron-horse,nope' }
    const { filters, pendingVenueSlugs, restore, resolvePendingVenues } = useEventFilters()
    restore(undefined)
    resolvePendingVenues(venues)
    expect(pendingVenueSlugs.value).toEqual([])
    expect(filters.value.selectedVenueIds).toEqual(['v1'])
  })

  it('shares state between callers', () => {
    useEventFilters().filters.value.searchQuery = 'x'
    expect(useEventFilters().filters.value.searchQuery).toBe('x')
  })

  it('resetFilters clears every filter, the map narrowing and what was saved', () => {
    localStorage.setItem('mapBounds', '{}')
    const { filters, mapFilteredVenueIds, mapNarrows, resetFilters, persist, restore, onMapArea } = useEventFilters()
    restore(onMap)
    filters.value.selectedEventTypes = ['ALL_MUSIC']
    filters.value.selectedGenres = ['jazz']
    filters.value.selectedRegions = ['boston']
    onMapArea(NOHO, onMap)
    persist(onMap)
    expect(window.location.search).toContain('mapBounds=')
    resetFilters()
    persist(onMap)
    expect(filters.value).toEqual(defaultFilterState())
    expect(mapFilteredVenueIds.value).toBeNull()
    expect(mapNarrows.value).toBe(false)
    expect(window.location.search).not.toContain('mapBounds')
    expect(localStorage.getItem('eventFilters')).not.toContain('42.2')
    expect(localStorage.getItem('mapBounds')).toBeNull()
  })

  it('clearFiltersKeepSearch keeps search and location', () => {
    const { filters, clearFiltersKeepSearch } = useEventFilters()
    Object.assign(filters.value, { searchQuery: 'jazz', selectedRegions: ['pioneer-valley'], selectedGenres: ['rock'], datePreset: 'week' })
    clearFiltersKeepSearch()
    expect(filters.value).toMatchObject({ searchQuery: 'jazz', selectedRegions: ['pioneer-valley'], selectedGenres: [], datePreset: 'all' })
  })

  it('clearFiltersKeepSearch keeps For You and My Events', () => {
    const { filters, clearFiltersKeepSearch } = useEventFilters()
    Object.assign(filters.value, { recommended: true, myEvents: 'going', filterByFavoriteArtists: true, selectedGenres: ['rock'] })
    clearFiltersKeepSearch()
    expect(filters.value).toMatchObject({ recommended: true, myEvents: 'going', filterByFavoriteArtists: true, selectedGenres: [] })
  })

  it('keeps pending venue slugs in the URL until they resolve', () => {
    window.history.replaceState({}, '', '/?venues=iron-horse')
    currentQuery = { venues: 'iron-horse' }
    const { restore, persist } = useEventFilters()
    restore([])
    persist([])
    expect(window.location.search).toBe('?venues=iron-horse')
  })

  it('persists to storage and keeps unrelated query params', () => {
    window.history.replaceState({}, '', '/?utm_source=mail')
    const { filters, persist } = useEventFilters()
    filters.value.selectedVenueIds = ['v1']
    persist(venues)
    expect(window.location.search).toBe('?utm_source=mail&venues=iron-horse')
    expect(JSON.parse(localStorage.getItem('eventFilters')!).selectedVenueIds).toEqual(['v1'])
  })

  it('applies URL filters from a link even after an earlier restore', () => {
    const { filters, restore } = useEventFilters()
    restore(venues)
    filters.value.searchQuery = 'jazz'
    // Coming back to the page through a link mounts it again
    currentQuery = { myEvents: 'recommended' }
    useEventFilters().restore(venues)
    expect(filters.value.recommended).toBe(true)
    expect(filters.value.searchQuery).toBe('')
  })

  it('does not reread saved filters on a later restore without URL filters', () => {
    const { filters, restore } = useEventFilters()
    restore(venues)
    filters.value.searchQuery = 'blues'
    localStorage.setItem('eventFilters', JSON.stringify({ searchQuery: 'saved' }))
    restore(venues)
    expect(filters.value.searchQuery).toBe('blues')
  })

  it('auto-selects the detected region once when nothing else is selected', () => {
    const { filters, autoSelectRegion } = useEventFilters()
    autoSelectRegion('pioneer-valley')
    expect(filters.value.selectedRegions).toEqual(['pioneer-valley'])
    filters.value.selectedRegions = []
    autoSelectRegion('pioneer-valley')
    expect(filters.value.selectedRegions).toEqual([])
  })

  it('does not auto-select a region while venue slugs are pending', () => {
    currentQuery = { venues: 'iron-horse' }
    const { filters, restore, autoSelectRegion } = useEventFilters()
    restore([])
    autoSelectRegion('pioneer-valley')
    expect(filters.value.selectedRegions).toEqual([])
  })

  describe('resetting the location to an area', () => {
    const saved = () => JSON.parse(localStorage.getItem('eventFilters')!)

    it('shows that area alone on the open list, clears the map narrowing, keeps the rest and saves it', () => {
      const { filters, mapFilteredVenueIds, restore, resetLocation } = useEventFilters()
      restore(onMap)
      filters.value = { ...filters.value, datePreset: 'weekend', selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'], selectedVenueIds: ['v1'], mapArea: NOHO }
      expect(mapFilteredVenueIds.value).toEqual(['v1'])

      expect(resetLocation('boston')).toBe(true)

      const expected = { datePreset: 'weekend', selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] }
      expect(filters.value).toMatchObject(expected)
      expect(saved()).toMatchObject(expected)
      expect(mapFilteredVenueIds.value).toBeNull()
      expect(filters.value.mapArea).toBeNull()
      expect(saved().mapArea).toBeNull()
    })

    it('reaches the home page when done on another page before the list was opened', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ datePreset: 'today', selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'] }))
      const { filters, restore, resetLocation } = useEventFilters()

      resetLocation('boston')
      restore(venues)

      expect(filters.value).toMatchObject({ datePreset: 'today', selectedRegions: ['boston'], selectedCities: [] })
    })

    it('reaches the home page for a first-time visitor with nothing saved', () => {
      const { filters, restore, resetLocation, autoSelectRegion } = useEventFilters()

      resetLocation('boston')
      restore(venues)
      autoSelectRegion('pioneer-valley')

      expect(filters.value.selectedRegions).toEqual(['boston'])
    })

    it('does nothing at all when the location is already exactly that area', () => {
      const { filters, restore, resetLocation } = useEventFilters()
      restore(venues)
      filters.value = { ...filters.value, selectedRegions: ['boston'] }
      const before = filters.value

      expect(resetLocation('boston')).toBe(false)

      expect(filters.value).toBe(before)
      expect(localStorage.getItem('eventFilters')).toBeNull()
    })

    it('still clears a map narrowing when the filters already name just that area', () => {
      const { filters, mapNarrows, restore, resetLocation } = useEventFilters()
      restore(onMap)
      filters.value = { ...filters.value, selectedRegions: ['boston'], mapArea: NOHO }

      expect(resetLocation('boston')).toBe(true)
      expect(mapNarrows.value).toBe(false)
    })

    it('forgets what earlier picks brought along: the area is the person\'s choice now', () => {
      const { brought, restore, resetLocation } = useEventFilters()
      restore(venues)
      brought.value = { regions: ['berkshires'], cities: ['North Adams'] }
      resetLocation('berkshires')
      expect(brought.value).toEqual({ regions: [], cities: [] })
    })

    it('a reset nobody chose changes the area and leaves a map narrowing alone, wherever it came from', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedRegions: ['nyc'], selectedCities: ['Brooklyn'], mapArea: { mapBounds: '42.2,-72.7,42.4,-72.5' } }))
      const { filters, restore, resetLocation } = useEventFilters()
      restore(onMap)
      expect(resetLocation('boston', true)).toBe(true)
      expect(filters.value).toMatchObject({ selectedRegions: ['boston'], selectedCities: [], mapArea: NOHO })
    })

    it('the same for one a link brought: a link is not undone as the page loads', () => {
      currentQuery = { mapBounds: '42.2,-72.7,42.4,-72.5' }
      const { filters, restore, resetLocation } = useEventFilters()
      restore(onMap)
      expect(resetLocation('boston', true)).toBe(true)
      expect(filters.value).toMatchObject({ selectedRegions: ['boston'], mapArea: NOHO })
    })

    it('does not put filters in the address of the page it was done on', () => {
      const before = window.location.href
      const { restore, resetLocation } = useEventFilters()
      restore(venues)
      resetLocation('boston')
      expect(window.location.href).toBe(before)
    })
  })

  describe('areas the visitor\'s list does not have', () => {
    const listed = ['pioneer-valley', 'in-the-berkshires']

    it('in a link are dropped on the open list, and the home area is the default again', () => {
      currentQuery = { regions: 'berkshires', date: 'weekend' }
      const { filters, restore, keepListedRegions, needsArea, autoSelectRegion } = useEventFilters()
      restore(venues)
      keepListedRegions(listed)
      expect(filters.value).toMatchObject({ selectedRegions: [], datePreset: 'weekend' })
      expect(needsArea()).toBe(true)
      autoSelectRegion('pioneer-valley')
      expect(filters.value.selectedRegions).toEqual(['pioneer-valley'])
    })

    it('make the home area the default again even after it was selected once this session', () => {
      const { filters, restore, keepListedRegions, needsArea, autoSelectRegion } = useEventFilters()
      restore(venues)
      autoSelectRegion('pioneer-valley')
      filters.value = { ...filters.value, selectedRegions: ['nyc'] }
      keepListedRegions(listed)
      expect(needsArea()).toBe(true)
    })

    it('in the saved filters are dropped too, and the listed ones stay', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedRegions: ['nyc', 'in-the-berkshires'] }))
      const { filters, restore, keepListedRegions } = useEventFilters()
      restore(venues)
      keepListedRegions(listed)
      expect(filters.value.selectedRegions).toEqual(['in-the-berkshires'])
    })

    it('leave the filters untouched when every area is listed', () => {
      currentQuery = { regions: 'in-the-berkshires' }
      const { filters, restore, keepListedRegions } = useEventFilters()
      restore(venues)
      const before = filters.value
      keepListedRegions(listed)
      expect(filters.value).toBe(before)
    })

    it('leave the place to a venue link that is still being looked up', () => {
      currentQuery = { regions: 'berkshires', venues: 'iron-horse' }
      const { filters, restore, keepListedRegions, needsArea } = useEventFilters()
      restore([])
      keepListedRegions(listed)
      expect(filters.value.selectedRegions).toEqual([])
      expect(needsArea()).toBe(false)
    })

    it('are dropped even after the person has acted, and what the person picked stays', () => {
      currentQuery = { regions: 'berkshires', genres: 'folk' }
      const { filters, restore, keepListedRegions, setField, needsArea } = useEventFilters()
      restore(venues)
      setField('selectedCities', ['Lenox'])
      setField('selectedVenueIds', ['v1'])
      keepListedRegions(listed)
      expect(filters.value).toMatchObject({ selectedRegions: [], selectedCities: ['Lenox'], selectedVenueIds: ['v1'], selectedGenres: ['folk'] })
      expect(needsArea()).toBe(false)
    })

    it('are dropped after the person has acted with nothing else picked, and the home area is the default again', () => {
      currentQuery = { regions: 'berkshires' }
      const { filters, restore, keepListedRegions, clearMapFilter, needsArea } = useEventFilters()
      restore(venues)
      clearMapFilter()
      keepListedRegions(listed)
      expect(filters.value.selectedRegions).toEqual([])
      expect(needsArea()).toBe(true)
    })

    it('include the group of venues with no area, unless the list has it', () => {
      currentQuery = { regions: 'other' }
      const { filters, restore, keepListedRegions } = useEventFilters()
      restore(venues)
      keepListedRegions([...listed, 'other'])
      expect(filters.value.selectedRegions).toEqual(['other'])
      keepListedRegions(listed)
      expect(filters.value.selectedRegions).toEqual([])
    })
  })

  describe('venues the visitor does not have', () => {
    it('are dropped from a link when the venue list is known, leaving no place named', () => {
      currentQuery = { venueIds: 'nope' }
      const { filters, restore, needsArea } = useEventFilters()
      restore(venues)
      expect(filters.value.selectedVenueIds).toEqual([])
      expect(needsArea()).toBe(true)
    })

    it('are dropped from the saved filters too, keeping the ones they have', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedVenueIds: ['gone', 'v1'] }))
      const { filters, restore } = useEventFilters()
      restore(venues)
      expect(filters.value.selectedVenueIds).toEqual(['v1'])
    })

    it('are kept while the venue list is not known', () => {
      currentQuery = { venueIds: 'nope' }
      const { filters, restore, resolvePendingVenues } = useEventFilters()
      restore([])
      expect(filters.value.selectedVenueIds).toEqual(['nope'])
      resolvePendingVenues(venues)
      expect(filters.value.selectedVenueIds).toEqual([])
    })

    it('by slug in a link that matches none leave no place named', () => {
      currentQuery = { venues: 'nope' }
      const { filters, pendingVenueSlugs, restore, needsArea } = useEventFilters()
      restore(venues)
      expect(pendingVenueSlugs.value).toEqual([])
      expect(filters.value.selectedVenueIds).toEqual([])
      expect(needsArea()).toBe(true)
    })

    it('beside an unlisted area leave no place named once the list is known', () => {
      currentQuery = { regions: 'bogus', venueIds: 'nope' }
      const { filters, restore, keepListedRegions } = useEventFilters()
      restore(venues)
      expect(filters.value).toMatchObject({ selectedVenueIds: [], selectedRegions: ['bogus'] })
      keepListedRegions(['pioneer-valley'])
      expect(filters.value.selectedRegions).toEqual([])
    })

    it('are not checked on a page that has not opened the list', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedVenueIds: ['gone'] }))
      const { filters, resolvePendingVenues } = useEventFilters()
      filters.value = { ...filters.value, selectedVenueIds: ['gone'] }
      resolvePendingVenues(venues)
      expect(filters.value.selectedVenueIds).toEqual(['gone'])
    })
  })

  describe('the home area as the default', () => {
    it('is only ever the area given: nothing else is selected on its own', () => {
      const { filters, restore, autoSelectRegion } = useEventFilters()
      restore(venues)
      autoSelectRegion(undefined)
      expect(filters.value.selectedRegions).toEqual([])
      autoSelectRegion('boston')
      expect(filters.value.selectedRegions).toEqual(['boston'])
    })

    it('does not replace an area already selected', () => {
      const { filters, restore, autoSelectRegion } = useEventFilters()
      restore(venues)
      autoSelectRegion('pioneer-valley')
      autoSelectRegion('boston')
      expect(filters.value.selectedRegions).toEqual(['pioneer-valley'])
    })

    it.each([
      ['a town', 'selectedCities', ['Northampton']],
      ['a venue', 'selectedVenueIds', ['v1']],
    ] as const)('is not selected beside %s', (_name, key, value) => {
      const { filters, restore, autoSelectRegion } = useEventFilters()
      restore(venues)
      filters.value = { ...filters.value, [key]: value }
      autoSelectRegion('boston')
      expect(filters.value.selectedRegions).toEqual([])
    })
  })

  describe('whether a request needs an area supplied', () => {
    it('is true while the filters name no place and nothing has decided otherwise', () => {
      const { restore, needsArea } = useEventFilters()
      restore(venues)
      expect(needsArea()).toBe(true)
    })

    it('is false once the home area has been selected, even if it is cleared later', () => {
      const { filters, restore, needsArea, autoSelectRegion } = useEventFilters()
      restore(venues)
      autoSelectRegion('boston')
      expect(needsArea()).toBe(false)
      filters.value = { ...filters.value, selectedRegions: [] }
      expect(needsArea()).toBe(false)
    })

    it('is false when the filters name a place, or a venue link is still being looked up', () => {
      currentQuery = { cities: 'Lenox' }
      const first = useEventFilters()
      first.restore(venues)
      expect(first.needsArea()).toBe(false)
      store.clear()
      currentQuery = { venues: 'iron-horse' }
      const second = useEventFilters()
      second.restore([])
      expect(second.needsArea()).toBe(false)
    })
  })

  describe('once the person has acted on where the list looks', () => {
    const acts: Array<[string, (f: ReturnType<typeof useEventFilters>) => void]> = [
      ['picked or cleared an area', f => f.setField('selectedRegions', [])],
      ['picked or cleared a town', f => f.setField('selectedCities', [])],
      ['picked a venue', f => f.setField('selectedVenueIds', ['v1'])],
      ['removed a venue', f => f.removeVenue('v1')],
      ['narrowed by the map to a radius', f => f.onMapArea({ kind: 'near', lat: 42.3, lng: -72.6, miles: 10 }, onMap)],
      ['moved the map to show some of the venues', f => f.onMapArea(NOHO, onMap)],
      ['cleared the map narrowing', f => f.clearMapFilter()],
      ['changed the home area', f => f.resetLocation('pioneer-valley')],
    ]

    it.each(acts)('%s: with no place left named the home area is still the default, until it has been selected once', (_name, act) => {
      const f = useEventFilters()
      f.restore(venues)
      act(f)
      f.filters.value = { ...f.filters.value, selectedRegions: [], selectedCities: [], selectedVenueIds: [], mapArea: null }
      expect(f.needsArea()).toBe(true)
      f.autoSelectRegion('boston')
      expect(f.filters.value.selectedRegions).toEqual(['boston'])

      // Cleared on purpose after that: every area, as before
      f.setField('selectedRegions', [])
      expect(f.needsArea()).toBe(false)
      f.autoSelectRegion('boston')
      expect(f.filters.value.selectedRegions).toEqual([])
    })

    it('removing a venue takes that one out and leaves the rest', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.filters.value = { ...f.filters.value, selectedVenueIds: ['v1', 'v2', 'v3'] }
      f.removeVenue('v2')
      expect(f.filters.value.selectedVenueIds).toEqual(['v1', 'v3'])
      f.removeVenue('not-there')
      expect(f.filters.value.selectedVenueIds).toEqual(['v1', 'v3'])
    })

    it('a map report that is not the person\'s narrows, but is not the person acting', () => {
      const f = useEventFilters()
      f.restore(onMap)
      f.onMapArea(NOHO, onMap, false)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
    })

    it('a narrowing restored from a link is not the person acting, until they act', () => {
      currentQuery = { mapNear: '42.3,-72.6,10' }
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.mapNarrows.value).toBe(true)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
      // Nothing was touched: an automatic change of the area still goes through
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
      f.onMapArea(HARTFORD, onMap)
      expect(f.resetLocation('boston', true)).toBe(false)
    })

    it('a narrowing restored from the saved filters is not the person acting either', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedRegions: ['pioneer-valley'], mapArea: { mapBounds: '41.6,-72.8,41.8,-72.6' } }))
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value.mapArea).toEqual(HARTFORD)
      expect(f.mapFilteredVenueIds.value).toEqual(['v2', 'v3'])
      expect(f.resetLocation('boston', true)).toBe(true)
    })

    it.each(acts)('%s: an automatic reset of the location does nothing', (_name, act) => {
      const f = useEventFilters()
      f.restore(venues)
      act(f)
      f.filters.value = { ...f.filters.value, selectedRegions: ['boston'], selectedCities: ['Cambridge'], mapArea: NOHO }
      const before = f.filters.value

      expect(f.resetLocation('pioneer-valley', true)).toBe(false)

      expect(f.filters.value).toBe(before)
      expect(f.filters.value.mapArea).toEqual(NOHO)
    })

    it('a map report by itself does not select the home area or stop it being the default', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.onMapArea(NOHO, onMap, false)
      expect(f.needsArea()).toBe(true)
    })

    it('a change to a filter that is not about place does not count', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.setField('selectedGenres', ['folk'])
      f.setField('datePreset', 'weekend')
      expect(f.filters.value).toMatchObject({ selectedGenres: ['folk'], datePreset: 'weekend' })
      expect(f.needsArea()).toBe(true)
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
    })

    it('an automatic reset still works for someone who has not', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.filters.value = { ...f.filters.value, selectedRegions: ['boston'], selectedCities: ['Cambridge'] }
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
      expect(f.filters.value).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: [] })
    })

    it('a new visit (someone signing in or out) starts again', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.setField('selectedCities', ['Cambridge'])
      f.newVisit()
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
    })

    it('Reset hands the location back: a later automatic reset applies again', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.setField('selectedCities', ['Cambridge'])
      f.resetFilters()
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
      expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
    })

    it('Reset goes back to no place named and the automatic default', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.autoSelectRegion('boston')
      f.setField('selectedCities', ['Cambridge'])
      f.setField('selectedGenres', ['folk'])

      f.resetFilters()

      expect(f.filters.value).toMatchObject({ selectedRegions: [], selectedCities: [], selectedGenres: [] })
      expect(f.needsArea()).toBe(true)
      f.autoSelectRegion('pioneer-valley')
      expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
    })
  })

  it('says whether the filters name a place, counting a venue link still being looked up', () => {
    currentQuery = { venues: 'iron-horse' }
    const { restore, namesPlace } = useEventFilters()
    restore([])
    expect(namesPlace()).toBe(true)
  })

  describe('switching the map off', () => {
    it('stops the map narrowing the list and keeps the saved map view and the filters', () => {
      localStorage.setItem('mapBounds', '{"north":1,"south":0,"east":1,"west":0}')
      const { filters, mapFilteredVenueIds, mapNarrows, apiFilters, restore, onMapArea, clearMapNarrowing } = useEventFilters()
      restore(onMap)
      filters.value = { ...filters.value, selectedRegions: ['pioneer-valley'] }
      onMapArea(NOHO, onMap)
      expect(apiFilters.value).toMatchObject({ mapBounds: '42.2,-72.7,42.4,-72.5', regions: undefined })
      clearMapNarrowing()
      expect(mapFilteredVenueIds.value).toBeNull()
      expect(mapNarrows.value).toBe(false)
      expect(apiFilters.value.mapBounds).toBeUndefined()
      expect(apiFilters.value.regions).toEqual(['pioneer-valley'])
      expect(filters.value.selectedRegions).toEqual(['pioneer-valley'])
      expect(localStorage.getItem('mapBounds')).not.toBeNull()
    })

    it('counts as the person acting on where the list looks, so nothing automatic moves it after', () => {
      currentQuery = { regions: 'pioneer-valley', mapBounds: '42.2,-72.7,42.4,-72.5' }
      const { filters, restore, clearMapNarrowing, resetLocation } = useEventFilters()
      restore(onMap)
      clearMapNarrowing()
      expect(resetLocation('boston', true)).toBe(false)
      expect(filters.value.selectedRegions).toEqual(['pioneer-valley'])
    })

    it('is nothing the person did to where the list looks when the map was not narrowing it', () => {
      const { filters, restore, clearMapNarrowing, resetLocation } = useEventFilters()
      restore(venues)
      filters.value = { ...filters.value, selectedRegions: ['pioneer-valley'] }
      clearMapNarrowing()
      expect(resetLocation('boston', true)).toBe(true)
      expect(filters.value.selectedRegions).toEqual(['boston'])
    })
  })

  describe('while the map is narrowing the list', () => {
    it('no area is supplied with the request: the map is the place', () => {
      const { filters, restore, needsArea, requestNeedsArea, onMapArea, clearMapNarrowing } = useEventFilters()
      restore(onMap)
      expect(requestNeedsArea()).toBe(true)
      onMapArea(NOHO, onMap, false)
      expect(filters.value.mapArea).toEqual(NOHO)
      expect(requestNeedsArea()).toBe(false)
      // The home area is still the default for when the map is cleared
      expect(needsArea()).toBe(true)
      clearMapNarrowing()
      expect(requestNeedsArea()).toBe(true)
    })

    it('says why the list is empty when the map holds no venues, and asks for nothing', () => {
      const { mapEmpty, mapFilteredVenueIds, apiFilters, restore, onMapArea } = useEventFilters()
      restore(onMap)
      expect(mapEmpty.value).toBeNull()
      onMapArea(SEA, onMap)
      expect(mapFilteredVenueIds.value).toEqual([])
      expect(mapEmpty.value).toBe('empty-map')
      expect(apiFilters.value.nowhere).toBe(true)
    })

    it('counts the venues inside the area from the venue list, the way the server does', () => {
      const { mapFilteredVenueIds, restore, onMapArea } = useEventFilters()
      restore(onMap)
      // Edges included: v2 and v3 sit on the corner of this one
      onMapArea({ kind: 'bounds', south: 41.7, west: -72.7, north: 42, east: -72 }, onMap)
      expect(mapFilteredVenueIds.value).toEqual(['v2', 'v3'])
      onMapArea({ kind: 'near', lat: 41.7, lng: -72.7, miles: 5 }, onMap)
      expect(mapFilteredVenueIds.value).toEqual(['v2', 'v3'])
    })

    it('goes in the address and the saved filters, and comes out of both when cleared', () => {
      const saved = () => JSON.parse(localStorage.getItem('eventFilters')!)
      const { restore, onMapArea, clearMapFilter, persist } = useEventFilters()
      restore(onMap)
      onMapArea(HARTFORD, onMap)
      persist(onMap)
      expect(new URLSearchParams(window.location.search).get('mapBounds')).toBe('41.6,-72.8,41.8,-72.6')
      expect(saved().mapArea).toEqual({ mapBounds: '41.6,-72.8,41.8,-72.6' })
      clearMapFilter()
      persist(onMap)
      expect(new URLSearchParams(window.location.search).has('mapBounds')).toBe(false)
      expect(saved().mapArea).toBeNull()
    })

    it('a link naming a place, followed while a narrowing is held, applies the place and drops the narrowing', () => {
      let f = useEventFilters()
      f.restore(onMap)
      f.onMapArea(NOHO, onMap)
      currentQuery = { regions: 'berkshires' }
      // The same shared state, on the route as it is after the link
      f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value).toMatchObject({ selectedRegions: ['berkshires'], mapArea: null })
      expect(f.mapNarrows.value).toBe(false)
      expect(f.apiFilters.value).toMatchObject({ regions: ['berkshires'] })
      expect(f.apiFilters.value.mapBounds).toBeUndefined()
    })

    it.each([['cities', 'Lenox'], ['venues', 'iron-horse'], ['venueIds', 'v2']])('the same for a link naming %s', (key, value) => {
      let f = useEventFilters()
      f.restore(onMap)
      f.onMapArea(NOHO, onMap)
      currentQuery = { [key]: value }
      f = useEventFilters()
      f.restore(onMap)
      expect(f.mapNarrows.value).toBe(false)
    })

    it('unless the link carries a map area itself', () => {
      let f = useEventFilters()
      f.restore(onMap)
      f.onMapArea(NOHO, onMap)
      currentQuery = { regions: 'berkshires', mapBounds: '41.6,-72.8,41.8,-72.6' }
      f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value).toMatchObject({ selectedRegions: ['berkshires'], mapArea: HARTFORD })
    })
  })

  describe('a map area before the venue list is known', () => {
    it('is not an empty map: the server is asked, and nothing says "no venues"', () => {
      currentQuery = { mapBounds: '42.2,-72.7,42.4,-72.5' }
      const f = useEventFilters()
      f.restore([])
      expect(f.mapNarrows.value).toBe(true)
      expect(f.mapFilteredVenueIds.value).toBeNull()
      expect(f.mapEmpty.value).toBeNull()
      expect(f.apiFilters.value.nowhere).toBeUndefined()
      expect(f.apiFilters.value.mapBounds).toBe('42.2,-72.7,42.4,-72.5')
      // The list arriving settles it
      f.resolvePendingVenues(onMap)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
    })
  })

  describe('a narrowing a link brought', () => {
    it('is dropped by the person\'s own change of area', () => {
      currentQuery = { mapBounds: '42.2,-72.7,42.4,-72.5' }
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.resetLocation('boston')).toBe(true)
      expect(f.filters.value).toMatchObject({ selectedRegions: ['boston'], mapArea: null })
    })
  })

  describe('when the person signed in changes', () => {
    const saved = () => JSON.parse(localStorage.getItem('eventFilters') ?? 'null')
    const signedIn = (id: string) => { session.loggedIn.value = true; session.user.value = { id } }
    const signedOut = () => { session.loggedIn.value = false; session.user.value = null }
    const narrowedBy = (who: () => void) => {
      who()
      const f = useEventFilters()
      f.restore(onMap)
      f.filters.value = { ...f.filters.value, selectedRegions: ['pioneer-valley'] }
      f.onMapArea(NOHO, onMap)
      f.persist(onMap)
      return f
    }

    it.each([
      ['signing in', signedOut, () => signedIn('u1')],
      ['signing out', () => signedIn('u1'), signedOut],
    ])('%s, noticed on the page, removes the map narrowing from the filters, the address and the saved filters', (_name, before, after) => {
      const f = narrowedBy(before)
      after()
      f.newVisit()
      f.persist(onMap)
      expect(f.filters.value.mapArea).toBeNull()
      expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
      expect(saved().mapArea).toBeNull()
      expect(window.location.search).not.toContain('mapBounds')
    })

    it('removes it wherever it came from: a link nobody moved goes too', () => {
      currentQuery = { mapNear: '42.3,-72.6,10' }
      const f = useEventFilters()
      f.restore(onMap)
      signedIn('u1')
      f.newVisit()
      expect(f.filters.value.mapArea).toBeNull()
    })

    it('removes it from the saved filters when the home page has not been opened yet', () => {
      narrowedBy(signedOut)
      store.clear()
      signedIn('u1')
      useEventFilters().newVisit()
      expect(saved().mapArea).toBeNull()
      expect(saved().selectedRegions).toEqual(['pioneer-valley'])
    })

    it.each([
      ['signed out, then a page loaded signed in', signedOut, () => signedIn('u1')],
      ['signed in, then a page loaded signed out', () => signedIn('u1'), signedOut],
      ['one account, then a page loaded as another', () => signedIn('u1'), () => signedIn('u2')],
    ])('%s: the saved narrowing is not restored', (_name, before, after) => {
      narrowedBy(before)
      // A full page load: nothing in memory, only what the device stored
      store.clear()
      currentQuery = {}
      after()
      const f = useEventFilters()
      f.restore(onMap)
      f.persist(onMap)
      expect(f.filters.value.mapArea).toBeNull()
      expect(f.filters.value.selectedRegions).toEqual(['pioneer-valley'])
      expect(saved().mapArea).toBeNull()
    })

    it('a page loaded as someone else does not take a narrowing from its address either', () => {
      narrowedBy(signedOut)
      store.clear()
      currentQuery = { regions: 'pioneer-valley', mapBounds: '42.2,-72.7,42.4,-72.5' }
      signedIn('u1')
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value).toMatchObject({ selectedRegions: ['pioneer-valley'], mapArea: null })
    })

    it.each([
      ['signed out', signedOut],
      ['signed in', () => signedIn('u1')],
    ])('the same person, %s, keeps their narrowing across a reload', (_name, who) => {
      narrowedBy(who)
      store.clear()
      currentQuery = {}
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value.mapArea).toEqual(NOHO)
    })

    it('a device that has never noted who was signed in keeps what it has', () => {
      localStorage.setItem('eventFilters', JSON.stringify({ selectedRegions: ['pioneer-valley'], mapArea: { mapBounds: '42.2,-72.7,42.4,-72.5' } }))
      signedIn('u1')
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value.mapArea).toEqual(NOHO)
    })

    it('a page whose session is not known yet neither drops the narrowing nor notes anyone', () => {
      narrowedBy(() => signedIn('u1'))
      store.clear()
      currentQuery = {}
      signedOut()
      const waiting = session as { ready?: unknown }
      waiting.ready = ref(false)
      try {
        const f = useEventFilters()
        f.restore(onMap)
        expect(f.filters.value.mapArea).toEqual(NOHO)
        expect(localStorage.getItem('eventFiltersFor')).toBe('in:u1')
      } finally {
        delete waiting.ready
      }
    })

    it('a link opened by whoever is already signed in keeps its narrowing', () => {
      narrowedBy(() => signedIn('u1'))
      store.clear()
      currentQuery = { mapBounds: '41.6,-72.8,41.8,-72.6' }
      const f = useEventFilters()
      f.restore(onMap)
      expect(f.filters.value.mapArea).toEqual(HARTFORD)
    })
  })

  describe('"search all events"', () => {
    it('drops the map narrowing and the saved map view, keeping the search and the ticked places', () => {
      localStorage.setItem('mapBounds', '{}')
      const f = useEventFilters()
      f.restore(onMap)
      f.filters.value = { ...f.filters.value, searchQuery: 'jazz', selectedRegions: ['pioneer-valley'], selectedGenres: ['folk'] }
      f.onMapArea(NOHO, onMap)
      f.clearFiltersKeepSearch()
      expect(f.filters.value).toMatchObject({ searchQuery: 'jazz', selectedRegions: ['pioneer-valley'], selectedGenres: [], mapArea: null })
      expect(f.mapNarrows.value).toBe(false)
      expect(localStorage.getItem('mapBounds')).toBeNull()
    })
  })

  describe('a ticked venue and the map', () => {
    it('stays ticked when the map moves away from it, so clearing the map brings it back', () => {
      const f = useEventFilters()
      f.restore(onMap)
      f.setField('selectedVenueIds', ['v1'])
      f.onMapArea(HARTFORD, onMap)
      expect(f.filters.value.selectedVenueIds).toEqual(['v1'])
      expect(f.mapEmpty.value).toBe('venues-outside')
      expect(f.apiFilters.value.nowhere).toBe(true)
      f.clearMapNarrowing()
      expect(f.apiFilters.value.venueIds).toEqual(['v1'])
      expect(f.apiFilters.value.nowhere).toBeUndefined()
    })

    it('stays ticked when a radius leaves it out', () => {
      const f = useEventFilters()
      f.restore(onMap)
      f.setField('selectedVenueIds', ['v1'])
      f.onMapArea({ kind: 'near', lat: 41.7, lng: -72.7, miles: 5 }, onMap)
      expect(f.mapFilteredVenueIds.value).toEqual(['v2', 'v3'])
      expect(f.filters.value.selectedVenueIds).toEqual(['v1'])
    })

    it('one with no place on the map says so, since moving the map cannot bring it in', () => {
      const f = useEventFilters()
      f.restore(onMap)
      f.setField('selectedVenueIds', ['v4'])
      f.onMapArea(NOHO, onMap)
      expect(f.mapEmpty.value).toBe('venues-unmapped')
      expect(f.apiFilters.value.nowhere).toBe(true)
    })
  })

  describe('a map showing every venue', () => {
    it('lists them all: zooming out widens the list to what is in view, in every area', () => {
      const f = useEventFilters()
      f.restore(onMap)
      f.setField('selectedRegions', ['pioneer-valley'])
      const world = { kind: 'bounds' as const, south: -90, west: -180, north: 90, east: 180 }
      f.onMapArea(world, onMap)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1', 'v2', 'v3'])
      expect(f.apiFilters.value).toMatchObject({ mapBounds: '-90,-180,90,180', regions: undefined, venueIds: undefined })
    })

    it('is no narrowing when no venue has a place on the map at all', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.onMapArea(NOHO, [{ id: 'v1', slug: 'a' }])
      expect(f.mapNarrows.value).toBe(false)
      expect(f.mapFilteredVenueIds.value).toBeNull()
    })
  })
})
