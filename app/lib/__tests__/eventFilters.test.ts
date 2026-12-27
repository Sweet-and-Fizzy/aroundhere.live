import { describe, it, expect } from 'vitest'
import { CalendarDate } from '@internationalized/date'
import {
  DATE_PRESET_LABELS,
  defaultFilterState,
  eventTypesToApi,
  filtersToQuery,
  getDateRange,
  mergeFilterQuery,
  parseFiltersFromQuery,
  parseStoredFilters,
  savedEventsAddress,
  serializeFilters,
  shareableQuery,
  alongWith,
  mapEmptyReason,
  withTownRemoved,
  withVenueRemoved,
  toApiFilters,
  treeVenues,
  namesPlace,
  stillAlong,
  MAP_EMPTY_MESSAGES,
  FILTER_QUERY_KEYS,
  parseStoredFilters as parseSaved,
  serializeFilters as serialize,
  withListedRegions,
  withVenuesChecked,
  withLocationReset,
  withVenuePicked,
  withTownPicked,
  WHEN_LABELS,
} from '../eventFilters'

describe('eventTypesToApi', () => {
  it('treats no selection as all events', () => expect(eventTypesToApi([])).toEqual({ musicOnly: false }))
  it('uses only musicOnly for all music', () => expect(eventTypesToApi(['ALL_MUSIC'])).toEqual({ musicOnly: true }))
  it('uses nonMusicOnly for other events', () => expect(eventTypesToApi(['OTHER_EVENTS'])).toEqual({ nonMusicOnly: true }))
  it('treats both groups as all events', () => expect(eventTypesToApi(['ALL_MUSIC', 'OTHER_EVENTS'])).toEqual({ musicOnly: false }))
  it('expands a group mixed with a specific type', () => {
    expect(eventTypesToApi(['ALL_MUSIC', 'COMEDY'])).toEqual({ eventTypes: ['MUSIC', 'DJ', 'OPEN_MIC', 'KARAOKE', 'COMEDY'], musicOnly: false })
  })
  it('passes specific types through', () => expect(eventTypesToApi(['DJ'])).toEqual({ eventTypes: ['DJ'], musicOnly: false }))
})

describe('getDateRange', () => {
  const wed = new Date(2026, 9, 28, 15) // Wednesday
  it('today', () => expect(getDateRange('today', null, wed)).toEqual({ startDate: '2026-10-28', endDate: '2026-10-28' }))
  it('weekend from a weekday', () => expect(getDateRange('weekend', null, wed)).toEqual({ startDate: '2026-10-30', endDate: '2026-11-01' }))
  it('weekend on a Saturday starts today', () => expect(getDateRange('weekend', null, new Date(2026, 9, 31, 12))).toEqual({ startDate: '2026-10-31', endDate: '2026-11-01' }))
  it('week', () => expect(getDateRange('week', null, wed)).toEqual({ startDate: '2026-10-28', endDate: '2026-11-04' }))
  it('all has no end', () => expect(getDateRange('all', null, wed)).toEqual({ startDate: '2026-10-28', endDate: undefined }))
  it('custom is inclusive', () => {
    const range = { start: new CalendarDate(2026, 11, 2), end: new CalendarDate(2026, 11, 5) }
    expect(getDateRange('custom', range, wed)).toEqual({ startDate: '2026-11-02', endDate: '2026-11-05' })
  })
})

describe('toApiFilters', () => {
  const noFavs = { artists: [], venues: [], genres: [] }
  it('defaults to all upcoming events', () => {
    expect(toApiFilters(defaultFilterState(), { mapVenueIds: null, favorites: noFavs }))
      .toMatchObject({ musicOnly: false, venueIds: undefined, q: undefined })
  })
  it('does not send a search of only spaces, which the server refuses', () => {
    expect(toApiFilters({ ...defaultFilterState(), searchQuery: '  ' }, { mapVenueIds: null, favorites: noFavs }).q).toBeUndefined()
    expect(toApiFilters({ ...defaultFilterState(), searchQuery: ' jazz ' }, { mapVenueIds: null, favorites: noFavs }).q).toBe('jazz')
  })
  it('sends every ticked venue beside a map area: the server keeps the ones inside it', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['a', 'b'], mapArea: { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 } }
    expect(toApiFilters(state, { mapVenueIds: ['b', 'c'], favorites: noFavs })).toMatchObject({ venueIds: ['a', 'b'], mapBounds: '42,-73,43,-72' })
  })
  it('copies selected venues so later edits to the state do not change requested filters', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['a'] }
    const api = toApiFilters(state, { mapVenueIds: null, favorites: noFavs })
    state.selectedVenueIds.push('b')
    expect(api.venueIds).toEqual(['a'])
  })
  it('sends recommended as myEvents', () => {
    const state = { ...defaultFilterState(), recommended: true }
    expect(toApiFilters(state, { mapVenueIds: null, favorites: noFavs }).myEvents).toBe('recommended')
  })
  it('sends no myEvents without For you', () => {
    expect(toApiFilters(defaultFilterState(), { mapVenueIds: null, favorites: noFavs }).myEvents).toBeUndefined()
  })
})

describe('toApiFilters with the "only from my" switches', () => {
  const none = { artists: [], venues: [], genres: [] }
  const someVenues = { artists: [], venues: [{ id: 'v1' }], genres: [] }
  const ctx = (favorites: typeof none | typeof someVenues, favoritesReady = true) => ({ mapVenueIds: null, favorites, favoritesReady })

  it('asks for favorites only when a switch is on, even with nothing picked of that kind', () => {
    const state = { ...defaultFilterState(), filterByFavoriteArtists: true }
    const api = toApiFilters(state, ctx(none))
    expect(api.favoritesOnly).toBe(true)
    expect(api.favoriteArtistIds).toBeUndefined()
  })
  it('sends the picked favorites of the kinds switched on', () => {
    const state = { ...defaultFilterState(), filterByFavoriteArtists: true, filterByFavoriteVenues: true }
    expect(toApiFilters(state, ctx(someVenues))).toMatchObject({ favoritesOnly: true, favoriteVenueIds: ['v1'], favoriteArtistIds: undefined })
  })
  it('does not ask for favorites only with every switch off', () => {
    expect(toApiFilters(defaultFilterState(), ctx(someVenues)).favoritesOnly).toBeUndefined()
  })
  it('does not ask for favorites only until the favorites are known', () => {
    const state = { ...defaultFilterState(), filterByFavoriteArtists: true }
    expect(toApiFilters(state, ctx(none, false)).favoritesOnly).toBeUndefined()
    expect(toApiFilters(state, { mapVenueIds: null, favorites: none }).favoritesOnly).toBeUndefined()
  })
})

describe('DATE_PRESET_LABELS', () => {
  it('names the 7 and 30 day presets for what they cover', () => {
    expect(DATE_PRESET_LABELS.week).toBe('Next 7 Days')
    expect(DATE_PRESET_LABELS.month).toBe('Next 30 Days')
  })
})

describe('withVenuePicked', () => {
  const cityRegions = { Northampton: 'pioneer-valley', Pittsfield: 'berkshires' }
  it('keeps the selected area when the venue is in it', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
    expect(withVenuePicked(state, { id: 'v1', city: 'Northampton' }, cityRegions))
      .toMatchObject({ selectedVenueIds: ['v1'], selectedRegions: ['pioneer-valley'] })
  })
  it('adds the area of a venue picked from outside the selected ones', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
    expect(withVenuePicked(state, { id: 'v2', city: 'Pittsfield' }, cityRegions).selectedRegions)
      .toEqual(['pioneer-valley', 'berkshires'])
  })
  it('adds the town of a venue picked from outside the selected towns', () => {
    const state = { ...defaultFilterState(), selectedCities: ['Northampton'] }
    expect(withVenuePicked(state, { id: 'v2', city: 'Pittsfield' }, cityRegions).selectedCities)
      .toEqual(['Northampton', 'Pittsfield'])
  })
  it('leaves every area showing when none is selected', () => {
    expect(withVenuePicked(defaultFilterState(), { id: 'v2', city: 'Pittsfield' }, cityRegions))
      .toMatchObject({ selectedVenueIds: ['v2'], selectedRegions: [], selectedCities: [] })
  })
  it('does not add a venue twice or change the given state', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['v1'] }
    expect(withVenuePicked(state, { id: 'v1', city: 'Northampton' }, cityRegions).selectedVenueIds).toEqual(['v1'])
    withVenuePicked(state, { id: 'v2', city: 'Pittsfield' }, cityRegions)
    expect(state.selectedVenueIds).toEqual(['v1'])
  })
  it('keeps the area when the venue\'s town is unknown', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
    expect(withVenuePicked(state, { id: 'v3' }, cityRegions).selectedRegions).toEqual(['pioneer-valley'])
  })
})

describe('parseFiltersFromQuery', () => {
  it('returns null without filter keys', () => expect(parseFiltersFromQuery({ utm_source: 'x' })).toBeNull())
  it('reads venue slugs for later resolution', () => expect(parseFiltersFromQuery({ venues: 'iron-horse,parlor-room' })?.venueSlugs).toEqual(['iron-horse', 'parlor-room']))
  it('accepts legacy venueIds', () => expect(parseFiltersFromQuery({ venueIds: 'a,b' })?.filters.selectedVenueIds).toEqual(['a', 'b']))
  it('accepts legacy eventTypes', () => expect(parseFiltersFromQuery({ eventTypes: 'MUSIC,DJ' })?.filters.selectedEventTypes).toEqual(['MUSIC', 'DJ']))
  it('maps ALL_EVENTS to no selection', () => expect(parseFiltersFromQuery({ types: 'ALL_EVENTS' })?.filters.selectedEventTypes).toEqual([]))
  it('drops unknown event types', () => expect(parseFiltersFromQuery({ types: 'MUSIC,BOGUS' })?.filters.selectedEventTypes).toEqual(['MUSIC']))
  it('reads legacy myEvents=recommended', () => expect(parseFiltersFromQuery({ myEvents: 'recommended' })?.filters).toMatchObject({ recommended: true }))
  it('no longer reads saved events as a filter', () => {
    expect(parseFiltersFromQuery({ myEvents: 'going', date: 'today' })?.filters).toEqual({ datePreset: 'today' })
  })
  it('reads a custom range', () => {
    const f = parseFiltersFromQuery({ dateStart: '2026-11-02', dateEnd: '2026-11-05' })!.filters
    expect(f.datePreset).toBe('custom')
    expect(f.customDateRange?.start.toString()).toBe('2026-11-02')
  })
  it('ignores an invalid date preset', () => expect(parseFiltersFromQuery({ date: 'someday' })?.filters.datePreset).toBe('all'))
})

describe('parseStoredFilters', () => {
  it('returns null for missing or corrupt data', () => {
    expect(parseStoredFilters(null)).toBeNull()
    expect(parseStoredFilters('{not json')).toBeNull()
    expect(parseStoredFilters('"a string"')).toBeNull()
  })
  it('maps a sidebar-saved ALL_EVENTS to no selection', () => {
    expect(parseStoredFilters(JSON.stringify({ selectedEventTypes: ['ALL_EVENTS'], expandedSection: 'date' }))?.selectedEventTypes).toEqual([])
  })
  it('unwraps legacy label/value objects', () => {
    const raw = JSON.stringify({ selectedGenres: [{ label: 'Jazz', value: 'jazz' }], selectedEventTypes: [{ label: 'DJ', value: 'DJ' }] })
    expect(parseStoredFilters(raw)).toMatchObject({ selectedGenres: ['jazz'], selectedEventTypes: ['DJ'] })
  })
  it('round-trips through serializeFilters', () => {
    const state = { ...defaultFilterState(), searchQuery: 'jazz', datePreset: 'custom', customDateRange: { start: new CalendarDate(2026, 11, 2), end: new CalendarDate(2026, 11, 5) } }
    const parsed = parseStoredFilters(serializeFilters(state))!
    expect(parsed.searchQuery).toBe('jazz')
    expect(parsed.customDateRange?.end.toString()).toBe('2026-11-05')
  })
})

describe('filtersToQuery', () => {
  const venues = [{ id: 'v1', slug: 'iron-horse' }]
  it('writes nothing for defaults', () => expect(filtersToQuery(defaultFilterState(), venues)).toEqual({}))
  it('writes venue slugs and types', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['v1'], selectedEventTypes: ['ALL_MUSIC'] }
    expect(filtersToQuery(state, venues)).toEqual({ venues: 'iron-horse', types: 'ALL_MUSIC' })
  })
  it('writes a custom range without date=custom', () => {
    const state = { ...defaultFilterState(), datePreset: 'custom', customDateRange: { start: new CalendarDate(2026, 11, 2), end: new CalendarDate(2026, 11, 5) } }
    expect(filtersToQuery(state, venues)).toEqual({ dateStart: '2026-11-02', dateEnd: '2026-11-05' })
  })
})

describe('mergeFilterQuery', () => {
  it('keeps unrelated params and replaces filter params', () => {
    expect(mergeFilterQuery('?utm_source=mail&venueIds=a&q=old', { q: 'jazz' })).toBe('utm_source=mail&q=jazz')
  })
})

describe('shareableQuery', () => {
  const venues = [{ id: 'v1', slug: 'iron-horse' }]
  it('carries the filters that mean the same for anyone', () => {
    const state = { ...defaultFilterState(), searchQuery: 'jazz', datePreset: 'weekend', selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1'] }
    expect(shareableQuery(state, venues)).toEqual({
      query: { q: 'jazz', date: 'weekend', regions: 'pioneer-valley', venues: 'iron-horse' },
      leftOutPersonal: false,
    })
  })
  it('leaves out For you and saved-show filters and says so', () => {
    expect(shareableQuery({ ...defaultFilterState(), recommended: true, datePreset: 'today' }, venues))
      .toEqual({ query: { date: 'today' }, leftOutPersonal: true })
  })
  it('says so when an "only from my" switch was on', () => {
    expect(shareableQuery({ ...defaultFilterState(), filterByFavoriteGenres: true }, venues).leftOutPersonal).toBe(true)
  })
})

describe('withLocationReset', () => {
  it('shows that area alone and clears towns and venues', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['Northampton'], selectedVenueIds: ['v1'] }
    expect(withLocationReset(state, 'boston')).toMatchObject({ selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
  })
  it('clears a town ticked with no area named', () => {
    const state = { ...defaultFilterState(), selectedCities: ['Northampton'] }
    expect(withLocationReset(state, 'boston')).toEqual({ ...defaultFilterState(), selectedRegions: ['boston'] })
  })
  it('clears towns and venues even when the area is the one already named', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['boston'], selectedCities: ['Cambridge'], selectedVenueIds: ['v9'] }
    expect(withLocationReset(state, 'boston')).toMatchObject({ selectedRegions: ['boston'], selectedCities: [], selectedVenueIds: [] })
  })
  it('keeps dates, kinds, genres, the search and the personal filters', () => {
    const state = {
      ...defaultFilterState(),
      searchQuery: 'jazz',
      datePreset: 'weekend',
      selectedGenres: ['folk'],
      selectedEventTypes: ['COMEDY'],
      recommended: true,
      filterByFavoriteArtists: true,
      selectedRegions: ['pioneer-valley'],
    }
    expect(withLocationReset(state, 'boston')).toEqual({ ...state, selectedRegions: ['boston'] })
  })
  it('returns the same state when the location is already exactly that area', () => {
    const state = { ...defaultFilterState(), datePreset: 'today', selectedRegions: ['boston'] }
    expect(withLocationReset(state, 'boston')).toBe(state)
  })
  it('does not change the given state', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1'] }
    withLocationReset(state, 'boston')
    expect(state).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1'] })
  })
  it('clears a map narrowing, even when the area is the one already named', () => {
    const mapArea = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }
    const state = { ...defaultFilterState(), selectedRegions: ['boston'], mapArea }
    expect(withLocationReset(state, 'boston')).toEqual({ ...defaultFilterState(), selectedRegions: ['boston'] })
  })
  it('leaves a map narrowing when asked to: a reset nobody chose changes the area under it', () => {
    const mapArea = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'], selectedCities: ['Amherst'], mapArea }
    expect(withLocationReset(state, 'boston', true)).toEqual({ ...defaultFilterState(), selectedRegions: ['boston'], mapArea })
    const already = { ...defaultFilterState(), selectedRegions: ['boston'], mapArea }
    expect(withLocationReset(already, 'boston', true)).toBe(already)
  })
})

describe('withListedRegions', () => {
  const listed = ['pioneer-valley', 'in-the-berkshires']

  it('returns the same state when every area named is in the list', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['in-the-berkshires'], selectedCities: ['Lenox'] }
    expect(withListedRegions(state, listed)).toBe(state)
  })
  it('returns the same state when no area is named', () => {
    const state = { ...defaultFilterState(), selectedCities: ['Lenox'] }
    expect(withListedRegions(state, listed)).toBe(state)
  })
  it('drops an area the list does not have, keeping the other filters', () => {
    const state = { ...defaultFilterState(), datePreset: 'weekend', selectedGenres: ['folk'], selectedRegions: ['berkshires'] }
    expect(withListedRegions(state, listed)).toEqual({ ...state, selectedRegions: [] })
  })
  it('keeps the listed areas of a mix, and the towns and venues with them', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['nyc', 'in-the-berkshires', 'nope'], selectedCities: ['Lenox'], selectedVenueIds: ['v1'] }
    expect(withListedRegions(state, listed)).toEqual({ ...state, selectedRegions: ['in-the-berkshires'] })
  })
  it('drops the towns that came with areas of which none is listed', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['nyc'], selectedCities: ['Brooklyn'] }
    expect(withListedRegions(state, listed)).toEqual({ ...state, selectedRegions: [], selectedCities: [] })
  })
  it('leaves the place to a venue named beside them', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['berkshires'], selectedCities: ['Lenox'], selectedVenueIds: ['v1'] }
    expect(withListedRegions(state, listed)).toEqual({ ...state, selectedRegions: [], selectedCities: [] })
  })
  it('treats the group of venues with no area like any other: kept only when the list has it', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['other'] }
    expect(withListedRegions(state, [...listed, 'other'])).toBe(state)
    expect(withListedRegions(state, listed)).toEqual({ ...state, selectedRegions: [] })
  })
  it('keeps the towns when told they are the person\'s own picks', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['nyc'], selectedCities: ['Lenox'] }
    expect(withListedRegions(state, listed, true)).toEqual({ ...state, selectedRegions: [] })
  })
})

describe('withVenuesChecked', () => {
  const known = ['v1', 'v2']

  it('returns the same state when every venue named is one this visitor has', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['v2'] }
    expect(withVenuesChecked(state, known)).toBe(state)
  })
  it('drops venues that are not among theirs and keeps the rest, and everything else', () => {
    const state = { ...defaultFilterState(), datePreset: 'weekend', selectedRegions: ['berkshires'], selectedCities: ['Lenox'], selectedVenueIds: ['nope', 'v1'] }
    expect(withVenuesChecked(state, known)).toEqual({ ...state, selectedVenueIds: ['v1'] })
  })
  it('leaves no place named when the only venue named was not theirs', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['nope'] }
    expect(withVenuesChecked(state, known)).toEqual(defaultFilterState())
  })
})

describe('namesPlace', () => {
  it('is false when no area, town or venue is named', () => {
    expect(namesPlace(defaultFilterState())).toBe(false)
  })
  it('is true for an area, a town or a venue', () => {
    expect(namesPlace({ ...defaultFilterState(), selectedRegions: ['berkshires'] })).toBe(true)
    expect(namesPlace({ ...defaultFilterState(), selectedCities: ['Lenox'] })).toBe(true)
    expect(namesPlace({ ...defaultFilterState(), selectedVenueIds: ['v1'] })).toBe(true)
  })
})

describe('WHEN_LABELS', () => {
  it('names all seven choices for what they do', () => {
    expect(['all', 'today', 'tomorrow', 'weekend', 'week', 'month', 'custom'].map(p => WHEN_LABELS[p]))
      .toEqual(['All dates', 'Today', 'Tomorrow', 'This weekend', 'Next 7 days', 'Next 30 days', 'Pick dates'])
  })
})

describe('withTownPicked', () => {
  const cityRegions = { Northampton: 'pioneer-valley', Pittsfield: 'berkshires' }
  it('keeps the selected area when the town is in it', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
    expect(withTownPicked(state, 'Northampton', cityRegions))
      .toMatchObject({ selectedCities: ['Northampton'], selectedRegions: ['pioneer-valley'] })
  })
  it('adds the area of a town picked from outside the selected ones, so it is not hidden', () => {
    const state = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
    expect(withTownPicked(state, 'Pittsfield', cityRegions))
      .toMatchObject({ selectedCities: ['Pittsfield'], selectedRegions: ['pioneer-valley', 'berkshires'] })
  })
  it('leaves every area showing when none is selected', () => {
    expect(withTownPicked(defaultFilterState(), 'Pittsfield', cityRegions))
      .toMatchObject({ selectedCities: ['Pittsfield'], selectedRegions: [] })
  })
  it('does not add a town twice or change the given state', () => {
    const state = { ...defaultFilterState(), selectedCities: ['Northampton'] }
    expect(withTownPicked(state, 'Northampton', cityRegions)).toBe(state)
    withTownPicked(state, 'Pittsfield', cityRegions)
    expect(state.selectedCities).toEqual(['Northampton'])
  })
  it('keeps venues already picked', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['v1'] }
    expect(withTownPicked(state, 'Pittsfield', cityRegions).selectedVenueIds).toEqual(['v1'])
  })
})

describe('toApiFilters while the map is narrowing the list', () => {
  const noFavs = { artists: [], venues: [], genres: [] }
  const bounds = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }
  const near = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }
  const ticked = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'] }
  const ask = (state: ReturnType<typeof defaultFilterState>, mapVenueIds: string[] | null, unmappedVenueIds: string[] = []) =>
    toApiFilters(state, { mapVenueIds, unmappedVenueIds, favorites: noFavs })

  it('asks for the map area itself and not the ticked areas or towns: the map is the place', () => {
    const api = ask({ ...ticked, mapArea: bounds }, ['h1', 'h2'])
    expect(api).toMatchObject({ mapBounds: '42,-73,43,-72', regions: undefined, cities: undefined, venueIds: undefined })
    expect(api.mapNear).toBeUndefined()
  })

  it('asks for a radius as its centre and distance', () => {
    const api = ask({ ...ticked, mapArea: near }, ['h1'])
    expect(api).toMatchObject({ mapNear: '42.3,-72.6,10', regions: undefined, cities: undefined })
    expect(api.mapBounds).toBeUndefined()
  })

  it('never sends the venues inside the area: the request is the same size however many there are', () => {
    const many = Array.from({ length: 500 }, (_, i) => `venue-${i}`)
    const api = ask({ ...ticked, mapArea: bounds }, many)
    expect(api.venueIds).toBeUndefined()
    expect(JSON.stringify(api)).not.toContain('venue-1')
  })

  it('leaves the ticks themselves alone, so they apply again once the map is cleared', () => {
    const state = { ...ticked, mapArea: bounds }
    ask(state, ['h1'])
    expect(state.selectedRegions).toEqual(['pioneer-valley'])
    expect(state.selectedCities).toEqual(['Northampton'])
    const cleared = ask({ ...state, mapArea: null }, null)
    expect(cleared).toMatchObject({ regions: ['pioneer-valley'], cities: ['Northampton'], venueIds: undefined })
    expect(cleared.mapBounds).toBeUndefined()
  })

  it('lists nothing when the map holds no venues, rather than everything', () => {
    expect(ask({ ...ticked, mapArea: bounds }, [])).toMatchObject({ nowhere: true, regions: undefined, cities: undefined })
  })

  it('lists nothing when none of the ticked venues is in the map', () => {
    expect(ask({ ...ticked, mapArea: bounds, selectedVenueIds: ['a'] }, ['b', 'c'])).toMatchObject({ nowhere: true })
  })

  it('is not nowhere while the map has venues, or with no map narrowing at all', () => {
    expect(ask({ ...ticked, mapArea: bounds }, ['h1']).nowhere).toBeUndefined()
    expect(ask(ticked, null).nowhere).toBeUndefined()
    expect(ask({ ...ticked, mapArea: bounds, selectedVenueIds: ['b'] }, ['b', 'c']).nowhere).toBeUndefined()
    expect(ask(defaultFilterState(), null).nowhere).toBeUndefined()
  })

  it('says the map narrows, so a request that lost its map area can be refused', () => {
    expect(ask({ ...ticked, mapArea: bounds }, ['h1']).mapNarrows).toBe(true)
    expect(ask({ ...ticked, mapArea: near }, null).mapNarrows).toBe(true)
    expect(ask(ticked, null).mapNarrows).toBeUndefined()
  })

  it('asks the server while the venues inside the area are not known yet', () => {
    const api = ask({ ...ticked, mapArea: bounds }, null)
    expect(api.nowhere).toBeUndefined()
    expect(api.mapBounds).toBe('42,-73,43,-72')
  })
})

describe('why a map narrowing leaves the list empty', () => {
  const mapArea = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }
  const narrowed = { ...defaultFilterState(), mapArea }

  it('is nothing to explain without a map narrowing, or while it has venues to list', () => {
    expect(mapEmptyReason(defaultFilterState(), null)).toBeNull()
    expect(mapEmptyReason(defaultFilterState(), [])).toBeNull()
    expect(mapEmptyReason(narrowed, null)).toBeNull()
    expect(mapEmptyReason(narrowed, ['a'])).toBeNull()
    expect(mapEmptyReason({ ...narrowed, selectedVenueIds: ['a'] }, ['a', 'b'])).toBeNull()
  })

  it('is that this part of the map has no venues', () => {
    expect(mapEmptyReason(narrowed, [])).toBe('empty-map')
    expect(mapEmptyReason({ ...narrowed, selectedVenueIds: ['a'] }, [])).toBe('empty-map')
  })

  it('is that the ticked venues are outside it', () => {
    expect(mapEmptyReason({ ...narrowed, selectedVenueIds: ['a'] }, ['b'])).toBe('venues-outside')
    expect(mapEmptyReason({ ...narrowed, selectedVenueIds: ['a', 'x'] }, ['b'], ['x'])).toBe('venues-outside')
  })

  it('is that the ticked venues have no place on a map, where moving it cannot help', () => {
    expect(mapEmptyReason({ ...narrowed, selectedVenueIds: ['x'] }, ['b'], ['x'])).toBe('venues-unmapped')
    expect(MAP_EMPTY_MESSAGES['venues-unmapped']).toBe('The venues you picked cannot be shown on the map. Clear the map to list them.')
    expect(MAP_EMPTY_MESSAGES['venues-unmapped']).not.toMatch(/Move the map/)
  })
})

describe('the map area in the address and the saved filters', () => {
  const bounds = { kind: 'bounds' as const, south: 42.1, west: -73.5, north: 42.9, east: -72.1 }
  const near = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }

  it('goes in the address under the names the server reads, one parameter', () => {
    expect(filtersToQuery({ ...defaultFilterState(), mapArea: bounds }, [])).toEqual({ mapBounds: '42.1,-73.5,42.9,-72.1' })
    expect(filtersToQuery({ ...defaultFilterState(), mapArea: near }, [])).toEqual({ mapNear: '42.3,-72.6,10' })
    expect(filtersToQuery(defaultFilterState(), [])).toEqual({})
  })

  it('is read back from the address', () => {
    expect(parseFiltersFromQuery({ mapBounds: '42.1,-73.5,42.9,-72.1' })?.filters).toEqual({ mapArea: bounds })
    expect(parseFiltersFromQuery({ mapNear: '42.3,-72.6,10', regions: 'pioneer-valley' })?.filters).toEqual({ mapArea: near, selectedRegions: ['pioneer-valley'] })
  })

  it.each([
    [{ mapBounds: 'nonsense' }],
    [{ mapBounds: '42.9,-73.5,42.1,-72.1' }],
    [{ mapBounds: '42.1,-73.5,42.9,-72.1', mapNear: '42.3,-72.6,10' }],
    [{ mapBounds: ['42.1,-73.5,42.9,-72.1', '1,1,2,2'] }],
    [{ mapNear: '42.3,-72.6,1000' }],
  ])('a malformed one in the address is no map area: %j', (query) => {
    expect(parseFiltersFromQuery(query)?.filters.mapArea).toBeUndefined()
  })

  it('is one of the filter parameters, so clearing it takes it out of the address', () => {
    expect(FILTER_QUERY_KEYS).toContain('mapBounds')
    expect(FILTER_QUERY_KEYS).toContain('mapNear')
    expect(mergeFilterQuery('?mapBounds=42.1,-73.5,42.9,-72.1&utm_source=x', {})).toBe('utm_source=x')
    expect(mergeFilterQuery('?mapNear=42.3,-72.6,10', { regions: 'pioneer-valley' })).toBe('regions=pioneer-valley')
  })

  it('is saved and restored with the other filters', () => {
    for (const mapArea of [bounds, near, null]) {
      expect(parseSaved(serialize({ ...defaultFilterState(), mapArea }))?.mapArea).toEqual(mapArea)
    }
  })

  it('a malformed one in the saved filters is no map area, and old saves have none', () => {
    expect(parseSaved(JSON.stringify({ mapArea: { mapBounds: 'nonsense' } }))?.mapArea).toBeNull()
    expect(parseSaved(JSON.stringify({ mapArea: 'everywhere' }))?.mapArea).toBeNull()
    expect(parseSaved(JSON.stringify({ mapArea: { mapBounds: '42.1,-73.5,42.9,-72.1', mapNear: '42.3,-72.6,10' } }))?.mapArea).toBeNull()
    expect(parseSaved(JSON.stringify({ selectedRegions: ['pioneer-valley'] }))?.mapArea).toBeNull()
  })

  it('is in a link to hand to someone else', () => {
    expect(shareableQuery({ ...defaultFilterState(), mapArea: near, recommended: true }, [])).toEqual({ query: { mapNear: '42.3,-72.6,10' }, leftOutPersonal: true })
  })
})

describe('the venues the Where tree shows', () => {
  const venues = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const counts = { a: 3, b: 0, c: 2 }

  it('are those with events under the filters', () => {
    expect(treeVenues(venues, counts, null).map(v => v.id)).toEqual(['a', 'c'])
  })

  it('are only the map\'s while the map is narrowing the list, so the tree agrees with it', () => {
    expect(treeVenues(venues, counts, ['c', 'b']).map(v => v.id)).toEqual(['c'])
    expect(treeVenues(venues, counts, [])).toEqual([])
  })
})

describe('taking back a place the search picked', () => {
  const cityRegions = { 'Northampton': 'pioneer-valley', 'Holyoke': 'pioneer-valley', 'North Adams': 'berkshires', 'Lenox': 'berkshires' }
  const venueCities: Record<string, string> = { v1: 'Northampton', v2: 'North Adams', v3: 'Lenox' }
  const places = { cityRegions, venueCity: (id: string) => venueCities[id] }
  const home = { ...defaultFilterState(), selectedRegions: ['pioneer-valley'] }
  const none = { regions: [], cities: [] }

  it('notes the area a town pick brought along, and not the town itself', () => {
    const after = withTownPicked(home, 'North Adams', cityRegions)
    expect(alongWith(home, after, none, 'North Adams')).toEqual({ regions: ['berkshires'], cities: [] })
  })

  it('notes the town and the area a venue pick brought along', () => {
    const before = { ...home, selectedCities: ['Northampton'] }
    const after = withVenuePicked(before, { id: 'v2', city: 'North Adams' }, cityRegions)
    expect(alongWith(before, after, none)).toEqual({ regions: ['berkshires'], cities: ['North Adams'] })
  })

  it('notes nothing for a pick inside what is already chosen, and keeps what was noted before', () => {
    const after = withTownPicked(home, 'Holyoke', cityRegions)
    expect(alongWith(home, after, { regions: ['berkshires'], cities: [] }, 'Holyoke')).toEqual({ regions: ['berkshires'], cities: [] })
  })

  it('removing the town ends where it started: the area that came with it goes too', () => {
    const picked = withTownPicked(home, 'North Adams', cityRegions)
    const back = withTownRemoved(picked, 'North Adams', places, { regions: ['berkshires'], cities: [] })
    expect(back.selectedRegions).toEqual(['pioneer-valley'])
    expect(back.selectedCities).toEqual([])
  })

  it('keeps an area the person ticked themselves', () => {
    const state = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['North Adams'] }
    expect(withTownRemoved(state, 'North Adams', places, none).selectedRegions).toEqual(['pioneer-valley', 'berkshires'])
  })

  it('keeps an area that came along while another town or venue there still needs it', () => {
    const brought = { regions: ['berkshires'], cities: [] }
    const twoTowns = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['North Adams', 'Lenox'] }
    expect(withTownRemoved(twoTowns, 'North Adams', places, brought).selectedRegions).toEqual(['pioneer-valley', 'berkshires'])
    const townAndVenue = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['North Adams'], selectedVenueIds: ['v3'] }
    expect(withTownRemoved(townAndVenue, 'North Adams', places, brought).selectedRegions).toEqual(['pioneer-valley', 'berkshires'])
  })

  it('removing a venue takes the town and the area that came with it', () => {
    const state = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['Northampton', 'North Adams'], selectedVenueIds: ['v2'] }
    const back = withVenueRemoved(state, 'v2', places, { regions: ['berkshires'], cities: ['North Adams'] })
    expect(back).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'], selectedVenueIds: [] })
  })

  it('removing a venue takes an area that came with it when no town did', () => {
    const state = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedVenueIds: ['v2'] }
    expect(withVenueRemoved(state, 'v2', places, { regions: ['berkshires'], cities: [] }).selectedRegions).toEqual(['pioneer-valley'])
  })

  it('removing a venue keeps a town the person picked, and one another picked venue is in', () => {
    const own = { ...home, selectedCities: ['Northampton'], selectedVenueIds: ['v1'] }
    expect(withVenueRemoved(own, 'v1', places, none).selectedCities).toEqual(['Northampton'])
    const shared = { ...home, selectedCities: ['Holyoke', 'Northampton'], selectedVenueIds: ['v1', 'v1b'] }
    const sharedPlaces = { cityRegions, venueCity: (id: string) => ({ v1: 'Northampton', v1b: 'Northampton' } as Record<string, string>)[id] }
    expect(withVenueRemoved(shared, 'v1', sharedPlaces, { regions: [], cities: ['Northampton'] }).selectedCities).toEqual(['Holyoke', 'Northampton'])
  })

  it('just removes a venue or town nothing came along with', () => {
    const state = { ...home, selectedVenueIds: ['v1', 'v2'] }
    expect(withVenueRemoved(state, 'v1', places, none)).toMatchObject({ selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v2'] })
  })

  it('forgets what came along once it has been removed', () => {
    const brought = { regions: ['berkshires'], cities: ['North Adams'] }
    const stillThere = { ...home, selectedRegions: ['pioneer-valley', 'berkshires'], selectedCities: ['North Adams'] }
    expect(stillAlong(brought, stillThere)).toBe(brought)
    expect(stillAlong(brought, { ...home, selectedRegions: ['pioneer-valley', 'berkshires'] })).toEqual({ regions: ['berkshires'], cities: [] })
    expect(stillAlong(brought, home)).toEqual(none)
  })

  it('a town picked by name is the person\'s own, even one a venue brought along before', () => {
    // The Drake brought Amherst; then Amherst is picked from the search while its chip shows
    const before = { ...home, selectedCities: ['Northampton', 'Amherst'], selectedVenueIds: ['drake'] }
    const after = withTownPicked(before, 'Amherst', cityRegions)
    expect(alongWith(before, after, { regions: [], cities: ['Amherst'] }, 'Amherst')).toEqual(none)
  })

  it('picking a venue, removing it, picking its town by name and the venue again leaves the town when the venue goes', () => {
    const drakePlaces = { cityRegions: { ...cityRegions, Amherst: 'pioneer-valley' }, venueCity: (id: string) => (id === 'drake' ? 'Amherst' : venueCities[id]) }
    const drake = { id: 'drake', city: 'Amherst' }
    let state = { ...home, selectedCities: ['Northampton'] }
    let brought: { regions: string[], cities: string[] } = none
    const step = (next: typeof state, pickedTown?: string) => {
      brought = stillAlong(alongWith(state, next, brought, pickedTown), next)
      state = next
    }
    step(withVenuePicked(state, drake, drakePlaces.cityRegions))
    expect(brought.cities).toEqual(['Amherst'])
    step(withVenueRemoved(state, 'drake', drakePlaces, brought))
    expect(state.selectedCities).toEqual(['Northampton'])
    expect(brought).toEqual(none)
    step(withTownPicked(state, 'Amherst', drakePlaces.cityRegions), 'Amherst')
    step(withVenuePicked(state, drake, drakePlaces.cityRegions))
    step(withVenueRemoved(state, 'drake', drakePlaces, brought))
    expect(state.selectedCities).toEqual(['Northampton', 'Amherst'])
  })
})

describe('savedEventsAddress', () => {
  it('sends old saved-events links to the Saved events page, keeping which ones', () => {
    expect(savedEventsAddress({ myEvents: 'going' })).toBe('/account/saved?show=going')
    expect(savedEventsAddress({ myEvents: 'interested' })).toBe('/account/saved?show=interested')
    expect(savedEventsAddress({ myEvents: 'all' })).toBe('/account/saved')
  })

  it('leaves For you and every other link on the home page', () => {
    expect(savedEventsAddress({ myEvents: 'recommended' })).toBeNull()
    expect(savedEventsAddress({ myEvents: 'nonsense' })).toBeNull()
    for (const inherited of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(savedEventsAddress({ myEvents: inherited })).toBeNull()
    }
    expect(savedEventsAddress({ date: 'today' })).toBeNull()
  })
})

describe('the filter state', () => {
  it('has no saved-events filter', () => {
    expect(defaultFilterState()).not.toHaveProperty('myEvents')
  })

  it('drops a saved-events filter stored before it moved to its own page', () => {
    expect(parseStoredFilters(JSON.stringify({ myEvents: 'going', datePreset: 'week' }))).not.toHaveProperty('myEvents')
  })
})
