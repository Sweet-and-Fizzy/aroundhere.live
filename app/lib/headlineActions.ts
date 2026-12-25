// What the home page headline's controls do to the filters: the small clear
// button on each part, and whether there is anything for "Clear all" to clear.
// Pure; the page applies the result. The map narrowing is not held in these
// fields, so the page clears that itself.
import type { EventFilterState } from './eventFilters'
import type { HeadlineClears } from './headline'

export function withHeadlineCleared(state: EventFilterState, clears: HeadlineClears): EventFilterState {
  switch (clears) {
    case 'what': return { ...state, selectedEventTypes: [], selectedGenres: [] }
    case 'types': return { ...state, selectedEventTypes: [] }
    case 'genres': return { ...state, selectedGenres: [] }
    case 'when': return { ...state, datePreset: 'all', customDateRange: null }
    // The area stays: it is what the list falls back to
    case 'places': return { ...state, selectedVenueIds: [], selectedCities: [] }
    case 'search': return { ...state, searchQuery: '' }
    case 'saved': return { ...state, myEvents: null }
    case 'mine': return { ...state, filterByFavoriteArtists: false, filterByFavoriteVenues: false, filterByFavoriteGenres: false }
  }
}

// The two groups together are every kind of event
function coversEverything(types: string[]): boolean {
  return types.includes('ALL_MUSIC') && types.includes('OTHER_EVENTS')
}

/** True when the list is narrowed by anything beyond a single area. */
export function anythingToClear(state: EventFilterState, mapNarrowed: boolean): boolean {
  return mapNarrowed
    || state.searchQuery.trim() !== ''
    || (state.datePreset === 'custom' ? Boolean(state.customDateRange?.start && state.customDateRange?.end) : state.datePreset !== 'all')
    || state.selectedRegions.length > 1
    || state.selectedCities.length > 0
    || state.selectedVenueIds.length > 0
    || state.selectedGenres.length > 0
    || (state.selectedEventTypes.length > 0 && !coversEverything(state.selectedEventTypes))
    || state.myEvents !== null
    || state.recommended
    || state.filterByFavoriteArtists
    || state.filterByFavoriteVenues
    || state.filterByFavoriteGenres
}
