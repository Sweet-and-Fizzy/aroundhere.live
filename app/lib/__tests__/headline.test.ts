import { describe, it, expect } from 'vitest'
import { CalendarDate } from '@internationalized/date'
import { defaultFilterState, type EventFilterState } from '../eventFilters'
import { buildHeadline, type HeadlineNames, type HeadlinePart, countLine } from '../headline'

const names: HeadlineNames = {
  region: slug => ({ 'pioneer-valley': 'the Pioneer Valley', berkshires: 'the Berkshires', hartford: 'the Hartford area' })[slug],
  venue: id => ({ v1: 'Iron Horse', v2: 'The Parlor Room', v3: 'Stone Church' })[id],
  eventType: type => ({ ALL_MUSIC: 'Music', OTHER_EVENTS: 'Other events', COMEDY: 'Comedy', OPEN_MIC: 'Open mic', DJ: 'DJ', TRIVIA: 'Trivia' })[type],
  genre: slug => ({ folk: 'Folk', jazz: 'Jazz', rock: 'Rock', blues: 'Blues', 'r-and-b': 'R&B' })[slug],
}

const home = { selectedRegions: ['pioneer-valley'] }
const state = (over: Partial<EventFilterState> = {}): EventFilterState => ({ ...defaultFilterState(), ...home, ...over })
const text = (over: Partial<EventFilterState> = {}) => buildHeadline(state(over), names).text
const parts = (over: Partial<EventFilterState> = {}) =>
  buildHeadline(state(over), names).segments.filter((s): s is HeadlinePart => typeof s !== 'string')

describe('the headline sentence', () => {
  it('offers every part when nothing is chosen', () => {
    expect(text()).toBe('Everything on any day around the Pioneer Valley')
    expect(parts().map(p => [p.text, p.opens, p.clearable])).toEqual([
      ['Everything', 'what', false],
      ['any day', 'when', false],
      ['the Pioneer Valley', 'where', false],
    ])
  })

  it.each([
    ['today', 'Everything today around the Pioneer Valley'],
    ['tomorrow', 'Everything tomorrow around the Pioneer Valley'],
    ['weekend', 'Everything this weekend around the Pioneer Valley'],
    ['week', 'Everything in the next 7 days around the Pioneer Valley'],
    ['month', 'Everything in the next 30 days around the Pioneer Valley'],
  ])('says when for the %s preset', (datePreset, expected) => {
    expect(text({ datePreset })).toBe(expected)
  })

  it('makes a chosen date clearable', () => {
    expect(parts({ datePreset: 'weekend' }).find(p => p.opens === 'when')).toMatchObject({ text: 'this weekend', clearable: true, clears: 'when' })
  })

  it('names a custom range', () => {
    const customDateRange = { start: new CalendarDate(2026, 12, 24), end: new CalendarDate(2026, 12, 28) }
    expect(text({ datePreset: 'custom', customDateRange })).toBe('Everything from Dec 24 to Dec 28 around the Pioneer Valley')
  })

  it('names a single custom day', () => {
    const day = new CalendarDate(2026, 12, 24)
    expect(text({ datePreset: 'custom', customDateRange: { start: day, end: day } })).toBe('Everything on Dec 24 around the Pioneer Valley')
  })

  it('treats a custom preset with no range as any day', () => {
    expect(text({ datePreset: 'custom' })).toBe('Everything on any day around the Pioneer Valley')
  })

  it('names up to two kinds of event', () => {
    expect(text({ selectedEventTypes: ['ALL_MUSIC'] })).toBe('Music on any day around the Pioneer Valley')
    expect(text({ selectedEventTypes: ['ALL_MUSIC', 'COMEDY'] })).toBe('Music and comedy on any day around the Pioneer Valley')
  })

  it('keeps capitals that belong to the name', () => {
    expect(text({ selectedEventTypes: ['COMEDY', 'DJ'] })).toBe('Comedy and DJ on any day around the Pioneer Valley')
  })

  it('counts more than two kinds', () => {
    expect(text({ selectedEventTypes: ['COMEDY', 'TRIVIA', 'OPEN_MIC'] })).toBe('3 kinds of event on any day around the Pioneer Valley')
  })

  it('treats both groups together as everything', () => {
    expect(text({ selectedEventTypes: ['ALL_MUSIC', 'OTHER_EVENTS'] })).toBe('Everything on any day around the Pioneer Valley')
  })

  it('lets genres stand for music', () => {
    expect(text({ selectedGenres: ['folk', 'jazz'], datePreset: 'weekend' })).toBe('Folk and jazz this weekend around the Pioneer Valley')
    expect(text({ selectedEventTypes: ['ALL_MUSIC'], selectedGenres: ['folk'] })).toBe('Folk on any day around the Pioneer Valley')
    expect(text({ selectedGenres: ['folk', 'jazz', 'rock'] })).toBe('3 genres on any day around the Pioneer Valley')
  })

  it('clears types and genres together when genres stand for music', () => {
    expect(parts({ selectedEventTypes: ['ALL_MUSIC'], selectedGenres: ['folk'] })[0]).toMatchObject({ clearable: true, clears: 'what' })
  })

  it('shows genres as their own part beside other kinds', () => {
    const over = { selectedEventTypes: ['ALL_MUSIC', 'COMEDY'], selectedGenres: ['folk', 'jazz', 'rock', 'blues'], datePreset: 'month' }
    expect(text(over)).toBe('Music and comedy, 4 genres, in the next 30 days around the Pioneer Valley')
    expect(parts(over).map(p => p.clears)).toEqual(['types', 'genres', 'when', undefined])
  })

  it('names up to two venues and counts more', () => {
    expect(text({ selectedVenueIds: ['v1', 'v2'] })).toBe('Everything on any day at Iron Horse and The Parlor Room')
    expect(text({ selectedVenueIds: ['v1', 'v2', 'v3'] })).toBe('Everything on any day at 3 venues')
  })

  it('counts venues it cannot name yet', () => {
    expect(text({ selectedVenueIds: ['v1', 'unknown'] })).toBe('Everything on any day at 2 venues')
  })

  it('names up to two towns and counts more', () => {
    expect(text({ selectedCities: ['Northampton', 'Easthampton'] })).toBe('Everything on any day in Northampton and Easthampton')
    expect(text({ selectedCities: ['Northampton', 'Easthampton', 'Holyoke'] })).toBe('Everything on any day in 3 towns')
  })

  it('prefers venues to towns when both are chosen', () => {
    expect(text({ selectedCities: ['Northampton'], selectedVenueIds: ['v1'] })).toBe('Everything on any day at Iron Horse')
  })

  it('makes places clearable and opens Where', () => {
    expect(parts({ selectedVenueIds: ['v1'] }).find(p => p.clears === 'places')).toMatchObject({ text: 'Iron Horse', opens: 'where', clearable: true })
  })

  it('names two areas and counts more', () => {
    expect(text({ selectedRegions: ['pioneer-valley', 'berkshires'] })).toBe('Everything on any day around the Pioneer Valley and the Berkshires')
    expect(text({ selectedRegions: ['pioneer-valley', 'berkshires', 'hartford'] })).toBe('Everything on any day in 3 areas')
  })

  it('never invents an area', () => {
    expect(text({ selectedRegions: [] })).toBe('Everything on any day in every area')
    expect(text({ selectedRegions: ['not-loaded-yet'] })).toBe('Everything on any day in 1 area')
  })

  it('reaches its longest form in counts', () => {
    expect(text({
      selectedEventTypes: ['ALL_MUSIC', 'COMEDY'],
      selectedGenres: ['folk', 'jazz', 'rock', 'blues'],
      datePreset: 'month',
      selectedVenueIds: ['v1', 'v2', 'v3', 'a', 'b'],
      selectedRegions: ['pioneer-valley', 'berkshires', 'hartford'],
    })).toBe('Music and comedy, 4 genres, in the next 30 days at 5 venues')
  })

  it('shows only the dates while For you is on', () => {
    const over = { recommended: true, datePreset: 'weekend', selectedVenueIds: ['v1'], selectedGenres: ['folk'] }
    expect(text(over)).toBe('Picked for you this weekend')
    expect(parts(over).map(p => p.opens)).toEqual(['when'])
    expect(buildHeadline(state(over), names).mode).toBe('forYou')
  })

  it('leads with the search words and keeps the other filters', () => {
    const over = { searchQuery: ' brass band ', datePreset: 'month' }
    expect(text(over)).toBe('Results for “brass band” in the next 30 days around the Pioneer Valley')
    expect(parts(over)[0]).toMatchObject({ text: '“brass band”', opens: 'search', clearable: true, clears: 'search' })
    expect(buildHeadline(state(over), names).mode).toBe('search')
  })

  it('leaves the dates out of a search across any day', () => {
    expect(text({ searchQuery: 'brass' })).toBe('Results for “brass” around the Pioneer Valley')
  })

  it('lets search take over while For you is on', () => {
    expect(text({ recommended: true, searchQuery: 'brass' })).toBe('Results for “brass” around the Pioneer Valley')
  })

  it('says when the map is narrowing the list', () => {
    const headline = buildHeadline(state({ selectedVenueIds: ['v1'] }), names, { mapNarrowed: true })
    expect(headline.text).toBe('Everything on any day in the map area')
    expect(headline.segments.find(s => typeof s !== 'string' && s.clears === 'places')).toMatchObject({ opens: 'where', clearable: true })
  })

  it('says when only my favourites are shown', () => {
    expect(text({ filterByFavoriteArtists: true })).toBe('Everything on any day around the Pioneer Valley, only from my artists')
    expect(text({ filterByFavoriteArtists: true, filterByFavoriteVenues: true, filterByFavoriteGenres: true }))
      .toBe('Everything on any day around the Pioneer Valley, only from my artists, venues and genres')
    expect(parts({ filterByFavoriteVenues: true }).at(-1)).toMatchObject({ opens: 'forYou', clears: 'mine', clearable: true })
  })

  it('gives each part a label for screen readers', () => {
    expect(parts({ datePreset: 'weekend' }).map(p => p.label)).toEqual([
      'Change what, currently Everything',
      'Change dates, currently this weekend',
      'Change where, currently the Pioneer Valley',
    ])
    // A name keeps its capitals
    expect(parts({ selectedVenueIds: ['v1'] }).at(-1)!.label).toBe('Change where, currently Iron Horse')
  })
})

describe('wording the adversarial review caught', () => {
  it('lower-cases every word of a later name, not only the first', () => {
    expect(text({ selectedEventTypes: ['COMEDY', 'OPEN_MIC'] })).toBe('Comedy and open mic on any day around the Pioneer Valley')
    const twoWords: HeadlineNames = { ...names, eventType: type => ({ COMEDY: 'Comedy', OPEN_MIC: 'Open Mic' })[type], genre: slug => ({ 'hip-hop': 'Hip-Hop', 'singer-songwriter': 'Singer-Songwriter', 'rnb': 'R&B' })[slug] }
    expect(buildHeadline(state({ selectedEventTypes: ['COMEDY', 'OPEN_MIC'] }), twoWords).text).toContain('Comedy and open mic')
    expect(buildHeadline(state({ selectedGenres: ['hip-hop', 'singer-songwriter'] }), twoWords).text).toContain('Hip-Hop and singer-songwriter')
    expect(buildHeadline(state({ selectedGenres: ['hip-hop', 'rnb'] }), twoWords).text).toContain('Hip-Hop and R&B')
  })

  it('cuts a very long search short, so the sentence stays on the page', () => {
    const long = 'a'.repeat(80)
    expect(text({ searchQuery: long })).toBe(`Results for “${'a'.repeat(40)}…” around the Pioneer Valley`)
  })
})

describe('countLine', () => {
  it('counts the events, and the venues when nothing narrows the list', () => {
    expect(countLine({ total: 1118, search: false, venues: 17 })).toBe('1,118 events at 17 venues')
    expect(countLine({ total: 1, search: false, venues: 1 })).toBe('1 event at 1 venue')
  })

  it('counts only what was found otherwise', () => {
    expect(countLine({ total: 12, search: false, venues: null })).toBe('12 events')
    expect(countLine({ total: 0, search: false, venues: 0 })).toBe('0 events')
    expect(countLine({ total: 1, search: true, venues: 9 })).toBe('1 result')
  })
})
