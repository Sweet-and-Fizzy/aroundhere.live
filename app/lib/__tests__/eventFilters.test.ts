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
  serializeFilters,
  shareableQuery,
  toApiFilters,
  venuesWithinRadius,
  withLocationReset,
  withVenuePicked,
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
    expect(toApiFilters(defaultFilterState(), { mapFilteredVenueIds: null, favorites: noFavs }))
      .toMatchObject({ musicOnly: false, venueIds: undefined, q: undefined })
  })
  it('intersects selected venues with the map filter', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['a', 'b'] }
    expect(toApiFilters(state, { mapFilteredVenueIds: ['b', 'c'], favorites: noFavs }).venueIds).toEqual(['b'])
  })
  it('copies selected venues so later edits to the state do not change requested filters', () => {
    const state = { ...defaultFilterState(), selectedVenueIds: ['a'] }
    const api = toApiFilters(state, { mapFilteredVenueIds: null, favorites: noFavs })
    state.selectedVenueIds.push('b')
    expect(api.venueIds).toEqual(['a'])
  })
  it('sends recommended as myEvents', () => {
    const state = { ...defaultFilterState(), recommended: true, myEvents: 'going' }
    expect(toApiFilters(state, { mapFilteredVenueIds: null, favorites: noFavs }).myEvents).toBe('recommended')
  })
})

describe('toApiFilters with the "only from my" switches', () => {
  const none = { artists: [], venues: [], genres: [] }
  const someVenues = { artists: [], venues: [{ id: 'v1' }], genres: [] }
  const ctx = (favorites: typeof none | typeof someVenues, favoritesReady = true) => ({ mapFilteredVenueIds: null, favorites, favoritesReady })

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
    expect(toApiFilters(state, { mapFilteredVenueIds: null, favorites: none }).favoritesOnly).toBeUndefined()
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
  it('reads legacy myEvents=recommended', () => expect(parseFiltersFromQuery({ myEvents: 'recommended' })?.filters).toMatchObject({ recommended: true, myEvents: null }))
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

describe('venuesWithinRadius', () => {
  it('keeps venues inside the radius and skips ones without coordinates', () => {
    const venues = [
      { id: 'noho', latitude: 42.3251, longitude: -72.6412 },
      { id: 'boston', latitude: 42.3601, longitude: -71.0589 },
      { id: 'nowhere', latitude: null, longitude: null },
    ]
    expect(venuesWithinRadius(venues, { lat: 42.32, lng: -72.63 }, 10)).toEqual(['noho'])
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
    expect(shareableQuery({ ...defaultFilterState(), myEvents: 'going' }, venues))
      .toEqual({ query: {}, leftOutPersonal: true })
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
})
