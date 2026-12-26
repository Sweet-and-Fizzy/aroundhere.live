import { describe, it, expect } from 'vitest'
import { CalendarDate } from '@internationalized/date'
import { defaultFilterState, type EventFilterState } from '../eventFilters'
import type { HeadlineNames } from '../headline'
import {
  OPEN_SECTIONS_KEY,
  areaOfTown,
  areasWithTick,
  defaultAreaShown,
  forYouSummary,
  forYouSwitches,
  mapCountNote,
  mapLineIsStale,
  otherAreas,
  parseOpenSections,
  restoreOpenSections,
  movedHighlight,
  searchPlaces,
  tickState,
  townAreas,
  toggledSection,
  whatSummary,
  whenSummary,
  whereSummary,
  withSectionOpen,
  wrappedFocus,
} from '../sidebar'

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  }
}

const state = (over: Partial<EventFilterState> = {}): EventFilterState => ({ ...defaultFilterState(), ...over })

const names: HeadlineNames = {
  region: slug => ({ 'pioneer-valley': 'the Pioneer Valley', berkshires: 'the Berkshires' })[slug],
  venue: id => ({ v1: 'Iron Horse', v2: 'The Parlor Room' })[id],
  eventType: type => ({ MUSIC: 'Live Music', COMEDY: 'Comedy', DJ: 'DJ', THEATER: 'Theater' })[type],
  genre: slug => ({ folk: 'Folk', jazz: 'Jazz', rock: 'Rock' })[slug],
}

describe('which sidebar sections are open', () => {
  it('reads the saved list, keeping only sections that exist, in sidebar order', () => {
    expect(parseOpenSections('["what","when","nope",3]')).toEqual(['when', 'what'])
    expect(parseOpenSections('[]')).toEqual([])
  })

  it('reads nothing from a missing or broken value', () => {
    expect(parseOpenSections(null)).toBeNull()
    expect(parseOpenSections('{bad')).toBeNull()
    expect(parseOpenSections('"when"')).toBeNull()
  })

  it('opens and closes one section without touching the others', () => {
    expect(toggledSection(['when'], 'what')).toEqual(['when', 'what'])
    expect(toggledSection(['when', 'what'], 'when')).toEqual(['what'])
    expect(toggledSection(['what'], 'when')).toEqual(['when', 'what'])
  })

  it('opening an open section leaves it open', () => {
    expect(withSectionOpen(['where'], 'where')).toEqual(['where'])
    expect(withSectionOpen(['forYou'], 'where')).toEqual(['where', 'forYou'])
  })
})

describe('restoring the open sections on a device', () => {
  it('starts with every section folded on a new device and records that', () => {
    const storage = fakeStorage()
    expect(restoreOpenSections(storage)).toEqual([])
    expect(storage.data.get(OPEN_SECTIONS_KEY)).toBe('[]')
  })

  it.each([
    ['date', 'when'],
    ['location', 'where'],
    ['type', 'what'],
    ['genre', 'what'],
    ['forYou', 'forYou'],
  ])('turns the old single open section %s into %s open', (old, section) => {
    const storage = fakeStorage({ eventFiltersSection: old })
    expect(restoreOpenSections(storage)).toEqual([section])
    expect(storage.data.get(OPEN_SECTIONS_KEY)).toBe(JSON.stringify([section]))
    expect(storage.data.has('eventFiltersSection')).toBe(false)
  })

  it('ignores the old open Saved events section, which is now its own page', () => {
    const storage = fakeStorage({ eventFiltersSection: 'myEvents' })
    expect(restoreOpenSections(storage)).toEqual([])
  })

  it('drops Saved events from the open sections saved before it moved', () => {
    expect(parseOpenSections(JSON.stringify(['when', 'myEvents']))).toEqual(['when'])
  })

  it('ignores an old section it does not know', () => {
    const storage = fakeStorage({ eventFiltersSection: 'map' })
    expect(restoreOpenSections(storage)).toEqual([])
    expect(storage.data.has('eventFiltersSection')).toBe(false)
  })

  it('drops the stored chat tab when it migrates', () => {
    const storage = fakeStorage({ sidebarActiveTab: 'chat' })
    restoreOpenSections(storage)
    expect(storage.data.has('sidebarActiveTab')).toBe(false)
  })

  it('migrates once: later the saved list stands and the tab is left alone', () => {
    const storage = fakeStorage({ eventFiltersSection: 'date', sidebarActiveTab: 'chat' })
    restoreOpenSections(storage)
    storage.setItem(OPEN_SECTIONS_KEY, '["when","where"]')
    storage.setItem('sidebarActiveTab', 'chat')
    storage.setItem('eventFiltersSection', 'type')
    expect(restoreOpenSections(storage)).toEqual(['when', 'where'])
    expect(storage.data.get('sidebarActiveTab')).toBe('chat')
  })

  it('does not migrate again over a saved list it cannot read', () => {
    const storage = fakeStorage({ [OPEN_SECTIONS_KEY]: '{bad', sidebarActiveTab: 'chat', eventFiltersSection: 'date' })
    expect(restoreOpenSections(storage)).toEqual([])
    expect(storage.data.get('sidebarActiveTab')).toBe('chat')
  })
})

describe('the answer on the When header', () => {
  it.each([
    ['all', 'All dates', false],
    ['today', 'Today', true],
    ['tomorrow', 'Tomorrow', true],
    ['weekend', 'This weekend', true],
    ['week', 'Next 7 days', true],
    ['month', 'Next 30 days', true],
  ])('names the %s preset', (datePreset, text, set) => {
    expect(whenSummary(state({ datePreset }))).toEqual({ text, set })
  })

  it('shows picked dates', () => {
    const customDateRange = { start: new CalendarDate(2026, 12, 24), end: new CalendarDate(2026, 12, 28) }
    expect(whenSummary(state({ datePreset: 'custom', customDateRange }))).toEqual({ text: 'Dec 24 to Dec 28', set: true })
  })

  it('shows a single picked day once', () => {
    const day = new CalendarDate(2026, 12, 24)
    expect(whenSummary(state({ datePreset: 'custom', customDateRange: { start: day, end: day } })).text).toBe('Dec 24')
  })

  it('treats picked dates with no range as all dates', () => {
    expect(whenSummary(state({ datePreset: 'custom' }))).toEqual({ text: 'All dates', set: false })
  })

  it('treats a first day picked with no last day yet as all dates', () => {
    const customDateRange = { start: new CalendarDate(2026, 12, 24), end: undefined } as unknown as EventFilterState['customDateRange']
    expect(whenSummary(state({ datePreset: 'custom', customDateRange }))).toEqual({ text: 'All dates', set: false })
  })
})

describe('the answer on the Where header', () => {
  const where = (over: Partial<EventFilterState>, mapNarrowed = false) => whereSummary(state(over), names, mapNarrowed)

  it('says every area when no place is chosen', () => {
    expect(where({})).toEqual({ text: 'Every area', set: false })
  })

  it('names one area without its leading "the"', () => {
    expect(where({ selectedRegions: ['pioneer-valley'] })).toEqual({ text: 'Pioneer Valley', set: true })
  })

  it('counts several areas', () => {
    expect(where({ selectedRegions: ['pioneer-valley', 'berkshires'] }).text).toBe('2 areas')
  })

  it('does not show a slug for an area it cannot name yet', () => {
    expect(where({ selectedRegions: ['somewhere-new'] }).text).toBe('1 area')
  })

  it('adds one town or venue by name', () => {
    expect(where({ selectedRegions: ['pioneer-valley'], selectedCities: ['Northampton'] }).text).toBe('Pioneer Valley · Northampton')
    expect(where({ selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1'] }).text).toBe('Pioneer Valley · Iron Horse')
  })

  it('counts several towns and venues', () => {
    expect(where({ selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1', 'v2'] }).text).toBe('Pioneer Valley · 2 venues')
    expect(where({ selectedCities: ['Northampton', 'Holyoke'] }).text).toBe('2 towns')
    expect(where({ selectedCities: ['Northampton'], selectedVenueIds: ['v1', 'v2'] }).text).toBe('1 town, 2 venues')
  })

  it('names the towns and venues alone when several areas are chosen, since only those places are listed', () => {
    const regions = ['pioneer-valley', 'berkshires']
    expect(where({ selectedRegions: regions, selectedCities: ['Great Barrington'] }).text).toBe('Great Barrington')
    expect(where({ selectedRegions: regions, selectedCities: ['Northampton', 'Lenox'] }).text).toBe('2 towns')
    expect(where({ selectedRegions: regions, selectedVenueIds: ['v1'] }).text).toBe('Iron Horse')
  })

  it('counts a venue it cannot name yet', () => {
    expect(where({ selectedVenueIds: ['unknown'] }).text).toBe('1 venue')
  })

  it('says map area while the map narrows the list, whatever else is chosen', () => {
    expect(where({ selectedRegions: ['pioneer-valley'], selectedVenueIds: ['v1'] }, true)).toEqual({ text: 'Map area', set: true })
    expect(where({}, true).text).toBe('Map area')
  })
})

describe('the answer on the What header', () => {
  const what = (over: Partial<EventFilterState>) => whatSummary(state(over), names)

  it('says all events when no kind or genre is chosen', () => {
    expect(what({})).toEqual({ text: 'All events', set: false })
    expect(what({ selectedEventTypes: ['ALL_MUSIC', 'OTHER_EVENTS'] })).toEqual({ text: 'All events', set: false })
  })

  it('names up to two kinds', () => {
    expect(what({ selectedEventTypes: ['ALL_MUSIC'] })).toEqual({ text: 'Music', set: true })
    expect(what({ selectedEventTypes: ['ALL_MUSIC', 'COMEDY'] }).text).toBe('Music, Comedy')
    expect(what({ selectedEventTypes: ['OTHER_EVENTS'] }).text).toBe('Other events')
  })

  it('counts more than two kinds', () => {
    expect(what({ selectedEventTypes: ['COMEDY', 'DJ', 'THEATER'] }).text).toBe('3 kinds')
  })

  it('counts kinds it cannot name', () => {
    expect(what({ selectedEventTypes: ['MYSTERY'] }).text).toBe('1 kind')
  })

  it('adds genres after the kinds', () => {
    expect(what({ selectedEventTypes: ['ALL_MUSIC'], selectedGenres: ['folk', 'jazz'] }).text).toBe('Music · Folk, Jazz')
    expect(what({ selectedEventTypes: ['ALL_MUSIC'], selectedGenres: ['folk', 'jazz', 'rock'] }).text).toBe('Music · 3 genres')
  })

  it('shows genres alone when every kind is included', () => {
    expect(what({ selectedGenres: ['folk'] })).toEqual({ text: 'Folk', set: true })
  })
})

describe('the answer on the For you header', () => {
  it('says off when nothing personal is on', () => {
    expect(forYouSummary(state())).toEqual({ text: 'Off', set: false })
  })

  it('names the one thing that is on', () => {
    expect(forYouSummary(state({ recommended: true }))).toEqual({ text: 'What I like', set: true })
    expect(forYouSummary(state({ filterByFavoriteVenues: true })).text).toBe('My venues')
  })

  it('counts when more than one is on', () => {
    expect(forYouSummary(state({ recommended: true, filterByFavoriteArtists: true, filterByFavoriteGenres: true })).text).toBe('3 on')
  })
})

describe('the "only from my" switches', () => {
  const counts = { artists: 8, venues: 0, genres: 2 }

  it('lists all three kinds, including one with nothing picked', () => {
    const rows = forYouSwitches(state({ filterByFavoriteArtists: true }), counts, true)
    expect(rows.map(r => [r.kind, r.label, r.on, r.count, r.empty])).toEqual([
      ['artists', 'Artists', true, 8, false],
      ['venues', 'Venues', false, 0, true],
      ['genres', 'Genres', false, 2, false],
    ])
  })

  it('does not call a kind empty before the favourites have loaded', () => {
    const rows = forYouSwitches(state(), { artists: 0, venues: 0, genres: 0 }, false)
    expect(rows.every(r => !r.empty)).toBe(true)
  })
})

describe('"Other areas"', () => {
  const areas = [
    { id: '1', name: 'the Berkshires', slug: 'berkshires' },
    { id: '2', name: 'Boston', slug: 'boston' },
    { id: '3', name: 'Other', slug: 'other' },
    { id: '4', name: 'the Pioneer Valley', slug: 'pioneer-valley' },
  ]

  it('lists every area the visitor was given that the tree does not show', () => {
    expect(otherAreas(areas, ['pioneer-valley'], ['pioneer-valley'])).toEqual([
      { slug: 'berkshires', label: 'Berkshires', selected: false },
      { slug: 'boston', label: 'Boston', selected: false },
    ])
  })

  it('never offers the holding area', () => {
    expect(otherAreas(areas, [], []).map(a => a.slug)).not.toContain('other')
  })

  it('shows a chosen area with nothing on as ticked, so it can be unticked', () => {
    expect(otherAreas(areas, ['pioneer-valley'], ['pioneer-valley', 'boston']).find(a => a.slug === 'boston')?.selected).toBe(true)
  })

  it('is empty when the tree shows them all, or the list has not arrived', () => {
    expect(otherAreas(areas, ['berkshires', 'boston', 'pioneer-valley'], [])).toEqual([])
    expect(otherAreas([], ['pioneer-valley'], [])).toEqual([])
  })
})

describe('a tick with three states', () => {
  it('is mixed when only part of what is under it is chosen', () => {
    expect(tickState(false, true)).toBe('mixed')
  })

  it('is ticked when all of it is, even if parts are also chosen one by one', () => {
    expect(tickState(true, false)).toBe('true')
    expect(tickState(true, true)).toBe('true')
  })

  it('is unticked otherwise', () => {
    expect(tickState(false, false)).toBe('false')
  })
})

describe('searching for a town or venue', () => {
  const venues = [
    { id: 'v1', name: 'Iron Horse', city: 'Northampton' },
    { id: 'v2', name: 'The Parlor Room', city: 'Northampton' },
    { id: 'v3', name: 'Northfield Drive-In', city: 'Northfield' },
    { id: 'v4', name: 'Gateway City Arts', city: 'Holyoke' },
    { id: 'v5', name: 'Nowhere Hall', city: null },
  ]

  it('finds towns and venues by any part of the name, whatever the case', () => {
    const found = searchPlaces(' north ', venues)
    expect(found.towns).toEqual(['Northampton', 'Northfield'])
    expect(found.venues.map(v => v.id)).toEqual(['v3'])
  })

  it('lists each town once', () => {
    expect(searchPlaces('northampton', venues).towns).toEqual(['Northampton'])
  })

  it('lists towns in alphabetical order, whatever order the venues come in', () => {
    const shuffled = [venues[2]!, venues[3]!, venues[0]!]
    expect(searchPlaces('o', shuffled).towns).toEqual(['Holyoke', 'Northampton', 'Northfield'])
  })

  it('finds nothing for an empty search', () => {
    expect(searchPlaces('  ', venues)).toEqual({ towns: [], venues: [] })
  })

  it('keeps the lists short', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `Music Hall ${i}`, city: `Musicville ${i}` }))
    const found = searchPlaces('music', many)
    expect(found.venues).toHaveLength(10)
    expect(found.towns).toHaveLength(5)
  })
})

describe('which area each town is in', () => {
  const areas = [
    { id: 'r1', name: 'the Pioneer Valley', slug: 'pioneer-valley' },
    { id: 'r2', name: 'the Berkshires', slug: 'berkshires' },
  ]
  const venues = [
    { city: 'Northampton', regionId: 'r1' },
    { city: 'North Adams', regionId: 'r2' },
    { city: 'Northampton', regionId: 'r1' },
    { city: null, regionId: 'r1' },
    { city: 'Elsewhere', regionId: 'hidden' },
    { city: 'Nowhere' },
  ]

  it('comes from the venues, whatever the filters are hiding', () => {
    expect(townAreas(venues, areas)).toEqual({ 'Northampton': 'pioneer-valley', 'North Adams': 'berkshires' })
  })

  it('leaves out a town whose area this visitor was not given', () => {
    expect(townAreas(venues, areas)).not.toHaveProperty('Elsewhere')
  })

  it('is empty until the areas arrive', () => {
    expect(townAreas(venues, [])).toEqual({})
  })

  it('goes by the first venue when a town\'s venues disagree', () => {
    const split = [{ city: 'Sunderland', regionId: 'r1' }, { city: 'Sunderland', regionId: 'r2' }]
    expect(townAreas(split, areas)).toEqual({ Sunderland: 'pioneer-valley' })
  })
})

describe('a default area the list is showing without it being saved in the filters', () => {
  const where = (over: Partial<EventFilterState>, shown: string | null, mapNarrowed = false) =>
    whereSummary(state(over), names, mapNarrowed, shown)

  it('is named on the Where header, as the answer nothing chosen gives', () => {
    expect(where({}, 'pioneer-valley')).toEqual({ text: 'Pioneer Valley', set: false })
  })

  it('is not shown by its slug when it has no name yet', () => {
    expect(where({}, 'somewhere-new')).toEqual({ text: '1 area', set: false })
  })

  it('gives way to any place the filters name', () => {
    expect(where({ selectedRegions: ['berkshires'] }, 'pioneer-valley')).toEqual({ text: 'Berkshires', set: true })
    expect(where({ selectedCities: ['Lenox'] }, 'pioneer-valley').text).toBe('Lenox')
    expect(where({ selectedVenueIds: ['v1'] }, 'pioneer-valley').text).toBe('Iron Horse')
  })

  it('gives way to the map area', () => {
    expect(where({}, 'pioneer-valley', true).text).toBe('Map area')
  })

  it('still says every area when none is being supplied', () => {
    expect(where({}, null)).toEqual({ text: 'Every area', set: false })
  })

  it('is the area asked for only while the request needs one supplied', () => {
    expect(defaultAreaShown(true, 'pioneer-valley')).toBe('pioneer-valley')
    expect(defaultAreaShown(false, 'pioneer-valley')).toBeNull()
    expect(defaultAreaShown(true, null)).toBeNull()
  })
})

describe('ticking an area', () => {
  const listed = ['pioneer-valley', 'berkshires', 'boston']

  it('adds it to the areas chosen, or takes it out', () => {
    expect(areasWithTick(['pioneer-valley'], 'berkshires', null, listed)).toEqual(['pioneer-valley', 'berkshires'])
    expect(areasWithTick(['pioneer-valley', 'berkshires'], 'berkshires', null, listed)).toEqual(['pioneer-valley'])
  })

  it('keeps the default area being shown when another is added to it', () => {
    expect(areasWithTick([], 'berkshires', 'pioneer-valley', listed)).toEqual(['pioneer-valley', 'berkshires'])
  })

  it('does not bring the default area along once areas are chosen', () => {
    expect(areasWithTick(['boston'], 'berkshires', 'pioneer-valley', listed)).toEqual(['boston', 'berkshires'])
  })

  it('chooses the default area itself when its own tick is pressed', () => {
    expect(areasWithTick([], 'pioneer-valley', 'pioneer-valley', listed)).toEqual(['pioneer-valley'])
  })

  it('does not write a default area the visitor\'s list does not have', () => {
    expect(areasWithTick([], 'berkshires', 'somewhere-unlisted', listed)).toEqual(['berkshires'])
  })
})

describe('moving through search results with the arrow keys', () => {
  it('starts at the first result going down and the last going up', () => {
    expect(movedHighlight(-1, 3, 'ArrowDown')).toBe(0)
    expect(movedHighlight(-1, 3, 'ArrowUp')).toBe(2)
  })

  it('moves one at a time and goes round at the ends', () => {
    expect(movedHighlight(0, 3, 'ArrowDown')).toBe(1)
    expect(movedHighlight(2, 3, 'ArrowDown')).toBe(0)
    expect(movedHighlight(1, 3, 'ArrowUp')).toBe(0)
    expect(movedHighlight(0, 3, 'ArrowUp')).toBe(2)
  })

  it('highlights nothing when there are no results', () => {
    expect(movedHighlight(-1, 0, 'ArrowDown')).toBe(-1)
    expect(movedHighlight(0, 0, 'ArrowUp')).toBe(-1)
  })
})

describe('Tab inside the bigger map panel', () => {
  it('goes round from the last control to the first, and back', () => {
    expect(wrappedFocus(4, 3, false)).toBe(0)
    expect(wrappedFocus(4, 0, true)).toBe(3)
  })

  it('is left to the browser in between', () => {
    expect(wrappedFocus(4, 1, false)).toBeNull()
    expect(wrappedFocus(4, 2, true)).toBeNull()
  })

  it('comes back into the panel when focus is somewhere else', () => {
    expect(wrappedFocus(4, -1, false)).toBe(0)
    expect(wrappedFocus(4, -1, true)).toBe(3)
  })

  it('has nowhere to go in a panel with no controls', () => {
    expect(wrappedFocus(0, -1, false)).toBeNull()
  })
})

describe('the area a town is grouped under in the tree', () => {
  it('is the one the counts give', () => {
    expect(areaOfTown('Northampton', { Northampton: 'pioneer-valley' }, {})).toBe('pioneer-valley')
  })

  it('is the venue list\'s when the counts leave the town out, as they do for a town the map or a ticked venue excludes', () => {
    expect(areaOfTown('Brattleboro', {}, { Brattleboro: 'pioneer-valley' })).toBe('pioneer-valley')
  })

  it('is the holding area only for a town in no area this visitor has', () => {
    expect(areaOfTown('Nowhere', {}, {})).toBe('other')
  })
})

describe('the line under the sidebar map', () => {
  it('asks for a move while the map is not narrowing the list', () => {
    expect(mapCountNote(null, false)).toBe('Move or zoom the map to narrow the list')
  })

  it('counts the venues in the map area', () => {
    expect(mapCountNote(27, false)).toBe('27 venues in the map area')
    expect(mapCountNote(1, false)).toBe('1 venue in the map area')
    expect(mapCountNote(0, false)).toBe('0 venues in the map area')
  })

  it('says what is listed, not what the map shows, once the map has changed size since', () => {
    expect(mapCountNote(27, true)).toBe('27 venues listed. Move the map to list what it shows now.')
    expect(mapCountNote(null, true)).toBe('Move or zoom the map to narrow the list')
  })
})

describe('whether the count under a map still describes what the map shows', () => {
  const listed = { kind: 'bounds' as const, south: 42, west: -73, north: 43, east: -72 }
  const circle = { kind: 'near' as const, lat: 42.3, lng: -72.6, miles: 10 }

  it('does while the venues in view are the venues listed', () => {
    expect(mapLineIsStale(listed, ['a', 'b'], ['b', 'a'])).toBe(false)
    expect(mapLineIsStale(listed, [], [])).toBe(false)
  })

  it('does not once the map shows other venues: after a change of size, a rotation, or opening on a narrowing made elsewhere', () => {
    expect(mapLineIsStale(listed, ['a', 'b'], ['a', 'b', 'c'])).toBe(true)
    expect(mapLineIsStale(listed, ['a', 'b'], ['a'])).toBe(true)
    expect(mapLineIsStale(listed, ['a', 'b'], ['a', 'c'])).toBe(true)
  })

  it('always does for a radius: the circle drawn is the area listed, whatever the map shows', () => {
    expect(mapLineIsStale(circle, ['a'], ['a', 'b', 'c'])).toBe(false)
  })

  it('has nothing to be stale with no narrowing, or before the map has said what it shows', () => {
    expect(mapLineIsStale(null, null, ['a'])).toBe(false)
    expect(mapLineIsStale(listed, ['a'], null)).toBe(false)
    expect(mapLineIsStale(listed, null, ['a'])).toBe(false)
  })
})
