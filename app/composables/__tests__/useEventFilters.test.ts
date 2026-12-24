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
const session = { loggedIn: ref(false) }
const favoritesLoaded = ref(false)
vi.stubGlobal('useFavorites', () => ({ favorites: ref({ artists: [], venues: [], genres: [] }), loaded: favoritesLoaded }))
vi.stubGlobal('useUserSession', () => session)
vi.stubGlobal('useCurrentRegion', () => ({ updateRegion: vi.fn() }))

const venues = [{ id: 'v1', slug: 'iron-horse' }]

beforeEach(() => {
  store.clear()
  localStorage.clear()
  currentQuery = {}
  session.loggedIn.value = false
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
    const { filters, mapFilteredVenueIds, resetFilters, persist } = useEventFilters()
    filters.value.selectedEventTypes = ['ALL_MUSIC']
    filters.value.selectedGenres = ['jazz']
    filters.value.selectedRegions = ['boston']
    mapFilteredVenueIds.value = ['v1']
    persist(venues)
    resetFilters()
    expect(filters.value).toEqual(defaultFilterState())
    expect(mapFilteredVenueIds.value).toBeNull()
    expect(localStorage.getItem('eventFilters')).toBeNull()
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
      const { filters, mapFilteredVenueIds, mapCenter, restore, resetLocation } = useEventFilters()
      restore(venues)
      filters.value = { ...filters.value, datePreset: 'weekend', selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'], selectedVenueIds: ['v1'] }
      mapFilteredVenueIds.value = ['v1']
      mapCenter.value = { lat: 42.3, lng: -72.6, radius: 10 }

      expect(resetLocation('boston')).toBe(true)

      const expected = { datePreset: 'weekend', selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] }
      expect(filters.value).toMatchObject(expected)
      expect(saved()).toMatchObject(expected)
      expect(mapFilteredVenueIds.value).toBeNull()
      expect(mapCenter.value).toBeNull()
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
      const { filters, mapFilteredVenueIds, restore, resetLocation } = useEventFilters()
      restore(venues)
      filters.value = { ...filters.value, selectedRegions: ['boston'] }
      mapFilteredVenueIds.value = ['v1']

      expect(resetLocation('boston')).toBe(true)
      expect(mapFilteredVenueIds.value).toBeNull()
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
      ['narrowed by the map', f => f.onMapCenterChanged({ lat: 42.3, lng: -72.6, radius: 10 }, [])],
      ['moved the map to show some of the venues', f => f.onMapVisibleVenues(['v1'], [{ id: 'v1', slug: 'a', latitude: 42, longitude: -72 }, { id: 'v2', slug: 'b', latitude: 41, longitude: -73 }])],
      ['cleared the map narrowing', f => f.clearMapFilter()],
      ['changed the home area', f => f.resetLocation('pioneer-valley')],
    ]

    it.each(acts)('%s: with no place left named the home area is still the default, until it has been selected once', (_name, act) => {
      const f = useEventFilters()
      f.restore(venues)
      act(f)
      f.filters.value = { ...f.filters.value, selectedRegions: [], selectedCities: [], selectedVenueIds: [] }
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

    it('a map narrowing the list as it opens narrows, but is not the person acting', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.onMapVisibleVenues(['v1'], [{ id: 'v1', slug: 'a', latitude: 42, longitude: -72 }, { id: 'v2', slug: 'b', latitude: 41, longitude: -73 }], false)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
    })

    it('a map narrowing the list to a radius as it settles narrows, but is not the person acting', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.onMapCenterChanged({ lat: 42, lng: -72, radius: 10 }, [{ id: 'v1', slug: 'a', latitude: 42, longitude: -72 }], false)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
      expect(f.resetLocation('pioneer-valley', true)).toBe(true)
    })

    it.each(acts)('%s: an automatic reset of the location does nothing', (_name, act) => {
      const f = useEventFilters()
      f.restore(venues)
      act(f)
      f.filters.value = { ...f.filters.value, selectedRegions: ['boston'], selectedCities: ['Cambridge'] }
      f.mapFilteredVenueIds.value = ['v1']
      const before = f.filters.value

      expect(f.resetLocation('pioneer-valley', true)).toBe(false)

      expect(f.filters.value).toBe(before)
      expect(f.mapFilteredVenueIds.value).toEqual(['v1'])
    })

    it('a map that shows nearly every venue, or only reports its view, does not count', () => {
      const f = useEventFilters()
      f.restore(venues)
      f.onMapVisibleVenues(['v1'], [{ id: 'v1', slug: 'a', latitude: 42, longitude: -72 }])
      f.onMapCenterChanged({ lat: 42.3, lng: -72.6, radius: 'view' }, [])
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
})
