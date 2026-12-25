import { describe, expect, it } from 'vitest'
import { defaultFilterState, type EventFilterState } from '../eventFilters'
import { anythingToClear, withHeadlineCleared } from '../headlineActions'

function state(changes: Partial<EventFilterState>): EventFilterState {
  return { ...defaultFilterState(), selectedRegions: ['pioneer-valley'], ...changes }
}

const busy = state({
  searchQuery: 'jazz',
  datePreset: 'weekend',
  selectedCities: ['Amherst'],
  selectedVenueIds: ['v1'],
  selectedGenres: ['folk'],
  selectedEventTypes: ['COMEDY'],
  filterByFavoriteArtists: true,
  filterByFavoriteVenues: true,
  filterByFavoriteGenres: true,
})

describe('withHeadlineCleared', () => {
  it('clears the kinds of event and the genres together for "what"', () => {
    const next = withHeadlineCleared(busy, 'what')
    expect(next.selectedEventTypes).toEqual([])
    expect(next.selectedGenres).toEqual([])
    expect(next.datePreset).toBe('weekend')
  })

  it('clears only the kinds of event for "types"', () => {
    const next = withHeadlineCleared(busy, 'types')
    expect(next.selectedEventTypes).toEqual([])
    expect(next.selectedGenres).toEqual(['folk'])
  })

  it('clears only the genres for "genres"', () => {
    const next = withHeadlineCleared(busy, 'genres')
    expect(next.selectedGenres).toEqual([])
    expect(next.selectedEventTypes).toEqual(['COMEDY'])
  })

  it('puts the dates back to any day for "when"', () => {
    const next = withHeadlineCleared(state({ datePreset: 'custom', customDateRange: {} as EventFilterState['customDateRange'] }), 'when')
    expect(next.datePreset).toBe('all')
    expect(next.customDateRange).toBeNull()
  })

  it('clears venues and towns but keeps the area for "places"', () => {
    const next = withHeadlineCleared(busy, 'places')
    expect(next.selectedVenueIds).toEqual([])
    expect(next.selectedCities).toEqual([])
    expect(next.selectedRegions).toEqual(['pioneer-valley'])
  })

  it('clears the search words for "search"', () => {
    expect(withHeadlineCleared(busy, 'search').searchQuery).toBe('')
  })

  it('turns off every "only from my" switch for "mine"', () => {
    const next = withHeadlineCleared(busy, 'mine')
    expect([next.filterByFavoriteArtists, next.filterByFavoriteVenues, next.filterByFavoriteGenres]).toEqual([false, false, false])
  })

  it('leaves everything else as it was', () => {
    const next = withHeadlineCleared(busy, 'search')
    expect({ ...next, searchQuery: 'jazz' }).toEqual(busy)
  })

  it('does not change the state it was given', () => {
    const before = JSON.stringify(busy)
    withHeadlineCleared(busy, 'what')
    expect(JSON.stringify(busy)).toBe(before)
  })
})

describe('anythingToClear', () => {
  it('is false when only the area is chosen', () => {
    expect(anythingToClear(state({}), false)).toBe(false)
  })

  it('is false with no area at all', () => {
    expect(anythingToClear(defaultFilterState(), false)).toBe(false)
  })

  it.each([
    ['a search', { searchQuery: 'jazz' }],
    ['dates', { datePreset: 'today' }],
    ['a town', { selectedCities: ['Amherst'] }],
    ['a venue', { selectedVenueIds: ['v1'] }],
    ['a genre', { selectedGenres: ['folk'] }],
    ['a kind of event', { selectedEventTypes: ['COMEDY'] }],
    ['my events', { myEvents: 'going' }],
    ['picked for you', { recommended: true }],
    ['only my artists', { filterByFavoriteArtists: true }],
    ['a second area', { selectedRegions: ['pioneer-valley', 'new-haven'] }],
  ] as Array<[string, Partial<EventFilterState>]>)('is true with %s set', (_name, changes) => {
    expect(anythingToClear(state(changes), false)).toBe(true)
  })

  it('is true while the map narrows the list', () => {
    expect(anythingToClear(state({}), true)).toBe(true)
  })

  it('ignores spaces in the search box', () => {
    expect(anythingToClear(state({ searchQuery: '   ' }), false)).toBe(false)
  })
})

describe('what the adversarial review caught', () => {
  it('clears the saved-events choice', () => {
    expect(withHeadlineCleared(state({ myEvents: 'going' }), 'saved').myEvents).toBeNull()
  })

  it('has nothing to clear when both groups of event are chosen, which is everything', () => {
    expect(anythingToClear(state({ selectedEventTypes: ['ALL_MUSIC', 'OTHER_EVENTS'] }), false)).toBe(false)
  })

  it('has nothing to clear for a custom range with no dates yet', () => {
    expect(anythingToClear(state({ datePreset: 'custom', customDateRange: null }), false)).toBe(false)
  })

  it('has nothing to clear for a search of only spaces', () => {
    expect(anythingToClear(state({ searchQuery: '  ' }), false)).toBe(false)
  })
})
