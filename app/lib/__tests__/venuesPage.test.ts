import { describe, it, expect } from 'vitest'
import {
  DEFAULT_VENUE_FILTERS,
  eventsComingText,
  filterVenues,
  fittedView,
  mapView,
  mapViewToOpen,
  nextEventText,
  sortVenues,
  townNames,
  townsByArea,
  venuesHeadline,
  venueFiltersSet,
  viewOfPlaces,
  type VenueListing,
} from '../venuesPage'

function venue(over: Partial<VenueListing> & { id: string }): VenueListing {
  return {
    name: over.id,
    slug: over.id,
    city: 'Northampton',
    venueType: 'CLUB',
    _count: { events: 1 },
    ...over,
  }
}

const words = (h: ReturnType<typeof venuesHeadline>) =>
  h.map(part => typeof part === 'string' ? part : `[${part.text}]`).join('')

describe('filterVenues', () => {
  const list = [
    venue({ id: 'iron-horse', name: 'Iron Horse', venueType: 'CLUB' }),
    venue({ id: 'fort-hill', name: 'Fort Hill Brewery', city: 'Easthampton', venueType: 'BAR' }),
    venue({ id: 'quiet', name: 'Quiet Hall', venueType: 'THEATER', _count: { events: 0 } }),
  ]
  const ids = (vs: VenueListing[]) => vs.map(v => v.id)
  const none = { query: '', favoriteIds: new Set<string>() }

  it('shows only venues with events coming up by default', () => {
    expect(ids(filterVenues(list, DEFAULT_VENUE_FILTERS, none))).toEqual(['iron-horse', 'fort-hill'])
  })

  it('shows every venue once that is switched off', () => {
    expect(filterVenues(list, { ...DEFAULT_VENUE_FILTERS, upcomingOnly: false }, none)).toHaveLength(3)
  })

  it('narrows to the ticked towns and kinds of place', () => {
    const f = { ...DEFAULT_VENUE_FILTERS, towns: ['Easthampton'] }
    expect(ids(filterVenues(list, f, none))).toEqual(['fort-hill'])
    expect(ids(filterVenues(list, { ...DEFAULT_VENUE_FILTERS, kinds: ['CLUB'] }, none))).toEqual(['iron-horse'])
  })

  it('finds a venue by any part of its name, ignoring case and accents', () => {
    const cafe = venue({ id: 'amber', name: 'Amber Lane Café & Pub' })
    expect(ids(filterVenues([...list, cafe], DEFAULT_VENUE_FILTERS, { ...none, query: 'horse' }))).toEqual(['iron-horse'])
    expect(ids(filterVenues([...list, cafe], DEFAULT_VENUE_FILTERS, { ...none, query: 'cafe' }))).toEqual(['amber'])
  })

  it('keeps only the visitor\'s own venues when asked', () => {
    const f = { ...DEFAULT_VENUE_FILTERS, mineOnly: true }
    expect(ids(filterVenues(list, f, { ...none, favoriteIds: new Set(['fort-hill']) }))).toEqual(['fort-hill'])
  })
})

describe('sortVenues', () => {
  it('lists venues A to Z, however busy, ignoring case and accents', () => {
    const sorted = sortVenues([
      venue({ id: 'c', name: 'the Drake', _count: { events: 9 } }),
      venue({ id: 'a', name: 'Écho Room', _count: { events: 1 } }),
      venue({ id: 'b', name: 'Iron Horse', _count: { events: 38 } }),
    ])
    expect(sorted.map(v => v.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('venuesHeadline', () => {
  it('names the count and the default filter', () => {
    expect(words(venuesHeadline(DEFAULT_VENUE_FILTERS, { count: 38, onMap: false })))
      .toBe('38 venues [with events coming up].')
  })

  it('speaks of one venue in the singular', () => {
    expect(words(venuesHeadline(DEFAULT_VENUE_FILTERS, { count: 1, onMap: false })))
      .toBe('1 venue [with events coming up].')
  })

  it('names the kinds of place, the visitor\'s own venues and the towns when set', () => {
    const f = { towns: ['Northampton', 'Easthampton'], kinds: ['BAR', 'CLUB'], upcomingOnly: false, mineOnly: true }
    expect(words(venuesHeadline(f, { count: 3, onMap: false })))
      .toBe('3 of [your] [bars and clubs] in [Northampton and Easthampton].')
  })

  it('names one place of a kind in the singular, and keeps the plural for yours', () => {
    const brewery = { ...DEFAULT_VENUE_FILTERS, kinds: ['BREWERY'] }
    expect(words(venuesHeadline(brewery, { count: 1, onMap: false })))
      .toBe('1 [brewery] [with events coming up].')
    const mine = { ...DEFAULT_VENUE_FILTERS, kinds: ['CLUB'], mineOnly: true, upcomingOnly: false }
    expect(words(venuesHeadline(mine, { count: 1, onMap: false })))
      .toBe('1 of [your] [clubs].')
  })

  it('lists three or more towns with commas', () => {
    const f = { ...DEFAULT_VENUE_FILTERS, upcomingOnly: false, towns: ['Amherst', 'Hadley', 'Northampton'] }
    expect(words(venuesHeadline(f, { count: 5, onMap: false })))
      .toBe('5 venues in [Amherst, Hadley and Northampton].')
  })

  it('says each part opens its own section', () => {
    const parts = venuesHeadline({ ...DEFAULT_VENUE_FILTERS, kinds: ['BAR'], towns: ['Amherst'] }, { count: 2, onMap: false })
      .filter(p => typeof p !== 'string')
    expect(parts.map(p => p.section)).toEqual(['kind', 'show', 'where'])
  })

  it('says the list is what the map shows when it is', () => {
    expect(words(venuesHeadline(DEFAULT_VENUE_FILTERS, { count: 12, onMap: true })))
      .toBe('12 venues [with events coming up] on the map.')
    const f = { ...DEFAULT_VENUE_FILTERS, towns: ['Amherst'] }
    expect(words(venuesHeadline(f, { count: 2, onMap: true })))
      .toBe('2 venues [with events coming up] in [Amherst].')
  })
})

describe('townsByArea', () => {
  const v = (id: string, city: string, slug: string, name: string) =>
    ({ id, name: id, slug: id, city, region: { slug, name } }) as unknown as VenueListing
  const all = [
    v('a', 'Northampton', 'pioneer-valley', 'Pioneer Valley'),
    v('b', 'Northampton', 'pioneer-valley', 'Pioneer Valley'),
    v('c', 'Amherst', 'pioneer-valley', 'Pioneer Valley'),
    v('d', 'Pittsfield', 'berkshires', 'The Berkshires'),
    v('e', 'Cambridge', 'boston', 'Boston'),
  ]

  it('groups the towns under their areas by short name, the visitor\'s area first and the rest by name', () => {
    expect(townsByArea(all, all, [], 'boston')).toEqual([
      { area: 'Boston', oneTown: true, towns: [{ name: 'Cambridge', count: 1 }] },
      { area: 'Berkshires', oneTown: true, towns: [{ name: 'Pittsfield', count: 1 }] },
      { area: 'Pioneer Valley', oneTown: false, towns: [{ name: 'Amherst', count: 1 }, { name: 'Northampton', count: 2 }] },
    ])
  })

  it('counts only the venues shown, and keeps a ticked town with none left', () => {
    const shown = all.filter(x => x.id !== 'd')
    const groups = townsByArea(shown, all, ['Pittsfield'], 'pioneer-valley')
    expect(groups.map(g => g.area)).toEqual(['Pioneer Valley', 'Berkshires', 'Boston'])
    expect(groups[1]).toEqual({ area: 'Berkshires', oneTown: true, towns: [{ name: 'Pittsfield', count: 0 }] })
  })
})

describe('an area with one town', () => {
  const v = (id: string, city: string, slug: string, name: string) =>
    ({ id, name: id, slug: id, city, region: { slug, name } }) as unknown as VenueListing
  const all = [
    v('a', 'Northampton', 'pioneer-valley', 'the Pioneer Valley'),
    v('b', 'Amherst', 'pioneer-valley', 'the Pioneer Valley'),
    v('c', 'New York', 'manhattan', 'Manhattan'),
    v('d', 'Groton', 'other', 'Other'),
  ]

  it('gives the town its area\'s name, except in the holding area', () => {
    expect(townNames(all)).toEqual({ 'New York': 'Manhattan' })
  })

  it('goes by every venue, so an area narrowed to one town keeps its heading', () => {
    expect(townsByArea([all[0]!, all[2]!], all, [], null).map(g => [g.area, g.oneTown])).toEqual([['Manhattan', true], ['Pioneer Valley', false]])
  })

  it('is named the same in the sentence', () => {
    const filters = { ...DEFAULT_VENUE_FILTERS, towns: ['New York', 'Amherst'] }
    expect(words(venuesHeadline(filters, { count: 9, onMap: false, names: townNames(all) }))).toBe('9 venues [with events coming up] in [Manhattan and Amherst].')
  })
})

describe('venueFiltersSet', () => {
  it('counts what differs from the defaults', () => {
    expect(venueFiltersSet(DEFAULT_VENUE_FILTERS)).toBe(0)
    expect(venueFiltersSet({ towns: ['A', 'B'], kinds: ['BAR'], upcomingOnly: false, mineOnly: true })).toBe(5)
  })
})

describe('venue row text', () => {
  it('gives the next event with its day in the venue\'s time zone', () => {
    // 23:00 UTC on Dec 26 is 6pm the same day in New York
    expect(nextEventText({ title: 'FAT Holiday Show', startsAt: '2026-12-26T23:00:00.000Z' }, 'America/New_York'))
      .toBe('Next: Sat, Dec 26 · FAT Holiday Show')
    // 01:00 UTC on Dec 29 is still Dec 28 there
    expect(nextEventText({ title: 'Low Cut Connie', startsAt: '2026-12-29T01:00:00.000Z' }, 'America/New_York'))
      .toBe('Next: Mon, Dec 28 · Low Cut Connie')
  })

  it('counts events coming up', () => {
    expect(eventsComingText(18)).toBe('18 events coming up')
    expect(eventsComingText(1)).toBe('1 event coming up')
  })
})

describe('moving the map to the places ticked', () => {
  const at = (id: string, latitude: number | null, longitude: number | null) => venue({ id, latitude, longitude } as Partial<VenueListing> & { id: string })
  const valley = { kind: 'bounds', north: 42.6, south: 42, east: -72.3, west: -72.9 } as const
  const shrine = at('shrine', 40.81, -73.94)
  const racket = at('racket', 40.74, -74.0)

  it('takes in every one of them when any is off the map', () => {
    expect(viewOfPlaces([shrine, racket], valley)).toEqual({ north: 40.81, south: 40.74, east: -73.94, west: -74.0 })
    expect(viewOfPlaces([shrine, at('iron-horse', 42.32, -72.63)], valley)).toEqual({ north: 42.32, south: 40.81, east: -72.63, west: -73.94 })
  })

  it('stays put when they all show already, or none has a place on a map', () => {
    expect(viewOfPlaces([at('iron-horse', 42.32, -72.63)], valley)).toBeNull()
    expect(viewOfPlaces([at('nowhere', null, null)], valley)).toBeNull()
    expect(viewOfPlaces([], valley)).toBeNull()
  })

  it('is not held up by one with no place on a map', () => {
    expect(viewOfPlaces([at('iron-horse', 42.32, -72.63), at('nowhere', null, null)], valley)).toBeNull()
  })
})

describe('where the venues map opens on coming back', () => {
  const area = { north: 43, south: 42, east: -72, west: -73 }
  const moved = { north: 42.4, south: 42.3, east: -72.6, west: -72.7 }

  it('opens where the visitor left it in the same area', () => {
    expect(mapViewToOpen({ area: 'pioneer-valley', view: moved }, 'pioneer-valley', area)).toEqual(moved)
  })

  it('opens on the area when the visitor has changed area since', () => {
    expect(mapViewToOpen({ area: 'pioneer-valley', view: moved }, 'boston', area)).toEqual(area)
  })

  it('opens on the area the first time', () => {
    expect(mapViewToOpen(null, 'pioneer-valley', area)).toEqual(area)
  })

  it('keeps the edges of what the map shows', () => {
    expect(mapView({ kind: 'bounds', ...moved })).toEqual(moved)
    expect(mapView({ kind: 'near', lat: 42.3, lng: -72.6, miles: 5 })).toBeNull()
  })
})

describe('fittedView', () => {
  const view = { north: 42.6, south: 42.1, east: -72.2, west: -73.0 }

  it('is what a map of that size shows when it is fitted to the view: all of it, and more', () => {
    const shown = fittedView(view, { width: 358, height: 507 })
    expect(shown.west).toBeLessThanOrEqual(view.west)
    expect(shown.east).toBeGreaterThanOrEqual(view.east)
    expect(shown.south).toBeLessThanOrEqual(view.south)
    expect(shown.north).toBeGreaterThanOrEqual(view.north)
    // 358 pixels at zoom 9, the closest whole zoom that fits 0.8 degrees across
    expect(shown.east - shown.west).toBeCloseTo(358 * 360 / (256 * 2 ** 9), 6)
    expect((shown.east + shown.west) / 2).toBeCloseTo(-72.6, 6)
  })

  it('stays the same when it is fitted again', () => {
    const size = { width: 358, height: 507 }
    const once = fittedView(view, size)
    const twice = fittedView(once, size)
    for (const edge of ['north', 'south', 'east', 'west'] as const) expect(twice[edge]).toBeCloseTo(once[edge], 6)
  })

  it('is the view itself for a box with no size', () => {
    expect(fittedView(view, { width: 0, height: 0 })).toEqual(view)
  })
})
