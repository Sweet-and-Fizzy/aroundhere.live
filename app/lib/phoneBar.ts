/**
 * The phone filter bar: When, Where and What, each a third of a phone's width.
 * Each cell gives its answer in a form that fits without being cut off, and
 * says when it had to shorten something, so the page can spell the filters out
 * in full beneath the bar.
 */
import { areaLabel } from './area'
import type { EventFilterState } from './eventFilters'
import type { HeadlineNames } from './headline'
import { GROUP_NAMES, whenSummary } from './sidebar'

export interface BarCell {
  text: string
  // Something is chosen, so the cell is marked
  set: boolean
  // The text stands for more than it says
  shortened: boolean
}

// About the most a third of a 360-pixel screen holds on one line
const FITS = 14

const SHORT_WHEN: Record<string, string> = {
  weekend: 'Weekend',
  week: '7 days',
  month: '30 days',
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// A name when it fits, else a count of one
function nameOrCount(name: string | undefined, one: string): { text: string, shortened: boolean } {
  if (name && name.length <= FITS) return { text: name, shortened: false }
  return { text: count(1, one, one), shortened: true }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function barWhen(state: EventFilterState): BarCell {
  const summary = whenSummary(state)
  if (!summary.set) return { text: 'Any day', set: false, shortened: false }
  const range = state.customDateRange
  if (state.datePreset === 'custom' && range?.start && range?.end) {
    const { start, end } = range
    const first = `${MONTHS[start.month - 1]} ${start.day}`
    if (start.compare(end) === 0) return { text: first, set: true, shortened: false }
    // The full range is written out under the bar
    const last = start.month === end.month && start.year === end.year ? `${end.day}` : `${MONTHS[end.month - 1]} ${end.day}`
    return { text: `${first}–${last}`, set: true, shortened: true }
  }
  const text = SHORT_WHEN[state.datePreset] ?? summary.text
  return { text, set: true, shortened: false }
}

export function barWhere(state: EventFilterState, names: HeadlineNames, mapNarrowed: boolean, shownArea: string | null): BarCell {
  if (mapNarrowed) return { text: 'Map area', set: true, shortened: false }

  const towns = state.selectedCities
  const venues = state.selectedVenueIds
  const places = towns.length + venues.length

  if (places === 1) {
    const one = towns[0] !== undefined
      ? nameOrCount(towns[0], 'town')
      : nameOrCount(names.venue(venues[0]!), 'venue')
    return { ...one, set: true }
  }
  if (places > 1) {
    const text = venues.length === 0
      ? count(towns.length, 'town', 'towns')
      : towns.length === 0 ? count(venues.length, 'venue', 'venues') : count(places, 'place', 'places')
    return { text, set: true, shortened: true }
  }

  const regions = state.selectedRegions
  if (regions.length > 1) return { text: count(regions.length, 'area', 'areas'), set: true, shortened: true }
  if (regions.length === 1) {
    const name = names.region(regions[0]!)
    // One area is where the visitor is looking, as the headline has it, not a narrowing
    return { ...nameOrCount(name ? areaLabel(name) : undefined, 'area'), set: false }
  }

  if (!shownArea) return { text: 'Every area', set: false, shortened: false }
  const name = names.region(shownArea)
  return { ...nameOrCount(name ? areaLabel(name) : undefined, 'area'), set: false }
}

export function barWhat(state: EventFilterState, names: HeadlineNames): BarCell {
  const types = state.selectedEventTypes
  const everything = types.length === 0 || (types.includes('ALL_MUSIC') && types.includes('OTHER_EVENTS'))
  const kinds = everything ? [] : types
  const genres = state.selectedGenres
  const chosen = kinds.length + genres.length

  if (chosen === 0) return { text: 'All events', set: false, shortened: false }
  if (chosen === 1) {
    const name = kinds.length
      ? GROUP_NAMES[kinds[0]!] ?? names.eventType(kinds[0]!)
      : names.genre(genres[0]!)
    return { ...nameOrCount(name, kinds.length ? 'kind' : 'genre'), set: true }
  }
  const text = genres.length === 0
    ? count(kinds.length, 'kind', 'kinds')
    : kinds.length === 0 ? count(genres.length, 'genre', 'genres') : `${chosen} chosen`
  return { text, set: true, shortened: true }
}
