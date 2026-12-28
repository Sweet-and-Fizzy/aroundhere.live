import { describe, it, expect } from 'vitest'
import { parseEventListQuery, eventFilterConditions, favoritesNeedAccountArea, upcomingListedEvents, type EventListFilters } from '../event-query'

const NOT_PRIVATE = { OR: [{ eventType: { not: 'PRIVATE' } }, { eventType: null }] }

function filters(overrides: Partial<EventListFilters> = {}): EventListFilters {
  return {
    startDate: new Date('2026-10-28T04:00:00Z'),
    musicOnly: true,
    nonMusicOnly: false,
    ...overrides,
  }
}

describe('parseEventListQuery', () => {
  it('parses dates in the given timezone', () => {
    const parsed = parseEventListQuery({ startDate: '2026-11-01', endDate: '2026-11-02' }, 'America/New_York')
    expect(parsed.startDate.toISOString()).toBe('2026-11-01T04:00:00.000Z')
    expect(parsed.endDate?.toISOString()).toBe('2026-11-03T04:59:59.999Z')
  })

  it('defaults to music only, and reads lists and flags', () => {
    expect(parseEventListQuery({}, 'America/New_York')).toMatchObject({ musicOnly: true, nonMusicOnly: false })
    const parsed = parseEventListQuery({
      musicOnly: 'false',
      nonMusicOnly: 'true',
      regions: 'pioneer-valley,berkshires',
      venueIds: 'a,b',
      favoriteGenres: 'jazz',
      favoritesOnly: 'true',
    }, 'America/New_York')
    expect(parsed).toMatchObject({
      musicOnly: false,
      nonMusicOnly: true,
      regions: ['pioneer-valley', 'berkshires'],
      venueIds: ['a', 'b'],
      favoriteGenres: ['jazz'],
      favoritesOnly: true,
    })
  })
})

describe('eventFilterConditions', () => {
  it('limits to music by default and excludes private events', () => {
    const conditions = eventFilterConditions(filters())
    expect(conditions).toContainEqual({ isMusic: true, ...NOT_PRIVATE })
  })

  it('limits to non-music events when asked', () => {
    const conditions = eventFilterConditions(filters({ musicOnly: false, nonMusicOnly: true }))
    expect(conditions).toContainEqual({ isMusic: false, ...NOT_PRIVATE })
  })

  it('shows all classified events when music only is off', () => {
    const conditions = eventFilterConditions(filters({ musicOnly: false }))
    expect(conditions).toContainEqual({ isMusic: { not: null }, ...NOT_PRIVATE })
  })

  it('lets specific event types replace the music filter', () => {
    const conditions = eventFilterConditions(filters({ eventTypes: ['DJ', 'COMEDY'] }))
    expect(conditions).toContainEqual({ eventType: { in: ['DJ', 'COMEDY'] } })
    expect(conditions.some(c => 'isMusic' in c)).toBe(false)
  })

  it('applies regions, venues, genres and cities', () => {
    const conditions = eventFilterConditions(filters({
      regionIds: ['r1'],
      venueIds: ['v1'],
      genres: ['Jazz'],
      cities: ['Northampton'],
    }))
    expect(conditions).toContainEqual({ regionId: { in: ['r1'] } })
    expect(conditions).toContainEqual({ venueId: { in: ['v1'] } })
    expect(conditions).toContainEqual({ canonicalGenres: { hasSome: ['jazz'] } })
    expect(conditions).toContainEqual({ venue: { city: { in: ['Northampton'] } } })
  })

  it('matches any favorite', () => {
    const conditions = eventFilterConditions(filters({ favoriteVenueIds: ['v1'], favoriteGenres: ['Folk'], accountAreaIds: ['pv'] }))
    expect(conditions).toContainEqual({
      OR: [{ venueId: { in: ['v1'] } }, { regionId: { in: ['pv'] }, canonicalGenres: { hasSome: ['folk'] } }],
    })
  })

  it('matches nothing when only favorites are wanted and none are given', () => {
    expect(eventFilterConditions(filters({ favoritesOnly: true }))).toContainEqual({ id: { in: [] } })
  })

  it('does not add the match-nothing condition when a favorite is given', () => {
    expect(eventFilterConditions(filters({ favoritesOnly: true, favoriteVenueIds: ['v1'] }))).not.toContainEqual({ id: { in: [] } })
  })

  it('leaves out the counted facet', () => {
    const all = filters({
      musicOnly: false,
      nonMusicOnly: true,
      regionIds: ['r1'],
      venueIds: ['v1'],
      genres: ['jazz'],
      cities: ['Northampton'],
    })

    const venue = eventFilterConditions(all, 'venue')
    expect(venue).not.toContainEqual({ venueId: { in: ['v1'] } })
    expect(venue).toContainEqual({ regionId: { in: ['r1'] } })

    expect(eventFilterConditions(all, 'genre')).not.toContainEqual({ canonicalGenres: { hasSome: ['jazz'] } })

    // Type counts cover every classified event, so each type shows what picking it would give
    const type = eventFilterConditions(all, 'type')
    expect(type).toContainEqual({ isMusic: { not: null }, ...NOT_PRIVATE })
    expect(type).not.toContainEqual({ isMusic: false, ...NOT_PRIVATE })

    // Cities and regions share the location picker, so city counts ignore both
    const city = eventFilterConditions(all, 'city')
    expect(city).not.toContainEqual({ venue: { city: { in: ['Northampton'] } } })
    expect(city).not.toContainEqual({ regionId: { in: ['r1'] } })
  })
})

describe('hidden regions in the events list', () => {
  const PUBLIC_REGIONS = { region: { isPublic: true } }

  it('leaves out events in hidden regions unless told otherwise', () => {
    expect(eventFilterConditions(filters())).toContainEqual(PUBLIC_REGIONS)
    expect(eventFilterConditions(filters({ regionIds: ['hidden-region'] }))).toContainEqual(PUBLIC_REGIONS)
    expect(eventFilterConditions(filters({ venueId: 'v1' }))).toContainEqual(PUBLIC_REGIONS)
  })

  it.each(['venue', 'genre', 'type', 'city'] as const)('leaves them out of the %s counts too', (facet) => {
    expect(eventFilterConditions(filters(), facet)).toContainEqual(PUBLIC_REGIONS)
  })

  it('includes them for someone allowed to see hidden regions', () => {
    expect(eventFilterConditions(filters({ includeHidden: true }))).not.toContainEqual(PUBLIC_REGIONS)
  })

  it('cannot be switched on from the address', () => {
    const parsed = parseEventListQuery({ includeHidden: 'true' }, 'America/New_York')
    expect(parsed.includeHidden).toBeUndefined()
    expect(eventFilterConditions(parsed)).toContainEqual(PUBLIC_REGIONS)
  })
})

describe('favorite artists and genres keep to an area', () => {
  const artists = { eventArtists: { some: { artistId: { in: ['a1'] } } } }
  const genres = { canonicalGenres: { hasSome: ['folk'] } }
  const wanted = { favoriteArtistIds: ['a1'], favoriteGenres: ['Folk'], favoriteVenueIds: ['v1'] }

  function favoritesOf(overrides: Partial<EventListFilters>) {
    const or = eventFilterConditions(filters({ ...wanted, ...overrides })).find(c => 'OR' in c && Array.isArray(c.OR) && c.OR.some(o => 'venueId' in o))
    return or?.OR
  }

  it("uses the account's area when the page names no region", () => {
    expect(favoritesOf({ accountAreaIds: ['pv'] })).toEqual([
      { regionId: { in: ['pv'] }, ...artists },
      { venueId: { in: ['v1'] } },
      { regionId: { in: ['pv'] }, ...genres },
    ])
  })

  it('uses every area the account follows', () => {
    expect(favoritesOf({ accountAreaIds: ['pv', 'boston'] })?.[0]).toEqual({ regionId: { in: ['pv', 'boston'] }, ...artists })
  })

  it('matches no artist or genre, only favorite venues, with no region on the page and no account area', () => {
    const nowhere = { regionId: { in: [] } }
    expect(favoritesOf({})).toEqual([{ ...nowhere, ...artists }, { venueId: { in: ['v1'] } }, { ...nowhere, ...genres }])
    expect(favoritesOf({ accountAreaIds: [] })).toEqual([{ ...nowhere, ...artists }, { venueId: { in: ['v1'] } }, { ...nowhere, ...genres }])
  })

  it('leaves it to the regions on the page when there are any', () => {
    expect(favoritesOf({ regionIds: ['ct'], accountAreaIds: ['pv'] })).toEqual([artists, { venueId: { in: ['v1'] } }, genres])
    expect(eventFilterConditions(filters({ ...wanted, regionIds: ['ct'], accountAreaIds: ['pv'] }))).toContainEqual({ regionId: { in: ['ct'] } })
    expect(favoritesOf({ regionId: 'ct', accountAreaIds: ['pv'] })).toEqual([artists, { venueId: { in: ['v1'] } }, genres])
  })

  it('does not count a city or venue on the page as a region', () => {
    expect(favoritesOf({ cities: ['Boston'], venueIds: ['v9'], accountAreaIds: ['pv'] })?.[0]).toEqual({ regionId: { in: ['pv'] }, ...artists })
  })

  it('keeps to the area in city counts too, where the region filter itself is left out', () => {
    const or = eventFilterConditions(filters({ ...wanted, accountAreaIds: ['pv'] }), 'city').find(c => 'OR' in c && Array.isArray(c.OR) && c.OR.some(o => 'venueId' in o))
    expect(or?.OR?.[0]).toEqual({ regionId: { in: ['pv'] }, ...artists })
  })

  it('says when the handler has to look the account area up', () => {
    expect(favoritesNeedAccountArea(filters({ favoriteArtistIds: ['a1'] }))).toBe(true)
    expect(favoritesNeedAccountArea(filters({ favoriteGenres: ['folk'] }))).toBe(true)
    expect(favoritesNeedAccountArea(filters({ favoriteVenueIds: ['v1'] }))).toBe(false)
    expect(favoritesNeedAccountArea(filters({ favoriteArtistIds: ['a1'], regionIds: ['ct'] }))).toBe(false)
    expect(favoritesNeedAccountArea(filters({ favoriteArtistIds: ['a1'], regionId: 'ct' }))).toBe(false)
    expect(favoritesNeedAccountArea(filters({}))).toBe(false)
  })
})

describe('areas named by slug', () => {
  it('match nothing when none of them was found', () => {
    expect(eventFilterConditions(filters({ regions: ['berkshires'], regionIds: [] }))).toContainEqual({ regionId: { in: [] } })
  })

  it('match nothing when a handler never looked them up', () => {
    expect(eventFilterConditions(filters({ regions: ['berkshires'] }))).toContainEqual({ regionId: { in: [] } })
  })

  it('still count as naming an area for the favorite switches, so the account\'s area is not used instead', () => {
    expect(favoritesNeedAccountArea(filters({ favoriteArtistIds: ['a1'], regions: ['berkshires'], regionIds: [] }))).toBe(false)
  })
})

describe('a map area', () => {
  const area = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }
  const inArea = { venueId: { in: ['v1', 'v2'] } }

  it('is read from the query, either way of giving it', () => {
    expect(parseEventListQuery({ mapBounds: '42,-73,43,-72' }, 'America/New_York').mapArea).toEqual(area)
    expect(parseEventListQuery({ mapNear: '42.3,-72.6,10' }, 'America/New_York').mapArea).toEqual({ kind: 'near', lat: 42.3, lng: -72.6, miles: 10 })
    expect(parseEventListQuery({}, 'America/New_York').mapArea).toBeUndefined()
  })

  it.each([
    [{ mapBounds: 'nonsense' }],
    [{ mapBounds: '' }],
    [{ mapBounds: '43,-73,42,-72' }],
    [{ mapBounds: '42,-73,43,-72,5' }],
    [{ mapBounds: '42,-73,43,NaN' }],
    [{ mapNear: '42.3,-72.6,0' }],
    [{ mapNear: '42.3,-72.6,1000' }],
    [{ mapBounds: '42,-73,43,-72', mapNear: '42.3,-72.6,10' }],
    [{ mapBounds: ['42,-73,43,-72', '42,-73,43,-72'] }],
  ])('refuses a malformed one with a 400, never reading it as no area: %j', (query) => {
    expect(() => parseEventListQuery(query, 'America/New_York')).toThrow(expect.objectContaining({ statusCode: 400 }))
  })

  it('keeps events to the venues found in it', () => {
    expect(eventFilterConditions(filters({ mapArea: area, mapVenueIds: ['v1', 'v2'] }))).toContainEqual(inArea)
    expect(eventFilterConditions(filters())).not.toContainEqual(inArea)
  })

  it('matches nothing when it holds no venues, or no handler looked them up', () => {
    expect(eventFilterConditions(filters({ mapArea: area, mapVenueIds: [] }))).toContainEqual({ venueId: { in: [] } })
    expect(eventFilterConditions(filters({ mapArea: area }))).toContainEqual({ venueId: { in: [] } })
  })

  it('applies to every count, whichever filter the count leaves out', () => {
    for (const facet of ['venue', 'genre', 'type', 'city'] as const) {
      expect(eventFilterConditions(filters({ mapArea: area, mapVenueIds: ['v1', 'v2'] }), facet)).toContainEqual(inArea)
    }
  })

  it('goes with the rule on hidden regions, never instead of it', () => {
    const conditions = eventFilterConditions(filters({ mapArea: area, mapVenueIds: ['v1', 'v2'] }))
    expect(conditions).toContainEqual({ region: { isPublic: true } })
    expect(eventFilterConditions(filters({ mapArea: area, mapVenueIds: ['v1'], includeHidden: true }))).not.toContainEqual({ region: { isPublic: true } })
  })

  it('combines with ticked venues, which must be in it too', () => {
    const conditions = eventFilterConditions(filters({ mapArea: area, mapVenueIds: ['v1', 'v2'], venueIds: ['v2', 'v9'] }))
    expect(conditions).toContainEqual(inArea)
    expect(conditions).toContainEqual({ venueId: { in: ['v2', 'v9'] } })
  })

  it('is the place for favorite artists and genres: the account area is not used beside it', () => {
    const withMap = filters({ mapArea: area, mapVenueIds: ['v1'], favoriteArtistIds: ['a1'], favoriteGenres: ['Jazz'] })
    expect(favoritesNeedAccountArea(withMap)).toBe(false)
    expect(eventFilterConditions(withMap)).toContainEqual({
      OR: [
        { eventArtists: { some: { artistId: { in: ['a1'] } } } },
        { canonicalGenres: { hasSome: ['jazz'] } },
      ],
    })
    expect(eventFilterConditions(withMap)).toContainEqual({ venueId: { in: ['v1'] } })
  })
})

describe('upcoming events as the lists show them', () => {
  const NOW = new Date('2027-01-10T15:00:00Z')

  it('is the home list with nothing chosen, from this moment', () => {
    const home = { ...parseEventListQuery({ musicOnly: 'false' }, 'America/New_York'), startDate: NOW }
    expect(upcomingListedEvents(false, NOW)).toEqual({ AND: eventFilterConditions(home) })
  })

  it('leaves out private events and ones not classified yet', () => {
    expect(upcomingListedEvents(false, NOW).AND).toContainEqual({ isMusic: { not: null }, OR: [{ eventType: { not: 'PRIVATE' } }, { eventType: null }] })
  })

  it('leaves out hidden areas unless the visitor may see them', () => {
    expect(upcomingListedEvents(false, NOW).AND).toContainEqual({ region: { isPublic: true } })
    expect(upcomingListedEvents(true, NOW).AND).not.toContainEqual({ region: { isPublic: true } })
  })
})
